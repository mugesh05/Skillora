import crypto from 'node:crypto';
import path from 'node:path';

const MB = 1024 * 1024;

export const CATEGORY_RULES = {
  'profile-photos': {
    maxBytes: 5 * MB,
    allowedMimes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    allowedExts: ['.jpg', '.jpeg', '.png', '.webp', '.gif'],
    defaultVisibility: 'public',
  },
  portfolio: {
    maxBytes: 15 * MB, // 10 MB images, 15 MB PDF documents (enforced per-type below)
    imageMaxBytes: 10 * MB,
    docMaxBytes: 15 * MB,
    allowedMimes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'],
    allowedExts: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf'],
    defaultVisibility: 'public',
  },
  'project-files': {
    maxBytes: 20 * MB,
    allowedMimes: [
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'application/pdf', 'application/zip', 'application/x-zip-compressed',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain', 'text/csv', 'application/json',
    ],
    allowedExts: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf', '.zip', '.docx', '.txt', '.csv', '.json'],
    defaultVisibility: 'private',
  },
  'chat-attachments': {
    maxBytes: 10 * MB,
    allowedMimes: [
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'application/pdf', 'application/zip', 'application/x-zip-compressed',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain', 'text/csv', 'application/json',
    ],
    allowedExts: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf', '.zip', '.docx', '.txt', '.csv', '.json'],
    defaultVisibility: 'private',
  },
  'temporary-uploads': {
    maxBytes: 10 * MB,
    allowedMimes: [
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'application/pdf', 'application/zip', 'text/plain',
    ],
    allowedExts: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf', '.zip', '.txt'],
    defaultVisibility: 'private',
  },
};

export function validateUploadRequest({ category, filename, contentType, fileSize }) {
  const rule = CATEGORY_RULES[category];
  if (!rule) {
    return { valid: false, error: 'Invalid upload category.' };
  }
  if (!filename || typeof filename !== 'string') {
    return { valid: false, error: 'Original filename is required.' };
  }
  const ext = path.extname(filename).toLowerCase();
  if (!rule.allowedExts.includes(ext)) {
    return { valid: false, error: `File extension "${ext || 'none'}" is not allowed for ${category}.` };
  }
  const normalizedMime = String(contentType || '').toLowerCase().split(';')[0].trim();
  if (!rule.allowedMimes.includes(normalizedMime)) {
    return { valid: false, error: `Content type "${normalizedMime}" is not allowed for ${category}.` };
  }
  const size = Number(fileSize);
  if (!Number.isFinite(size) || size <= 0) {
    return { valid: false, error: 'File size must be a positive number.' };
  }
  let maxAllowed = rule.maxBytes;
  if (category === 'portfolio') {
    maxAllowed = normalizedMime === 'application/pdf' ? rule.docMaxBytes : rule.imageMaxBytes;
  }
  if (size > maxAllowed) {
    return { valid: false, error: `File exceeds maximum allowed size (${Math.round(maxAllowed / MB)} MB) for ${category}.` };
  }
  return { valid: true, ext, mime: normalizedMime, size, visibility: rule.defaultVisibility };
}

export function generateObjectKey({ category, userId, projectId, conversationId, ext }) {
  const id = crypto.randomUUID();
  const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
  switch (category) {
    case 'profile-photos':
      return `profile-photos/${userId}/${id}${safeExt}`;
    case 'portfolio':
      return `portfolio/${userId}/${id}${safeExt}`;
    case 'project-files':
      return `project-files/${projectId}/${userId}/${id}${safeExt}`;
    case 'chat-attachments':
      return `chat-attachments/${conversationId}/${userId}/${id}${safeExt}`;
    case 'temporary-uploads':
      return `temporary-uploads/${userId}/${id}${safeExt}`;
    default:
      throw new Error('Unsupported file category');
  }
}

/**
 * Inspect actual magic bytes of a file buffer to determine its real content type.
 * Never trusts browser-declared MIME type.
 */
export function detectContentTypeFromBuffer(buf, filename = '') {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return null;

  // Reject executable / HTML / SVG payloads immediately
  const headAscii = buf.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (headAscii.startsWith('<!doctype') || headAscii.startsWith('<html') || headAscii.startsWith('<svg') || headAscii.startsWith('<script')) {
    return 'text/html-unsafe';
  }
  if (buf[0] === 0x4d && buf[1] === 0x5a) return 'application/x-msdownload'; // MZ executable
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return 'application/x-elf';

  // JPEG: FF D8 FF
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // GIF: GIF87a / GIF89a
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  // PDF: %PDF-
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  // ZIP / DOCX (PK\x03\x04 or PK\x05\x06)
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) {
    const ext = path.extname(filename).toLowerCase();
    if (ext === '.docx') {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    return 'application/zip';
  }

  // Plain text / CSV / JSON check: no NUL bytes
  const ext = path.extname(filename).toLowerCase();
  if (['.txt', '.csv', '.json'].includes(ext)) {
    if (buf.includes(0x00)) return null;
    const text = buf.toString('utf8');
    if (ext === '.json') {
      try {
        JSON.parse(text);
        return 'application/json';
      } catch {
        return null;
      }
    }
    return ext === '.csv' ? 'text/csv' : 'text/plain';
  }

  return null;
}

export function isDetectedTypeCompatible(category, declaredMime, detectedMime) {
  if (!detectedMime || detectedMime === 'text/html-unsafe') return false;
  const rule = CATEGORY_RULES[category];
  if (!rule || !rule.allowedMimes.includes(detectedMime)) return false;

  // Normalize x-zip-compressed vs zip
  const norm = (m) => (m === 'application/x-zip-compressed' ? 'application/zip' : m);
  return norm(declaredMime) === norm(detectedMime);
}
