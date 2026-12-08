import { api, getToken } from './api.js';

/**
 * Upload a file directly to private Cloudflare R2 via presigned URL,
 * then trigger server-side magic-byte & checksum verification.
 * Falls back to local /api/uploads/* only when R2 is not configured (503).
 */
export async function uploadFile({
  file,
  category = 'temporary-uploads',
  projectId = null,
  orderId = null,
  conversationId = null,
  onProgress,
}) {
  if (!file) throw new Error('No file selected.');

  try {
    const presign = await api('/api/files/presign-upload', {
      method: 'POST',
      body: {
        category,
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        fileSize: file.size,
        projectId,
        orderId,
        conversationId,
      },
    });

    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', presign.uploadUrl);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && typeof onProgress === 'function') {
          onProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error(`Direct R2 upload failed (HTTP ${xhr.status}).`));
      };
      xhr.onerror = () => reject(new Error('Network error during R2 upload.'));
      xhr.send(file);
    });

    const completed = await api(`/api/files/${presign.fileId}/complete`, {
      method: 'POST',
    });

    const isPublic = completed.publicUrl || ['profile-photos', 'portfolio'].includes(category);
    return {
      storage: 'r2',
      fileId: presign.fileId,
      objectKey: presign.objectKey,
      filename: file.name,
      file: completed.file,
      url: isPublic ? `/api/files/public/${presign.fileId}` : `/api/files/${presign.fileId}/download-url`,
    };
  } catch (err) {
    // Graceful local-dev fallback when server responds 503 (R2 credentials not set)
    if (err.status === 503 || String(err.message || '').includes('not configured')) {
      const fd = new FormData();
      const isImage = ['profile-photos', 'portfolio'].includes(category);
      fd.append(isImage ? 'image' : 'file', file);
      const token = getToken();
      const resp = await fetch(isImage ? '/api/uploads/image' : '/api/uploads/deliverable', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Upload failed.');
      return { storage: 'local', ...data };
    }
    throw err;
  }
}

export async function getPrivateDownloadUrl(fileId) {
  return api(`/api/files/${fileId}/download-url`);
}
