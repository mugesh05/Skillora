import { Router } from 'express';
import { db, runTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { uploadLimiter } from '../middleware/rateLimiter.js';
import {
  validateUploadRequest,
  generateObjectKey,
  detectContentTypeFromBuffer,
  isDetectedTypeCompatible,
} from '../services/fileValidation.js';
import {
  isR2Configured,
  createPresignedUploadUrl,
  createPresignedDownloadUrl,
  fetchR2ObjectForVerification,
  deleteR2Object,
} from '../services/r2Storage.js';

const router = Router();
const DEFAULT_QUOTA_BYTES = Number(process.env.USER_STORAGE_QUOTA_BYTES) || 100 * 1024 * 1024; // 100 MB

function ensureQuotaRow(userId) {
  db.prepare(`
    INSERT OR IGNORE INTO storage_quotas (user_id, used_bytes, reserved_bytes, quota_limit_bytes)
    VALUES (?, 0, 0, ?)
  `).run(userId, DEFAULT_QUOTA_BYTES);
  return db.prepare('SELECT * FROM storage_quotas WHERE user_id = ?').get(userId);
}

function logFileAudit(fileId, userId, action, details = '') {
  db.prepare('INSERT INTO file_audit_logs (file_id, user_id, action, details) VALUES (?, ?, ?, ?)')
    .run(fileId || null, userId || null, action, String(details).slice(0, 500));
}

function releaseExpiredPendingUploads(userId = null) {
  const nowIso = new Date().toISOString();
  const rows = userId
    ? db.prepare("SELECT * FROM file_metadata WHERE owner_user_id = ? AND upload_status = 'pending' AND expires_at < ?").all(userId, nowIso)
    : db.prepare("SELECT * FROM file_metadata WHERE upload_status = 'pending' AND expires_at < ?").all(nowIso);

  for (const row of rows) {
    runTransaction(() => {
      const updated = db.prepare("UPDATE file_metadata SET upload_status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND upload_status = 'pending'").run(row.id);
      if (updated.changes > 0) {
        db.prepare('UPDATE storage_quotas SET reserved_bytes = MAX(0, reserved_bytes - ?), updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
          .run(row.file_size, row.owner_user_id);
        logFileAudit(row.id, row.owner_user_id, 'reservation_expired', `Released ${row.file_size} reserved bytes`);
      }
    });
  }
  return rows.length;
}

function checkResourceAuthorization({ user, category, projectId, orderId, conversationId }) {
  if (orderId) {
    const order = db.prepare('SELECT id, client_id, freelancer_id, status FROM orders WHERE id = ?').get(Number(orderId));
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    if (user.role !== 'admin' && order.client_id !== user.id && order.freelancer_id !== user.id) {
      return { ok: false, status: 403, error: 'You are not authorized to upload files for this order.' };
    }
    if (!['requirements', 'in_progress', 'in_revision', 'delivered'].includes(order.status)) {
      return { ok: false, status: 409, error: `Order status "${order.status}" does not permit file uploads.` };
    }
  }
  if (category === 'project-files') {
    if (!projectId && !orderId) return { ok: false, status: 400, error: 'projectId or orderId is required for project-files.' };
    if (projectId) {
      const project = db.prepare('SELECT id, client_id, hired_freelancer_id FROM projects WHERE id = ?').get(Number(projectId));
      if (!project) return { ok: false, status: 404, error: 'Project not found.' };
      const isApplicant = db.prepare('SELECT id FROM applications WHERE project_id = ? AND freelancer_id = ?').get(project.id, user.id);
      if (user.role !== 'admin' && project.client_id !== user.id && project.hired_freelancer_id !== user.id && !isApplicant) {
        return { ok: false, status: 403, error: 'You do not have permission to upload files to this project.' };
      }
    }
  }
  if (category === 'chat-attachments') {
    if (!conversationId) return { ok: false, status: 400, error: 'conversationId is required for chat-attachments.' };
    const conv = db.prepare('SELECT id, user1_id, user2_id FROM conversations WHERE id = ?').get(Number(conversationId));
    if (!conv) return { ok: false, status: 404, error: 'Conversation not found.' };
    if (user.role !== 'admin' && conv.user1_id !== user.id && conv.user2_id !== user.id) {
      return { ok: false, status: 403, error: 'You are not a participant in this conversation.' };
    }
  }
  return { ok: true };
}

router.get('/quota', requireAuth, (req, res) => {
  releaseExpiredPendingUploads(req.user.id);
  const q = ensureQuotaRow(req.user.id);
  res.json({
    usedBytes: q.used_bytes,
    reservedBytes: q.reserved_bytes,
    quotaLimitBytes: q.quota_limit_bytes,
    availableBytes: Math.max(0, q.quota_limit_bytes - q.used_bytes - q.reserved_bytes),
    r2Configured: isR2Configured(),
  });
});

router.post('/presign-upload', requireAuth, uploadLimiter, async (req, res) => {
  if (!isR2Configured()) {
    return res.status(503).json({ error: 'Cloudflare R2 storage is not configured on this server.' });
  }

  const { category, filename, contentType, fileSize, projectId = null, orderId = null, conversationId = null } = req.body || {};
  const check = validateUploadRequest({ category, filename, contentType, fileSize });
  if (!check.valid) return res.status(400).json({ error: check.error });

  const authz = checkResourceAuthorization({ user: req.user, category, projectId, orderId, conversationId });
  if (!authz.ok) return res.status(authz.status).json({ error: authz.error });

  releaseExpiredPendingUploads(req.user.id);

  const objectKey = generateObjectKey({
    category,
    userId: req.user.id,
    projectId: projectId ? Number(projectId) : (orderId ? `order-${Number(orderId)}` : null),
    conversationId: conversationId ? Number(conversationId) : null,
    ext: check.ext,
  });

  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  let fileId;
  try {
    runTransaction(() => {
      const q = ensureQuotaRow(req.user.id);
      if (q.used_bytes + q.reserved_bytes + check.size > q.quota_limit_bytes) {
        throw new Error('Storage quota exceeded. Please delete unused files before uploading.');
      }
      db.prepare('UPDATE storage_quotas SET reserved_bytes = reserved_bytes + ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(check.size, req.user.id);

      const info = db.prepare(`
        INSERT INTO file_metadata (
          owner_user_id, category, object_key, original_filename, declared_content_type,
          file_size, visibility, project_id, order_id, conversation_id, upload_status, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(
        req.user.id, category, objectKey, filename.slice(0, 255), check.mime,
        check.size, check.visibility,
        projectId ? Number(projectId) : null,
        orderId ? Number(orderId) : null,
        conversationId ? Number(conversationId) : null,
        expiresAt
      );
      fileId = info.lastInsertRowid;
      logFileAudit(fileId, req.user.id, 'presign_upload', `Reserved ${check.size} bytes for ${category}`);
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  try {
    const uploadUrl = await createPresignedUploadUrl({
      objectKey,
      contentType: check.mime,
      contentLength: check.size,
      expiresIn: 300,
    });
    return res.status(201).json({ fileId, objectKey, uploadUrl, expiresIn: 300 });
  } catch (err) {
    runTransaction(() => {
      db.prepare("UPDATE file_metadata SET upload_status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(fileId);
      db.prepare('UPDATE storage_quotas SET reserved_bytes = MAX(0, reserved_bytes - ?), updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(check.size, req.user.id);
    });
    return res.status(500).json({ error: 'Failed to generate presigned upload URL.' });
  }
});

router.post('/:id/complete', requireAuth, uploadLimiter, async (req, res) => {
  const file = db.prepare('SELECT * FROM file_metadata WHERE id = ?').get(Number(req.params.id));
  if (!file) return res.status(404).json({ error: 'File record not found.' });
  if (file.owner_user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Unauthorized.' });
  }
  if (file.upload_status === 'verified') {
    return res.json({
      ok: true,
      idempotent: true,
      file,
      ...(file.visibility === 'public' ? { publicUrl: `/api/files/public/${file.id}` } : {}),
    });
  }
  if (file.upload_status !== 'pending') {
    return res.status(400).json({ error: `Upload is already ${file.upload_status}.` });
  }

  try {
    const obj = await fetchR2ObjectForVerification(file.object_key, { maxBytes: file.file_size });
    const exactSizeMatches = obj.contentLength > 0 && obj.contentLength === file.file_size;
    const detected = obj.sampleBuffer.length > 0
      ? detectContentTypeFromBuffer(obj.sampleBuffer, file.original_filename)
      : null;
    const compatible = isDetectedTypeCompatible(file.category, file.declared_content_type, detected);

    if (obj.oversized || !compatible || !exactSizeMatches) {
      await deleteR2Object(file.object_key).catch(() => {});
      runTransaction(() => {
        const rej = db.prepare("UPDATE file_metadata SET upload_status = 'rejected', detected_content_type = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND upload_status = 'pending'")
          .run(detected || 'unknown', file.id);
        if (rej.changes > 0) {
          db.prepare('UPDATE storage_quotas SET reserved_bytes = MAX(0, reserved_bytes - ?), updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
            .run(file.file_size, file.owner_user_id);
          logFileAudit(file.id, req.user.id, 'verification_failed', `Detected=${detected}, actualLen=${obj.contentLength}, expectedLen=${file.file_size}`);
        }
      });
      return res.status(400).json({ error: 'Uploaded file failed content signature or exact size verification and was quarantined.' });
    }

    runTransaction(() => {
      const done = db.prepare(`
        UPDATE file_metadata SET
          upload_status = 'verified',
          detected_content_type = ?,
          file_size = ?,
          checksum = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND upload_status = 'pending'
      `).run(detected, obj.contentLength, obj.checksum, file.id);

      if (done.changes > 0) {
        db.prepare(`
          UPDATE storage_quotas SET
            reserved_bytes = MAX(0, reserved_bytes - ?),
            used_bytes = used_bytes + ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE user_id = ?
        `).run(file.file_size, obj.contentLength, file.owner_user_id);

        if (file.category === 'profile-photos') {
          db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(`/api/files/public/${file.id}`, file.owner_user_id);
        }

        logFileAudit(file.id, req.user.id, 'upload_verified', `SHA256=${obj.checksum}`);
      }
    });

    const updated = db.prepare('SELECT * FROM file_metadata WHERE id = ?').get(file.id);
    return res.json({
      ok: true,
      file: updated,
      ...(updated.visibility === 'public' ? { publicUrl: `/api/files/public/${updated.id}` } : {}),
    });
  } catch (err) {
    console.error('[files] R2 upload verification failed:', err?.name || 'Error');
    const message = process.env.NODE_ENV === 'production'
      ? 'Unable to verify uploaded object in storage.'
      : (err.message || 'Unable to verify uploaded object in R2.');
    return res.status(400).json({ error: message });
  }
});

router.get('/public/:id', async (req, res) => {
  const file = db.prepare('SELECT * FROM file_metadata WHERE id = ?').get(Number(req.params.id));
  if (!file || file.upload_status !== 'verified' || file.visibility !== 'public') {
    return res.status(404).json({ error: 'Public file not found.' });
  }
  if (!isR2Configured()) {
    return res.status(503).json({ error: 'Storage service is not configured.' });
  }
  try {
    const downloadUrl = await createPresignedDownloadUrl({
      objectKey: file.object_key,
      filename: file.original_filename,
      expiresIn: 120,
    });
    return res.redirect(302, downloadUrl);
  } catch (err) {
    console.error('[files] Failed to generate public download URL:', err?.name || 'Error');
    return res.status(502).json({ error: 'Unable to retrieve file from storage.' });
  }
});

router.get('/:id/download-url', requireAuth, async (req, res) => {
  const file = db.prepare('SELECT * FROM file_metadata WHERE id = ?').get(Number(req.params.id));
  if (!file || file.upload_status !== 'verified') {
    return res.status(404).json({ error: 'File not found.' });
  }

  let authorized = file.owner_user_id === req.user.id || req.user.role === 'admin' || file.visibility === 'public';
  if (!authorized && file.category === 'project-files' && file.project_id) {
    const project = db.prepare('SELECT client_id, hired_freelancer_id FROM projects WHERE id = ?').get(file.project_id);
    if (project && (project.client_id === req.user.id || project.hired_freelancer_id === req.user.id)) {
      authorized = true;
    }
  }
  if (!authorized && file.category === 'chat-attachments' && file.conversation_id) {
    const conv = db.prepare('SELECT user1_id, user2_id FROM conversations WHERE id = ?').get(file.conversation_id);
    if (conv && (conv.user1_id === req.user.id || conv.user2_id === req.user.id)) {
      authorized = true;
    }
  }
  if (!authorized && file.order_id) {
    const order = db.prepare('SELECT client_id, freelancer_id FROM orders WHERE id = ?').get(file.order_id);
    if (order && (order.client_id === req.user.id || order.freelancer_id === req.user.id)) {
      authorized = true;
    }
  }

  if (!authorized) {
    return res.status(403).json({ error: 'You are not authorized to access this file.' });
  }

  if (!isR2Configured()) {
    return res.status(503).json({ error: 'Storage service is not configured.' });
  }
  try {
    const downloadUrl = await createPresignedDownloadUrl({
      objectKey: file.object_key,
      filename: file.original_filename,
      expiresIn: 120,
    });
    logFileAudit(file.id, req.user.id, 'download_url_issued', 'TTL=120s');
    res.json({ downloadUrl, expiresIn: 120, filename: file.original_filename });
  } catch (err) {
    console.error('[files] Failed to generate signed download URL:', err?.name || 'Error');
    return res.status(502).json({ error: 'Unable to generate download link from storage.' });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  const file = db.prepare('SELECT * FROM file_metadata WHERE id = ?').get(Number(req.params.id));
  if (!file || file.upload_status === 'deleted') {
    return res.status(404).json({ error: 'File not found.' });
  }
  if (file.owner_user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Unauthorized.' });
  }

  // Do not delete files referenced by active projects, orders, or disputes
  if (file.project_id) {
    const activeProj = db.prepare("SELECT id FROM projects WHERE id = ? AND status IN ('open', 'in_progress')").get(file.project_id);
    if (activeProj) return res.status(409).json({ error: 'Cannot delete file linked to an active project.' });
  }
  if (file.order_id) {
    const activeOrder = db.prepare("SELECT id FROM orders WHERE id = ? AND status NOT IN ('completed', 'cancelled')").get(file.order_id);
    if (activeOrder) return res.status(409).json({ error: 'Cannot delete file linked to an active order.' });
    const openDispute = db.prepare("SELECT id FROM disputes WHERE order_id = ? AND status IN ('open', 'under_review')").get(file.order_id);
    if (openDispute) return res.status(409).json({ error: 'Cannot delete file linked to an open dispute.' });
  }

  if (isR2Configured()) {
    try {
      await deleteR2Object(file.object_key);
    } catch (err) {
      logFileAudit(file.id, req.user.id, 'r2_delete_failed', err.message || 'R2 delete error');
      return res.status(502).json({ error: 'Failed to delete object from Cloudflare R2. Database record preserved.' });
    }
  }

  runTransaction(() => {
    const wasVerified = file.upload_status === 'verified';
    const wasPending = file.upload_status === 'pending';
    db.prepare("UPDATE file_metadata SET upload_status = 'deleted', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(file.id);
    if (wasVerified) {
      db.prepare('UPDATE storage_quotas SET used_bytes = MAX(0, used_bytes - ?), updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(file.file_size, file.owner_user_id);
    } else if (wasPending) {
      db.prepare('UPDATE storage_quotas SET reserved_bytes = MAX(0, reserved_bytes - ?), updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(file.file_size, file.owner_user_id);
    }
    logFileAudit(file.id, req.user.id, 'file_deleted', file.object_key);
  });

  res.json({ ok: true });
});

router.post('/cleanup', requireAuth, async (req, res) => {
  const targetUser = req.user.role === 'admin' ? null : req.user.id;
  const releasedPending = releaseExpiredPendingUploads(targetUser);

  const nowIso = new Date().toISOString();
  const expiredTemps = targetUser
    ? db.prepare("SELECT * FROM file_metadata WHERE owner_user_id = ? AND category = 'temporary-uploads' AND upload_status = 'verified' AND expires_at < ?").all(targetUser, nowIso)
    : db.prepare("SELECT * FROM file_metadata WHERE category = 'temporary-uploads' AND upload_status = 'verified' AND expires_at < ?").all(nowIso);

  let deletedTemp = 0;
  for (const temp of expiredTemps) {
    if (isR2Configured()) {
      try {
        await deleteR2Object(temp.object_key);
      } catch (err) {
        logFileAudit(temp.id, req.user.id, 'temp_cleanup_delete_failed', err.message || 'R2 delete error');
        continue;
      }
    }
    runTransaction(() => {
      db.prepare("UPDATE file_metadata SET upload_status = 'deleted', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(temp.id);
      db.prepare('UPDATE storage_quotas SET used_bytes = MAX(0, used_bytes - ?), updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(temp.file_size, temp.owner_user_id);
      logFileAudit(temp.id, req.user.id, 'temp_cleanup', temp.object_key);
    });
    deletedTemp += 1;
  }

  res.json({ ok: true, releasedPending, deletedTemp });
});

export default router;
