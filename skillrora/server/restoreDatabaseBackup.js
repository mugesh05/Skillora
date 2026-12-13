import path from 'node:path'
import { restoreDatabaseBackup } from './services/databaseBackup.js'
import { getR2Client } from './services/r2Storage.js'

const [objectKey, destination] = process.argv.slice(2)
if (!objectKey || !destination) {
  throw new Error('Usage: node server/restoreDatabaseBackup.js <backup-object-key> <new-database-path>')
}

const result = await restoreDatabaseBackup({
  client: getR2Client(),
  bucket: process.env.R2_BACKUP_BUCKET_NAME,
  objectKey,
  destinationPath: path.resolve(destination),
})
console.info(`Integrity-checked database restore created at ${result.destinationPath} (${result.bytes} bytes).`)
