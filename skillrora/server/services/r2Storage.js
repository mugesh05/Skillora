import crypto from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

let customClient = null;

export function setR2ClientForTesting(client) {
  customClient = client;
}

export function getR2Config() {
  const accountId = process.env.R2_ACCOUNT_ID || '';
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || '';
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || '';
  const bucket = process.env.R2_BUCKET_NAME || 'skillrora-storage';
  const endpoint = process.env.R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
  const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL || '';
  return { accountId, accessKeyId, secretAccessKey, bucket, endpoint, publicBaseUrl };
}

export function isR2Configured() {
  if (customClient) return true;
  const cfg = getR2Config();
  return Boolean(cfg.endpoint && cfg.accessKeyId && cfg.secretAccessKey && cfg.bucket);
}

export function getR2Client() {
  if (customClient) return customClient;
  const cfg = getR2Config();
  if (!cfg.endpoint || !cfg.accessKeyId || !cfg.secretAccessKey) {
    throw new Error('Cloudflare R2 credentials are not configured.');
  }
  return new S3Client({
    region: 'auto',
    endpoint: cfg.endpoint,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
}

export async function createPresignedUploadUrl({ objectKey, contentType, contentLength, expiresIn = 300 }) {
  const client = getR2Client();
  const { bucket } = getR2Config();
  const cmd = new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: contentType,
    ContentLength: contentLength,
  });
  return getSignedUrl(client, cmd, { expiresIn });
}

export async function createPresignedDownloadUrl({ objectKey, filename, expiresIn = 120 }) {
  const client = getR2Client();
  const { bucket } = getR2Config();
  const safeName = String(filename || 'download').replace(/["\r\n]/g, '_');
  const cmd = new GetObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ResponseContentDisposition: `inline; filename="${safeName}"`,
  });
  return getSignedUrl(client, cmd, { expiresIn });
}

export async function fetchR2ObjectForVerification(objectKey, { maxBytes = 25 * 1024 * 1024, sampleBytes = 65536 } = {}) {
  const client = getR2Client();
  const { bucket } = getR2Config();
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
  const headLength = Number(head.ContentLength ?? 0);
  if (!Number.isFinite(headLength) || headLength <= 0 || headLength > maxBytes) {
    return { contentLength: headLength, sampleBuffer: Buffer.alloc(0), checksum: '', oversized: headLength > maxBytes };
  }

  const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }));
  const hash = crypto.createHash('sha256');
  const sampleChunks = [];
  let sampleCollected = 0;
  let totalBytes = 0;

  for await (const chunk of res.Body) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new Error('Uploaded object exceeded maximum allowed byte limit during stream verification.');
    }
    hash.update(buf);
    if (sampleCollected < sampleBytes) {
      const slice = buf.subarray(0, sampleBytes - sampleCollected);
      sampleChunks.push(slice);
      sampleCollected += slice.length;
    }
  }

  return {
    contentLength: totalBytes,
    sampleBuffer: Buffer.concat(sampleChunks),
    checksum: hash.digest('hex'),
    oversized: false,
  };
}

export async function deleteR2Object(objectKey) {
  const client = getR2Client();
  const { bucket } = getR2Config();
  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }));
  } catch (err) {
    if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
      return;
    }
    throw err;
  }
}
