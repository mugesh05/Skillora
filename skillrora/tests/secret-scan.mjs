import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const trackedFiles = execFileSync('git', ['ls-files', '-z'], { cwd: root })
  .toString('utf8')
  .split('\0')
  .filter(Boolean)

const forbiddenPaths = trackedFiles.filter((file) => {
  const normalized = file.replace(/\\/g, '/')
  return /(^|\/)\.env(?:$|\.)/.test(normalized) && !/(^|\/)\.env\.example$/.test(normalized)
    || /\.(?:db|sqlite)(?:-shm|-wal|-journal|\.bak|$)/i.test(normalized)
    || /\.(?:pem|key)$/i.test(normalized)
})
const patterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9_]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}\b/,
  /\bsk_live_[A-Za-z0-9]{16,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/,
  /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}\b/,
  /\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis):\/\/[^/\s:@]+:[^@\s/]{8,}@/i,
]
const credentialName = /(?:API[_-]?KEY|ACCESS[_-]?KEY(?:ID)?|SECRET(?:[_-]?ACCESS)?[_-]?KEY|PASSWORD|PASSWD|TOKEN|PRIVATE[_-]?KEY|CLIENT[_-]?SECRET|JWT[_-]?SECRET|SMTP[_-]?PASS)$/i
const quotedAssignment = /([A-Za-z][A-Za-z0-9_-]{0,80})\s*(?:=|:)\s*['"`]([A-Za-z0-9_+./=-]{8,})['"`]/g
const envAssignment = /^[ \t]*([A-Za-z][A-Za-z0-9_-]*)=([A-Za-z0-9_+./=-]{8,})[ \t]*$/gm
const placeholder = /^(?:test|demo|example|sample|placeholder|dummy|ci|e2e|strong|password|secret|token)|(?:^|[-_])(?:test|demo|example|sample|placeholder|dummy|ci|e2e|strong|password|secret|token)(?:[-_]|$)/i
const suspiciousFiles = []

for (const file of trackedFiles) {
  const absolutePath = path.join(root, file)
  const content = fs.readFileSync(absolutePath)
  if (content.includes(0)) continue
  const text = content.toString('utf8')
  const namedCredential = [...text.matchAll(quotedAssignment), ...text.matchAll(envAssignment)].some(([, name, value]) => (
    credentialName.test(name) && !placeholder.test(value)
  ))
  if (patterns.some((pattern) => pattern.test(text)) || namedCredential) suspiciousFiles.push(file)
}

if (forbiddenPaths.length || suspiciousFiles.length) {
  for (const file of [...new Set([...forbiddenPaths, ...suspiciousFiles])]) {
    console.error(`Potential secret or private data in tracked file: ${file}`)
  }
  process.exitCode = 1
} else {
  console.log(`Tracked-file secret scan passed (${trackedFiles.length} files; history not scanned).`)
}
