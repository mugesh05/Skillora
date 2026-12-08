import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { Readable } from 'node:stream';
import express from 'express';
import { S3Client } from '@aws-sdk/client-s3';

const tmpDb = path.join(os.tmpdir(), `skillrora-test-${Date.now()}.db`);
process.env.SQLITE_PATH = tmpDb;
process.env.JWT_SECRET = 'test-secret-key-for-automated-suite';
process.env.NODE_ENV = 'test';
process.env.R2_BUCKET_NAME = 'skillrora-storage';
process.env.R2_ENDPOINT = 'https://test-account.r2.cloudflarestorage.com';
process.env.R2_ACCESS_KEY_ID = 'test-access-key';
process.env.R2_SECRET_ACCESS_KEY = 'test-secret-key';

const { initDatabase, db } = await import('../server/db.js');
const {
  validateUploadRequest,
  generateObjectKey,
  detectContentTypeFromBuffer,
  isDetectedTypeCompatible,
} = await import('../server/services/fileValidation.js');
const { setR2ClientForTesting } = await import('../server/services/r2Storage.js');
const authRoutes = (await import('../server/routes/auth.js')).default;
const projectRoutes = (await import('../server/routes/projects.js')).default;
const adminRoutes = (await import('../server/routes/admin.js')).default;
const ticketsRoutes = (await import('../server/routes/tickets.js')).default;
const filesRoutes = (await import('../server/routes/files.js')).default;

initDatabase();

// Mock S3 client for R2 unit/integration tests (real S3Client for SigV4 presigning + mocked .send)
const mockR2Objects = new Map();
const testS3Client = new S3Client({
  region: 'auto',
  endpoint: 'https://test-account.r2.cloudflarestorage.com',
  credentials: { accessKeyId: 'test-access-key', secretAccessKey: 'test-secret-key' },
});
testS3Client.send = async (cmd) => {
  const name = cmd.constructor?.name;
  if (name === 'HeadObjectCommand') {
    const buf = mockR2Objects.get(cmd.input.Key);
    if (!buf) throw new Error('NoSuchKey');
    return { ContentLength: buf.length };
  }
  if (name === 'GetObjectCommand') {
    const buf = mockR2Objects.get(cmd.input.Key);
    if (!buf) throw new Error('NoSuchKey');
    return { Body: Readable.from([buf]) };
  }
  if (name === 'DeleteObjectCommand') {
    mockR2Objects.delete(cmd.input.Key);
    return {};
  }
  return {};
};
setR2ClientForTesting(testS3Client);

const app = express();
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api', projectRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/tickets', ticketsRoutes);
app.use('/api/files', filesRoutes);

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) await new Promise((r) => server.close(r));
  try { db.close?.(); } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(tmpDb + suffix)) fs.unlinkSync(tmpDb + suffix);
  }
});

