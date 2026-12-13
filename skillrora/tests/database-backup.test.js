import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { createDatabaseBackup, restoreDatabaseBackup } from '../server/services/databaseBackup.js'

test('creates an integrity-checked backup, prunes expired objects, and restores without overwriting', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skillora-backup-test-'))
  const databasePath = path.join(tempDir, 'source.sqlite')
  const restoredPath = path.join(tempDir, 'restored.sqlite')
  const database = new DatabaseSync(databasePath)
  database.exec('CREATE TABLE records (id INTEGER PRIMARY KEY, value TEXT NOT NULL)')
  database.prepare('INSERT INTO records (value) VALUES (?)').run('backup restore verification')

  const objects = new Map()
  const now = new Date('2026-12-12T12:00:00.000Z')
  const expiredKey = 'skillrora/sqlite/expired.sqlite'
  objects.set(expiredKey, {
    bytes: Buffer.from('expired'),
    lastModified: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
    metadata: {},
  })
  const client = {
    async send(command) {
      if (command instanceof PutObjectCommand) {
        const chunks = []
        for await (const chunk of command.input.Body) chunks.push(Buffer.from(chunk))
        objects.set(command.input.Key, {
          bytes: Buffer.concat(chunks),
          lastModified: now,
          metadata: command.input.Metadata,
        })
        return {}
      }
      if (command instanceof ListObjectsV2Command) {
        return {
          Contents: [...objects.entries()]
            .filter(([key]) => key.startsWith(command.input.Prefix))
            .map(([Key, object]) => ({ Key, LastModified: object.lastModified })),
          IsTruncated: false,
        }
      }
      if (command instanceof DeleteObjectsCommand) {
        for (const { Key } of command.input.Delete.Objects) objects.delete(Key)
        return { Errors: [] }
      }
      if (command instanceof GetObjectCommand) {
        const object = objects.get(command.input.Key)
        if (!object) throw new Error('missing object')
        return { Body: Readable.from([object.bytes]), Metadata: object.metadata }
      }
      throw new Error(`Unexpected S3 command: ${command.constructor.name}`)
    },
  }

  try {
    const result = await createDatabaseBackup({
      database,
      databasePath,
      bucket: 'dedicated-backups',
      client,
      now,
    })
    assert.equal(objects.has(expiredKey), false)
    assert.match(result.objectKey, /^skillrora\/sqlite\/skillrora-/)
    assert.ok(result.bytes > 0)

    const restored = await restoreDatabaseBackup({
      client,
      bucket: 'dedicated-backups',
      objectKey: result.objectKey,
      destinationPath: restoredPath,
    })
    assert.equal(restored.bytes, result.bytes)
    const restoredDb = new DatabaseSync(restoredPath)
    try {
      assert.equal(restoredDb.prepare('SELECT value FROM records').get().value, 'backup restore verification')
      assert.equal(restoredDb.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    } finally {
      restoredDb.close()
    }
    await assert.rejects(
      restoreDatabaseBackup({ client, bucket: 'dedicated-backups', objectKey: result.objectKey, destinationPath: restoredPath }),
      /already exists/,
    )
  } finally {
    database.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
})

test('refuses to restore a backup with a mismatched checksum', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skillora-backup-invalid-test-'))
  const destinationPath = path.join(tempDir, 'restored.sqlite')
  const bytes = Buffer.from('not a sqlite database')
  const client = {
    async send(command) {
      assert.ok(command instanceof GetObjectCommand)
      return {
        Body: Readable.from([bytes]),
        Metadata: { sha256: crypto.createHash('sha256').update('different bytes').digest('hex') },
      }
    },
  }
  try {
    await assert.rejects(
      restoreDatabaseBackup({
        client,
        bucket: 'dedicated-backups',
        objectKey: 'skillrora/sqlite/corrupt.sqlite',
        destinationPath,
      }),
      /SHA-256 integrity check/,
    )
    assert.equal(fs.existsSync(destinationPath), false)
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
})
