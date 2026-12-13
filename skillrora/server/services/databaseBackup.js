import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createReadStream, createWriteStream } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { getR2Client } from './r2Storage.js'

const BACKUP_PREFIX = 'skillrora/sqlite/'
const RETENTION_DAYS = 7

function assertIntegrity(databasePath) {
  const checkDb = new DatabaseSync(databasePath)
  try {
    const result = checkDb.prepare('PRAGMA integrity_check').get()
    if (result?.integrity_check !== 'ok') {
      throw new Error('SQLite integrity check failed for the backup file.')
    }
  } finally {
    checkDb.close()
  }
}

async function checksumFile(filePath) {
  const hash = crypto.createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

function quoteSqliteString(value) {
  return `'${value.replace(/'/g, "''")}'`
}

async function pruneExpiredBackups({ client, bucket, now, retentionDays }) {
  const cutoff = now.getTime() - retentionDays * 24 * 60 * 60 * 1000
  let continuationToken
  do {
    const page = await client.send(new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: BACKUP_PREFIX,
      ContinuationToken: continuationToken,
    }))
    const expired = (page.Contents || [])
      .filter((object) => object.Key?.startsWith(BACKUP_PREFIX))
      .filter((object) => object.LastModified instanceof Date && object.LastModified.getTime() < cutoff)
      .map((object) => ({ Key: object.Key }))

    if (expired.length) {
      const deleted = await client.send(new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: expired, Quiet: true },
      }))
      if (deleted.Errors?.length) {
        throw new Error(`Failed to delete ${deleted.Errors.length} expired SQLite backup object(s).`)
      }
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (continuationToken)
}

export async function createDatabaseBackup({
  database,
  databasePath,
  bucket = process.env.R2_BACKUP_BUCKET_NAME,
  client = getR2Client(),
  now = new Date(),
  retentionDays = RETENTION_DAYS,
}) {
  if (!database || !databasePath || !bucket) {
    throw new Error('SQLite backup requires a database, database path, and dedicated R2 backup bucket.')
  }
  if (bucket === process.env.R2_BUCKET_NAME) {
    throw new Error('SQLite backups must use a dedicated R2 bucket.')
  }
  if (!Number.isInteger(retentionDays) || retentionDays < 1) {
    throw new Error('SQLite backup retention must be at least one day.')
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skillora-sqlite-backup-'))
  const snapshotPath = path.join(tempDir, 'snapshot.sqlite')
  try {
    database.exec(`VACUUM INTO ${quoteSqliteString(snapshotPath)}`)
    assertIntegrity(snapshotPath)
    const checksum = await checksumFile(snapshotPath)
    const bytes = fs.statSync(snapshotPath).size
    const timestamp = now.toISOString().replace(/[:.]/g, '-')
    const objectKey = `${BACKUP_PREFIX}skillrora-${timestamp}-${crypto.randomUUID()}.sqlite`

    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      Body: createReadStream(snapshotPath),
      ContentLength: bytes,
      ContentType: 'application/vnd.sqlite3',
      Metadata: { sha256: checksum },
    }))
    await pruneExpiredBackups({ client, bucket, now, retentionDays })
    return { objectKey, bytes }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

export async function restoreDatabaseBackup({
  client = getR2Client(),
  bucket = process.env.R2_BACKUP_BUCKET_NAME,
  objectKey,
  destinationPath,
}) {
  if (!client || !bucket || !objectKey || !destinationPath) {
    throw new Error('Database restore requires an R2 client, backup bucket, object key, and destination path.')
  }

  const targetPath = path.resolve(destinationPath)
  if (fs.existsSync(targetPath)) {
    throw new Error('Restore destination already exists; choose a new path to avoid overwriting data.')
  }
  const parentDir = path.dirname(targetPath)
  fs.mkdirSync(parentDir, { recursive: true })
  const tempDir = fs.mkdtempSync(path.join(parentDir, '.skillora-restore-'))
  const tempPath = path.join(tempDir, 'restore.sqlite')
  try {
    const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }))
    if (!response.Body || !response.Metadata?.sha256) {
      throw new Error('Backup object is missing its data stream or integrity metadata.')
    }
    await pipeline(response.Body, createWriteStream(tempPath, { flags: 'wx' }))
    const checksum = await checksumFile(tempPath)
    if (checksum !== response.Metadata.sha256) {
      throw new Error('Downloaded SQLite backup failed its SHA-256 integrity check.')
    }
    assertIntegrity(tempPath)
    fs.linkSync(tempPath, targetPath)
    return { destinationPath: targetPath, bytes: fs.statSync(targetPath).size }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}
