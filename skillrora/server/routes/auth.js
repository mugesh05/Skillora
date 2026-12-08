import { Router } from 'express'
import nodemailer from 'nodemailer'

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'localhost',
  port: Number(process.env.SMTP_PORT) || 1025,
  secure: false,
  auth: {
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || ''
  }
})

import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import { db } from '../db.js'
import { requireAuth, sanitizeUser, signToken } from '../middleware/auth.js'

const router = Router()

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const TINTS = ['#e6d5c8', '#d9e2ee', '#d7ece2', '#f4d9e1', '#dce4f5']

function makeInitials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'U'
}

router.post('/register', (req, res) => {
  const { name, email, password, role: requestedRole, title, wallet_address = '' } = req.body || {}
  if (requestedRole === 'admin') {
    return res.status(403).json({ error: 'Admin role cannot be assigned during public registration.' })
  }
  if (!name || typeof name !== 'string' || name.trim().length < 2) {
    return res.status(400).json({ error: 'Full name must be at least 2 characters.' })
  }
  if (!email || !EMAIL_RE.test(String(email).trim())) {
    return res.status(400).json({ error: 'Please provide a valid email address.' })
  }
  if (!password || String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' })
  }

  const normalizedEmail = String(email).trim().toLowerCase()
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' })
  }

  const role = 'client'
  const passwordHash = bcrypt.hashSync(String(password), 10)
  const initials = makeInitials(name)
  const tint = TINTS[Math.floor(Math.random() * TINTS.length)]
  const defaultTitle = title?.trim() || 'Skillrora Member'

  const verificationToken = crypto.randomBytes(20).toString('hex')
  const verificationExpires = Date.now() + 24 * 60 * 60 * 1000 // 24h
  const result = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, initials, tint, title, wallet_address, email_verified, verification_token, verification_expires, mode_selected)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0)
  `).run(name.trim(), normalizedEmail, passwordHash, role, initials, tint, defaultTitle, String(wallet_address || '').trim(), verificationToken, verificationExpires)

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid)

  db.prepare(`
    INSERT INTO notifications (user_id, type, title, body, link)
    VALUES (?, 'system', 'Welcome to Skillrora!', ?, ?)
  `).run(
    user.id,
    'Choose Buyer or Seller mode to personalize your workspace. You can switch anytime.',
    '/select-role'
  )

  // Send verification email only when SMTP_HOST is configured
  if (process.env.SMTP_HOST) {
    const baseUrl = process.env.APP_URL || process.env.CORS_ORIGIN || 'http://localhost:5000'
    const verificationUrl = `${baseUrl.replace(/\/$/, '')}/api/auth/verify-email?token=${verificationToken}`
    transporter.sendMail({
      from: process.env.EMAIL_FROM || 'no-reply@skillrora.com',
      to: email.trim(),
      subject: 'Skillrora Email Verification',
      text: `Please verify your email by clicking the link: ${verificationUrl}`,
      html: `<p>Please verify your email by clicking <a href="${verificationUrl}">here</a>.</p>`
    }).catch(err => console.error('Email send error:', err))
  }
  const token = signToken(user)
  res.status(201).json({ token, user: sanitizeUser(user), message: 'Please verify your email address. Check your inbox for the verification link.' })
})

router.post('/login', (req, res) => {
  const { email, password } = req.body || {}
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' })
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase())
  if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' })
  }

  const token = signToken(user)
  res.json({ token, user: sanitizeUser(user) })
})

router.post('/logout', (_req, res) => {
  res.json({ ok: true })
})

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) })
})

function normalizeMode(raw) {
  if (raw === 'buyer' || raw === 'client') return 'client'
  if (raw === 'seller' || raw === 'freelancer') return 'freelancer'
  return null
}

router.post('/select-role', requireAuth, (req, res) => {
  if (req.user.role === 'admin') {
    return res.status(403).json({ error: 'Admin permissions cannot be modified via role selection.' })
  }
  const rawMode = req.body?.mode ?? req.body?.role
  if (rawMode === 'admin') {
    return res.status(403).json({ error: 'Admin role cannot be selected.' })
  }
  const targetRole = normalizeMode(rawMode)
  if (!targetRole) {
    return res.status(400).json({ error: 'Please select a valid mode: buyer (client) or seller (freelancer).' })
  }

  db.prepare('UPDATE users SET role = ?, mode_selected = 1 WHERE id = ?').run(targetRole, req.user.id)
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  const token = signToken(updated)
  res.json({ token, user: sanitizeUser(updated) })
})

router.post('/switch-mode', requireAuth, (req, res) => {
  if (req.user.role === 'admin') {
    return res.status(403).json({ error: 'Admin accounts cannot switch to buyer/seller mode.' })
  }
  const rawMode = req.body?.mode ?? req.body?.role
  if (rawMode === 'admin') {
    return res.status(403).json({ error: 'Admin role cannot be assigned.' })
  }
  const targetRole = rawMode
    ? normalizeMode(rawMode)
    : (req.user.role === 'client' ? 'freelancer' : 'client')

  if (!targetRole) {
    return res.status(400).json({ error: 'Invalid target mode. Use buyer (client) or seller (freelancer).' })
  }

  const { title } = req.body || {}
  if (title && typeof title === 'string' && title.trim()) {
    db.prepare('UPDATE users SET role = ?, mode_selected = 1, title = ? WHERE id = ?')
      .run(targetRole, title.trim(), req.user.id)
  } else {
    db.prepare('UPDATE users SET role = ?, mode_selected = 1 WHERE id = ?')
      .run(targetRole, req.user.id)
  }

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  const token = signToken(updated)
  res.json({ token, user: sanitizeUser(updated) })
})

router.post('/bootstrap-admin', (req, res) => {
  const bootstrapToken = process.env.ADMIN_BOOTSTRAP_TOKEN || ''
  const providedToken = req.headers['x-bootstrap-token'] || req.body?.bootstrapToken || ''
  if (!bootstrapToken || !providedToken || providedToken !== bootstrapToken) {
    return res.status(403).json({ error: 'Invalid or disabled admin bootstrap token.' })
  }
  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin'").get()
  if (existingAdmin) {
    return res.status(409).json({ error: 'An administrator account already exists.' })
  }
  const { name = 'Skillrora Admin', email, password } = req.body || {}
  if (!email || !EMAIL_RE.test(String(email).trim())) {
    return res.status(400).json({ error: 'Valid email address is required.' })
  }
  if (!password || String(password).length < 12) {
    return res.status(400).json({ error: 'Admin password must be at least 12 characters.' })
  }
  const normalizedEmail = String(email).trim().toLowerCase()
  const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)
  if (existingUser) {
    return res.status(409).json({ error: 'An account with this email already exists.' })
  }
  const hash = bcrypt.hashSync(String(password), 12)
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, initials, tint, title, bio, wallet_network, must_change_password, email_verified)
    VALUES (?, ?, ?, 'admin', 'AD', '#0f172a', 'Skillrora Global Administrator', 'Platform escrow mediator and system administrator.', 'Polygon', 0, 1)
  `).run(String(name).trim() || 'Skillrora Admin', normalizedEmail, hash)
  const admin = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)
  const token = signToken(admin)
  res.status(201).json({ token, user: sanitizeUser(admin) })
})

