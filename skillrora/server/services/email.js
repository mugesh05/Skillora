import nodemailer from 'nodemailer'

const port = Number(process.env.SMTP_PORT)
const host = process.env.SMTP_HOST?.trim()
const user = process.env.SMTP_USER?.trim()
const pass = process.env.SMTP_PASS
const from = process.env.EMAIL_FROM?.trim()
const configured = Boolean(host && Number.isInteger(port) && port > 0 && from && user && pass)
const transporter = configured
  ? nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port === 587,
      auth: { user, pass },
    })
  : null

if (!configured) {
  console.warn('[email] SMTP is not configured; email notifications are disabled.')
}

export const isEmailConfigured = () => configured

export async function sendEmail({ to, subject, text, html }) {
  if (!configured) return { configured: false, sent: false }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await transporter.sendMail({ from, to, subject, text, html })
      return { configured: true, sent: true }
    } catch (error) {
      if (attempt === 3) {
        const code = typeof error?.code === 'string' ? error.code : 'unknown'
        console.error(`[email] Delivery failed after ${attempt} attempts (code: ${code}).`)
        return { configured: true, sent: false }
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 250))
    }
  }

  return { configured: true, sent: false }
}
