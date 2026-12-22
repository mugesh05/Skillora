import { Router } from 'express'
import bcrypt from 'bcryptjs'
import crypto, { createHash } from 'node:crypto'
import { db } from '../db.js'
import { requireAuth, revokeToken, sanitizeUser, signToken } from '../middleware/auth.js'
import { passwordResetLimiter } from '../middleware/rateLimiter.js'
import { isEmailConfigured, sendEmail } from '../services/email.js'

const router = Router()

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const TINTS = ['#e6d5c8', '#d9e2ee', '#d7ece2', '#f4d9e1', '#dce4f5']

function tokensMatch(expected, supplied) {
  if (typeof expected !== 'string' || typeof supplied !== 'string' || !expected || !supplied) return false
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(supplied, 'utf8')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

router.post('/bootstrap-admin', (req, res) => {
  const configuredToken = process.env.ADMIN_BOOTSTRAP_TOKEN
  const suppliedToken = req.body?.bootstrapToken
  if (!tokensMatch(configuredToken, suppliedToken)) {
    return res.status(403).json({ error: 'Invalid admin bootstrap token.' })
  }
  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin'").get()
  if (existingAdmin) {
    return res.status(409).json({ error: 'An administrator account already exists.' })
  }
  const { email, password } = req.body || {}
  if (!email || !EMAIL_RE.test(String(email).trim()) || !password || String(password).length < 12) {
    return res.status(400).json({ error: 'A valid email and password of at least 12 characters are required.' })
  }
  const normalizedEmail = String(email).trim().toLowerCase()
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)) {
    return res.status(409).json({ error: 'An account with this email already exists.' })
  }
  const name = 'Skillrora Administrator'
  const result = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, initials, tint, title, email_verified)
    VALUES (?, ?, ?, 'admin', 'SA', '#0f172a', 'Skillrora Administrator', 1)
  `).run(name, normalizedEmail, bcrypt.hashSync(String(password), 12))
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json({ user: sanitizeUser(user), token: signToken(user) })
})

function makeInitials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'U'
}

router.post('/register', async (req, res) => {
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
  `).run(name.trim(), normalizedEmail, passwordHash, role, initials, tint, defaultTitle, String(wallet_address || '').trim(),
    createHash('sha256').update(verificationToken).digest('hex'), verificationExpires)

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid)

  db.prepare(`
    INSERT INTO notifications (user_id, type, title, body, link)
    VALUES (?, 'system', 'Welcome to Skillrora!', ?, ?)
  `).run(
    user.id,
    'Choose Buyer or Seller mode to personalize your workspace. You can switch anytime.',
    '/select-role'
  )

  const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`
  const verificationUrl = `${appUrl}/api/auth/verify-email?token=${verificationToken}`
  const mailResult = await sendEmail({
    to: normalizedEmail,
    subject: 'Skillrora Email Verification',
    text: `Please verify your email by clicking the link: ${verificationUrl}`,
    html: `<p>Please verify your email by clicking <a href="${verificationUrl}">here</a>.</p>`,
  })
  const token = signToken(user)
  res.status(201).json({
    token,
    user: sanitizeUser(user),
    emailSent: mailResult.sent,
    message: mailResult.sent
      ? 'Please verify your email address. Check your inbox for the verification link.'
      : mailResult.configured
        ? 'Account created, but the verification email could not be sent. Please contact support.'
        : 'Account created, but email is not configured. Contact support to verify your account.',
  })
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

router.post('/logout', requireAuth, (req, res) => {
  const token = req.headers.authorization.slice(7)
  revokeToken(token)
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

router.post('/forgot-password', passwordResetLimiter, async (req, res) => {
  const { email } = req.body || {}
  if (!email || !EMAIL_RE.test(String(email).trim())) {
    return res.status(400).json({ error: 'Please enter a valid email address.' })
  }
  const normalizedEmail = String(email).trim().toLowerCase()
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)
  let devResetToken = null
  if (user) {
    const token = crypto.randomBytes(24).toString('hex')
    const expires = Date.now() + 60 * 60 * 1000 // 1 hour
    db.prepare('UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?')
      .run(createHash('sha256').update(token).digest('hex'), expires, user.id)
    if (process.env.NODE_ENV !== 'production') {
      devResetToken = token
    }
    const resetUrl = `${process.env.APP_URL || `${req.protocol}://${req.get('host')}`}/forgot-password?token=${token}`
    await sendEmail({
      to: normalizedEmail,
      subject: 'Skillrora password reset',
      text: `Use this link within one hour to reset your password: ${resetUrl}`,
    })
  }
  const emailConfigured = isEmailConfigured()
  res.json({
    message: emailConfigured
      ? 'If an account matches that email, a password reset link will be sent.'
      : 'Password reset email is not configured. Please contact support.',
    emailConfigured,
    ...(devResetToken ? { devResetToken } : {}),
  })
})

router.post('/reset-password', passwordResetLimiter, (req, res) => {
  const { token, password } = req.body || {}
  if (!token || !password || String(password).length < 8) {
    return res.status(400).json({ error: 'Valid reset token and password (min 8 chars) are required.' })
  }
  const tokenHash = createHash('sha256').update(String(token)).digest('hex')
  const user = db.prepare('SELECT id, reset_expires FROM users WHERE reset_token = ?').get(tokenHash)
  if (!user || !user.reset_expires || Number(user.reset_expires) < Date.now()) {
    return res.status(400).json({ error: 'Reset token is invalid or has expired.' })
  }
  const hash = bcrypt.hashSync(String(password), 10)
  db.prepare('UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires = NULL WHERE id = ?').run(hash, user.id)
  res.json({ message: 'Your password has been reset. You can now log in.' })
})

router.get('/verify-email', (req, res) => {
  const { token } = req.query || {}
  if (!token) {
    return res.status(400).json({ error: 'Verification token required' })
  }
  const user = db
    .prepare('SELECT id, verification_expires FROM users WHERE verification_token = ?')
    .get(createHash('sha256').update(String(token)).digest('hex'))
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

