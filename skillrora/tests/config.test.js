import assert from 'node:assert/strict'
import test from 'node:test'
import { validateProductionConfig } from '../server/config.js'

const configNames = [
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
  'R2_ENDPOINT',
  'R2_ACCOUNT_ID',
  'ESCROW_MODE',
  'NODE_ENV',
]

function withProductionConfig(overrides, callback) {
  const original = Object.fromEntries(configNames.map((name) => [name, process.env[name]]))
  for (const name of configNames) delete process.env[name]
  Object.assign(process.env, {
    NODE_ENV: 'production',
    APP_URL: 'https://skillrora.example',
    CORS_ORIGIN: 'https://skillrora.example',
    SQLITE_PATH: '/var/data/skillrora.db',
    UPLOADS_PATH: '/var/data/uploads',
    JWT_SECRET: 'a'.repeat(48),
    ADMIN_PASSWORD: 'a-strong-admin-password',
    SMTP_HOST: 'smtp.example',
    SMTP_PORT: '587',
    SMTP_USER: 'smtp-user',
    SMTP_PASS: 'smtp-password',
    EMAIL_FROM: 'support@skillrora.example',
    R2_ACCESS_KEY_ID: 'test-access-key',
    R2_SECRET_ACCESS_KEY: 'test-secret-key',
    R2_BUCKET_NAME: 'skillrora-app',
    R2_PUBLIC_BASE_URL: 'https://files.example',
    R2_BACKUP_BUCKET_NAME: 'skillrora-backups',
    R2_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
    ESCROW_MODE: 'disabled',
    ...overrides,
  })
  try {
    callback()
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

test('production configuration accepts complete non-escrow service settings', () => {
  withProductionConfig({}, () => assert.doesNotThrow(validateProductionConfig))
})

test('production configuration rejects missing backup and email settings and any enabled escrow mode', () => {
  withProductionConfig({ R2_BACKUP_BUCKET_NAME: '', SMTP_PASS: '', ESCROW_MODE: 'onchain' }, () => {
    assert.throws(validateProductionConfig, /SMTP_PASS, R2_BACKUP_BUCKET_NAME/)
  })
  withProductionConfig({ ESCROW_MODE: 'onchain' }, () => {
    assert.throws(validateProductionConfig, /ESCROW_MODE=disabled/)
  })
})

test('production configuration requires dedicated backup storage and strong app secrets', () => {
  withProductionConfig({ R2_BACKUP_BUCKET_NAME: 'skillrora-app' }, () => {
    assert.throws(validateProductionConfig, /dedicated bucket/)
  })
  withProductionConfig({ JWT_SECRET: 'short' }, () => {
    assert.throws(validateProductionConfig, /at least 32 characters/)
  })
  withProductionConfig({ ADMIN_PASSWORD: 'short' }, () => {
    assert.throws(validateProductionConfig, /at least 12 characters/)
  })
  withProductionConfig({ SMTP_PORT: 'invalid' }, () => {
    assert.throws(validateProductionConfig, /SMTP_PORT must be a valid TCP port/)
  })
  withProductionConfig({ CORS_ORIGIN: 'http://skillrora.example' }, () => {
    assert.throws(validateProductionConfig, /CORS_ORIGIN must use HTTPS/)
  })
})
