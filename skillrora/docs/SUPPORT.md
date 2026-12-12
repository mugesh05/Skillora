# Customer support configuration

## In-app tickets

Customers and freelancers can open `/support` to create tickets for payment, order, account, technical issue, refund, or other topics. Ticket creation is rate-limited; customers see only tickets they own. Admins can open the same page to filter by status, assign an admin, update priority/status, reply, and close tickets. Replies are retained in ticket history and create an in-app notification.

Ticket email confirmations and reply notices are sent only when all SMTP variables are configured. The server logs a one-time configuration warning when SMTP is unavailable; ticket responses explicitly report that email was not sent. Delivery retries are bounded, and logs contain no recipient address or message content. Do not rely on email as the only support record.

## SMTP

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM` in the hosting secret manager. Use a provider account authorized to send from `EMAIL_FROM`, TLS-enabled SMTP, and a dedicated app credential. Test verification, password reset, ticket creation, and admin reply delivery with non-production accounts. Unavailable email does not prevent account creation or ticket creation; verification/password recovery may therefore require operator assistance.

Automated order confirmation, payment confirmation, delivery/completion email, durable email deduplication, and an email outbox are not implemented. Do not advertise those notifications as available.

## WhatsApp

Set `VITE_SUPPORT_WHATSAPP_NUMBER` to the official business number in international format using digits only (country code included, no `+`, spaces, or punctuation). It is a public build-time variable, not a secret. Rebuild and deploy the frontend after changing it. The Help Center shows a WhatsApp link only when a number is configured; the user must choose to open and send the prefilled message. No phone number is hardcoded and the application never sends unsolicited messages.

Without a configured number, use the in-app ticket path. Do not use a personal or placeholder number in production.

## Help Center content

The customer Help Center covers accounts, security, orders, delivery, payments, escrow, refunds, disputes, and messaging. Review its copy whenever production capabilities or support channels change; in particular, do not imply that simulated escrow moves funds.
