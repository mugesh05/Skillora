# Database backup and recovery

Skillrora uses SQLite (`node:sqlite`). SQLite is a relational database, not an object store; Cloudflare R2 cannot replace it. The database and uploads are separate persisted paths and must both be retained.

## Production storage

Set `SQLITE_PATH` and `UPLOADS_PATH` to directories on the same durable host volume or otherwise coordinate their backups. The Render blueprint mounts a persistent disk at `/var/data`, with the database at `/var/data/skillrora.db` and uploads at `/var/data/uploads`. Persistent disks require a paid hosting plan and may constrain horizontal scaling; this deployment uses one writable service instance.

Never use an ephemeral container filesystem for production records. Verify durability by creating a controlled test record and file, restarting the service, and confirming both remain. Do not copy a live SQLite database file alone while WAL mode is active.

## Backup procedure

1. Schedule backups during a maintenance window and restrict access to the operator host.
2. Use SQLite's online backup API/CLI (for example, `sqlite3 /var/data/skillrora.db ".backup '/secure-backup/skillrora-YYYYMMDD.db'"`) rather than copying the live database file.
3. Back up uploaded files from `/var/data/uploads` at the same recovery point. Use a private, encrypted destination with least-privilege access.
4. Verify the backup with `PRAGMA integrity_check` and record its timestamp, size, and checksum. Do not put customer data, database backups, or their checksums in public logs or Git.
5. Retain multiple encrypted recovery points according to an approved retention policy and periodically test restoration.

The CLI example requires the SQLite command-line tool to be installed separately; it is not a project dependency. Protect backups as customer data and comply with applicable retention/deletion obligations.

## Recovery procedure

1. Stop the application and prevent writes.
2. Restore the database and matching uploads backup to the intended durable mount. Preserve an untouched copy of the pre-recovery state for incident investigation where policy permits.
3. Run `PRAGMA integrity_check` using SQLite and require the result `ok`.
4. Start the application with the restored `SQLITE_PATH`/`UPLOADS_PATH`; startup migrations must complete without errors.
5. Verify health, login, ticket/order records, and authorized file retrieval with non-sensitive test accounts before restoring traffic.
6. Document the recovery point and any missing records. Never claim a backup is valid until a restore test succeeds.
