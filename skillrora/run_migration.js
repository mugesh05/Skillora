import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './server/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const migrationsDir = join(__dirname, 'server', 'migrations');
const files = readdirSync(migrationsDir)
  .filter(f => f.endsWith('.sql'))
  .sort();

let applied = 0;
for (const file of files) {
  const sqlPath = join(migrationsDir, file);
  const sql = readFileSync(sqlPath, 'utf8');
  try {
    db.exec(sql);
    console.log(`Applied ${file}`);
    applied++;
  } catch (e) {
    // If the error is due to an already‑existing column/index, skip it; otherwise abort.
    const msg = e.message.toLowerCase();
    if (msg.includes('duplicate column') || msg.includes('duplicate index') || msg.includes('already exists')) {
      console.warn(`Skipping ${file}: ${e.message}`);
      continue;
    }
    console.error(`Failed to apply ${file}:`, e.message);
    process.exit(1);
  }
}
console.log(`All ${applied} migrations applied.`);