router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {}
  if (!currentPassword || !newPassword || String(newPassword).length < 10) {
    return res.status(400).json({ error: 'Current password and new password (min 10 chars) are required.' })
  }
  if (!bcrypt.compareSync(String(currentPassword), req.user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' })
  }
  const hash = bcrypt.hashSync(String(newPassword), 12)
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(hash, req.user.id)
  res.json({ ok: true, message: 'Password updated successfully.' })
})

router.post('/forgot-password', (req, res) => {
  const { email } = req.body || {}
  if (!email || !EMAIL_RE.test(String(email).trim())) {
    return res.status(400).json({ error: 'Please enter a valid email address.' })
  }
  const normalizedEmail = String(email).trim().toLowerCase()
  const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(normalizedEmail)
  let devResetToken = null
  if (user) {
    const rawToken = crypto.randomBytes(32).toString('hex')
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
    const expires = Date.now() + 60 * 60 * 1000 // 1 hour
    db.prepare('UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?').run(tokenHash, expires, user.id)
    if (process.env.SMTP_HOST) {
      const baseUrl = (process.env.APP_URL || process.env.CORS_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')
      const resetUrl = `${baseUrl}/forgot-password?token=${rawToken}`
      transporter.sendMail({
        from: process.env.EMAIL_FROM || 'no-reply@skillrora.com',
        to: user.email,
        subject: 'Skillrora Password Reset',
        text: `Reset your Skillrora password using this single-use link (valid for 1 hour): ${resetUrl}`,
        html: `<p>Reset your Skillrora password using this single-use link (valid for 1 hour): <a href="${resetUrl}">Reset Password</a></p>`,
      }).catch(() => console.error('Password reset email delivery failed.'))
    } else if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
      devResetToken = rawToken
    }
  }
  res.json({
    message: 'If an account matches that email, a password reset link has been generated.',
    ...(devResetToken ? { devResetToken } : {}),
  })
})

router.post('/reset-password', (req, res) => {
  const { token, password } = req.body || {}
  if (!token || !password || String(password).length < 8) {
    return res.status(400).json({ error: 'Valid reset token and password (min 8 chars) are required.' })
  }
  const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex')
  const user = db.prepare('SELECT id, reset_expires FROM users WHERE reset_token = ?').get(tokenHash)
  if (!user || !user.reset_expires || Number(user.reset_expires) < Date.now()) {
    return res.status(400).json({ error: 'Reset token is invalid or has expired.' })
  }
  const hash = bcrypt.hashSync(String(password), 12)
  const updated = db.prepare(
    'UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires = NULL, must_change_password = 0 WHERE id = ? AND reset_token = ?'
  ).run(hash, user.id, tokenHash)
  if (updated.changes === 0) {
    return res.status(400).json({ error: 'Reset token has already been used.' })
  }
  res.json({ message: 'Your password has been reset. You can now log in.' })
})

router.get('/verify-email', (req, res) => {
  const { token } = req.query || {}
  if (!token) {
    return res.status(400).json({ error: 'Verification token required' })
  }
  const user = db
    .prepare('SELECT id, verification_expires FROM users WHERE verification_token = ?')
    .get(token)
  if (!user) {
    return res.status(400).json({ error: 'Invalid verification token' })
  }
  if (Number(user.verification_expires) < Date.now()) {
    return res.status(400).json({ error: 'Verification token has expired' })
  }
  db.prepare('UPDATE users SET email_verified = 1, verification_token = NULL, verification_expires = NULL WHERE id = ?').run(user.id)
  res.json({ message: 'Email successfully verified' })
})

export default router

