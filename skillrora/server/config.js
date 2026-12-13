export function validateProductionConfig() {
  if (process.env.NODE_ENV !== 'production') return

  const required = [
    'APP_URL',
    'CORS_ORIGIN',
    'SQLITE_PATH',
    'UPLOADS_PATH',
    'JWT_SECRET',
    'ADMIN_PASSWORD',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_USER',
    'SMTP_PASS',
    'EMAIL_FROM',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET_NAME',
    'R2_PUBLIC_BASE_URL',
    'R2_BACKUP_BUCKET_NAME',
  ]
  const missing = required.filter((name) => !process.env[name]?.trim())
  if (!process.env.R2_ENDPOINT?.trim() && !process.env.R2_ACCOUNT_ID?.trim()) {
    missing.push('R2_ENDPOINT or R2_ACCOUNT_ID')
  }
  if (missing.length) {
    throw new Error(`Missing required production configuration: ${missing.join(', ')}`)
  }

  if (process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production.')
  }
  if (process.env.ADMIN_PASSWORD.length < 12) {
    throw new Error('ADMIN_PASSWORD must be at least 12 characters in production.')
  }
  const smtpPort = Number(process.env.SMTP_PORT)
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
    throw new Error('SMTP_PORT must be a valid TCP port in production.')
  }
  for (const [name, value] of [['APP_URL', process.env.APP_URL], ['CORS_ORIGIN', process.env.CORS_ORIGIN]]) {
    let parsed
    try {
      parsed = new URL(value)
    } catch {
      throw new Error(`${name} must be a valid absolute URL in production.`)
    }
    if (parsed.protocol !== 'https:') {
      throw new Error(`${name} must use HTTPS in production.`)
    }
    if (name === 'CORS_ORIGIN' && (parsed.origin !== value || parsed.pathname !== '/' || parsed.search || parsed.hash)) {
      throw new Error('CORS_ORIGIN must be a single HTTPS origin without a path, query, or fragment.')
    }
  }
  if (process.env.R2_BUCKET_NAME === process.env.R2_BACKUP_BUCKET_NAME) {
    throw new Error('R2_BACKUP_BUCKET_NAME must be a dedicated bucket, separate from R2_BUCKET_NAME.')
  }
  if (process.env.ESCROW_MODE !== 'disabled') {
    throw new Error('Production startup requires ESCROW_MODE=disabled until real escrow has been reviewed and independently tested.')
  }
}