async function reqJson(urlPath, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('File validation enforces category size limits, extensions, and magic bytes', () => {
  assert.equal(validateUploadRequest({ category: 'profile-photos', filename: 'a.png', contentType: 'image/png', fileSize: 6 * 1024 * 1024 }).valid, false);
  assert.equal(validateUploadRequest({ category: 'profile-photos', filename: 'a.svg', contentType: 'image/svg+xml', fileSize: 1000 }).valid, false);
  assert.equal(validateUploadRequest({ category: 'chat-attachments', filename: 'b.pdf', contentType: 'application/pdf', fileSize: 11 * 1024 * 1024 }).valid, false);
  assert.equal(validateUploadRequest({ category: 'project-files', filename: 'c.zip', contentType: 'application/zip', fileSize: 19 * 1024 * 1024 }).valid, true);

  const key = generateObjectKey({ category: 'chat-attachments', userId: 7, conversationId: 42, ext: '.png' });
  assert.match(key, /^chat-attachments\/42\/7\/[0-9a-f-]+\.png$/);

  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.equal(detectContentTypeFromBuffer(pngMagic, 'avatar.png'), 'image/png');
  assert.equal(isDetectedTypeCompatible('profile-photos', 'image/png', 'image/png'), true);

  const htmlFakePng = Buffer.from('<html><script>alert(1)</script></html>');
  const detectedFake = detectContentTypeFromBuffer(htmlFakePng, 'evil.png');
  assert.equal(isDetectedTypeCompatible('profile-photos', 'image/png', detectedFake), false);
});

test('Auth, RBAC, and ownership checks prevent IDOR and privilege escalation', async () => {
  // Public registration cannot assign admin
  const adminAttempt = await reqJson('/api/auth/register', {
    method: 'POST',
    body: { name: 'Bad Actor', email: 'bad@example.com', password: 'Password123!', role: 'admin' },
  });
  assert.equal(adminAttempt.status, 403);

  // Register user A & user B
  const userA = await reqJson('/api/auth/register', {
    method: 'POST',
    body: { name: 'User Alpha', email: 'alpha@example.com', password: 'Password123!' },
  });
  assert.equal(userA.status, 201);
  assert.ok(userA.data.token);

  const userB = await reqJson('/api/auth/register', {
    method: 'POST',
    body: { name: 'User Beta', email: 'beta@example.com', password: 'Password123!' },
  });
  assert.equal(userB.status, 201);

  // Unauthenticated endpoints return 401
  assert.equal((await reqJson('/api/tickets')).status, 401);
  assert.equal((await reqJson('/api/files/quota')).status, 401);
  assert.equal((await reqJson('/api/admin/stats')).status, 401);

  // Non-admin blocked from admin routes and ticket PATCH
  assert.equal((await reqJson('/api/admin/stats', { token: userA.data.token })).status, 403);
  assert.equal((await reqJson('/api/tickets/1', { method: 'PATCH', token: userA.data.token, body: { status: 'closed' } })).status, 403);

  // User A creates a project; User B cannot delete it (IDOR protection)
  const proj = await reqJson('/api/projects', {
    method: 'POST',
    token: userA.data.token,
    body: {
      title: 'Secure R2 Integration Project',
      category: 'Programming & Tech',
      description: 'Need full security audit and R2 private upload implementation.',
      budget_min: 500,
      budget_max: 1000,
      deadline: '2026-12-30',
    },
  });
  assert.equal(proj.status, 201);
  const delAttempt = await reqJson(`/api/projects/${proj.data.project.id}`, {
    method: 'DELETE',
    token: userB.data.token,
  });
  assert.equal(delAttempt.status, 403);
});

test('R2 presigned upload, magic-byte rejection, quota tracking, chat privacy, and cleanup', async () => {
  const loginA = await reqJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'alpha@example.com', password: 'Password123!' },
  });
  const loginB = await reqJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'beta@example.com', password: 'Password123!' },
  });
  const tokenA = loginA.data.token;
  const tokenB = loginB.data.token;
  const idA = loginA.data.user.id;

  // Create a conversation owned by User A and seeded user 1 (not User B)
  const convId = db.prepare('INSERT INTO conversations (user1_id, user2_id) VALUES (?, 1)').run(idA).lastInsertRowid;

  // User B cannot presign a chat attachment for User A's conversation
  const unauthPresign = await reqJson('/api/files/presign-upload', {
    method: 'POST',
    token: tokenB,
    body: {
      category: 'chat-attachments',
      filename: 'secret.png',
      contentType: 'image/png',
      fileSize: 16,
      conversationId: convId,
    },
  });
  assert.equal(unauthPresign.status, 403);

  // 1. Spoofed file rejection releases quota reservation
  const badPresign = await reqJson('/api/files/presign-upload', {
    method: 'POST',
    token: tokenA,
    body: {
      category: 'profile-photos',
      filename: 'evil.png',
      contentType: 'image/png',
      fileSize: 64,
    },
  });
  assert.equal(badPresign.status, 201, JSON.stringify(badPresign.data));
  mockR2Objects.set(badPresign.data.objectKey, Buffer.from('<svg onload=alert(1)>'));

  const badComplete = await reqJson(`/api/files/${badPresign.data.fileId}/complete`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(badComplete.status, 400);
  const quotaAfterReject = await reqJson('/api/files/quota', { token: tokenA });
  assert.equal(quotaAfterReject.data.reservedBytes, 0);
  assert.equal(quotaAfterReject.data.usedBytes, 0);

  // 2. Valid PNG chat attachment succeeds & is private to conversation participants
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const goodPresign = await reqJson('/api/files/presign-upload', {
    method: 'POST',
    token: tokenA,
    body: {
      category: 'chat-attachments',
      filename: 'diagram.png',
      contentType: 'image/png',
      fileSize: validPng.length,
      conversationId: convId,
    },
  });
  assert.equal(goodPresign.status, 201);
  mockR2Objects.set(goodPresign.data.objectKey, validPng);

  const goodComplete = await reqJson(`/api/files/${goodPresign.data.fileId}/complete`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(goodComplete.status, 200);
  assert.equal(goodComplete.data.file.upload_status, 'verified');
  assert.equal(goodComplete.data.file.detected_content_type, 'image/png');

  // User B cannot download User A's chat attachment
  const unauthDl = await reqJson(`/api/files/${goodPresign.data.fileId}/download-url`, { token: tokenB });
  assert.equal(unauthDl.status, 403);

  // User A can download
  const authDl = await reqJson(`/api/files/${goodPresign.data.fileId}/download-url`, { token: tokenA });
  assert.equal(authDl.status, 200);
  assert.equal(authDl.data.expiresIn, 120);
  assert.ok(authDl.data.downloadUrl);

  // Private chat attachment must NOT be accessible via /api/files/public/:id
  const pubPrivateAttempt = await fetch(`${baseUrl}/api/files/public/${goodPresign.data.fileId}`, { redirect: 'manual' });
  assert.equal(pubPrivateAttempt.status, 404);

  // Public profile photo IS accessible via /api/files/public/:id (302 redirect to presigned URL)
  const avatarPresign = await reqJson('/api/files/presign-upload', {
    method: 'POST',
    token: tokenA,
    body: {
      category: 'profile-photos',
      filename: 'avatar.png',
      contentType: 'image/png',
      fileSize: validPng.length,
    },
  });
  assert.equal(avatarPresign.status, 201);
  mockR2Objects.set(avatarPresign.data.objectKey, validPng);
  const avatarComplete = await reqJson(`/api/files/${avatarPresign.data.fileId}/complete`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(avatarComplete.status, 200);
  assert.equal(avatarComplete.data.publicUrl, `/api/files/public/${avatarPresign.data.fileId}`);
  const pubRedirect = await fetch(`${baseUrl}${avatarComplete.data.publicUrl}`, { redirect: 'manual' });
  assert.equal(pubRedirect.status, 302);
  assert.ok(pubRedirect.headers.get('location'));

  // 3. Cleanup releases expired temporary uploads
  const tempPresign = await reqJson('/api/files/presign-upload', {
    method: 'POST',
    token: tokenA,
    body: {
      category: 'temporary-uploads',
      filename: 'temp.png',
      contentType: 'image/png',
      fileSize: validPng.length,
    },
  });
  assert.equal(tempPresign.status, 201);
  db.prepare("UPDATE file_metadata SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(tempPresign.data.fileId);
  const cleanup = await reqJson('/api/files/cleanup', { method: 'POST', token: tokenA });
  assert.equal(cleanup.status, 200);
  assert.ok(cleanup.data.releasedPending >= 1);
});
