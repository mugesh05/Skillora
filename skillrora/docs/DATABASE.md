# Database backup and recovery

Skillrora uses SQLite (`node:sqlite`). SQLite is a relational database, not an object store; Cloudflare R2 cannot replace it. The database and uploads are separate persisted paths and must both be retained.

## Production storage

Set `SQLITE_PATH` and `UPLOADS_PATH` to directories on the same durable host volume or otherwise coordinate their backups. The Render blueprint mounts a persistent disk at `/var/data`, with the database at `/var/data/skillrora.db` and uploads at `/var/data/uploads`. Persistent disks require a paid hosting plan and may constrain horizontal scaling; this deployment uses one writable service instance.

Never use an ephemeral container filesystem for production records. Verify durability by creating a controlled test record and file, restarting the service, and confirming both remain. Do not copy a live SQLite database file alone while WAL mode is active.

## Automated SQLite backups

The production process creates a consistent SQLite snapshot with `VACUUM INTO` at startup and every 24 hours. It verifies `PRAGMA integrity_check`, uploads the snapshot to the dedicated private `R2_BACKUP_BUCKET_NAME`, and removes snapshots older than seven days only after the new upload succeeds. Startup aborts if the required initial backup cannot be created. SQLite remains the primary database; this object copy is a recovery artifact, not a replacement for SQLite.

Configure a dedicated, non-public R2 bucket separate from `R2_BUCKET_NAME`. Restrict its credentials to the required object operations, enable the provider's at-rest encryption, and monitor server logs for backup failures. Logs must not contain database contents, object checksums, or credentials. The backup job covers the SQLite database only; coordinate uploaded-file retention and recovery separately.

Backup and restore behavior can be checked locally with `npm run test:backup`. The automated test uses a disposable database and a mocked object-store client; it does not verify live R2 credentials or bucket policy.

## Recovery procedure

1. Stop the application and prevent writes. Preserve the existing database and uploads; do not overwrite or delete production data.
2. Select a verified key from the private backup bucket and restore to a new path first:

   ```sh
   npm run db:restore -- skillrora/sqlite/<backup-object-key>.sqlite /var/data/skillrora-restore.sqlite
   ```

   The command verifies SHA-256 metadata and SQLite integrity and refuses to overwrite an existing destination.
3. Keep the original database untouched. Review the recovery point and compare the restored database in a controlled environment before an authorized operator replaces the active database.
4. Restore/verify associated upload objects separately; the database backup does not contain R2 upload data.
5. Start with the intended `SQLITE_PATH`/`UPLOADS_PATH`; confirm migrations, health, login, ticket/order records, and authorized file retrieval using non-sensitive test accounts.
6. Record the recovery point and any missing records. Never claim a backup is valid until a restore test succeeds.

The R2-backed automated snapshots are stored in the separate private backup bucket. This process does not test a live production restore or guarantee recovery of uploaded files.
