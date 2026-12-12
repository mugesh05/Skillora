import { createRequire } from 'node:module'
const require = createRequire(new URL('../package.json', import.meta.url))
const PORT = process.env.TEST_PORT || 5000
const B = `http://localhost:${PORT}/api`
let pass = 0, fail = 0
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  -> ' + extra}`) }
async function call(method, path, token, body) {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined })
  let j = null; try { j = await r.json() } catch {}
  return { s: r.status, j }
}
const login = async (e, p) => (await call('POST', '/auth/login', null, { email: e, password: p })).j?.token
const hash = () => '0x' + [...Array(64)].map(() => Math.floor(Math.random() * 16).toString(16)).join('')
const short = (r) => JSON.stringify(r).slice(0, 220)

// --- public
let r = await call('GET', '/health'); ok('health', r.s === 200)
r = await call('GET', '/home'); ok('/api/home (categories, featured gigs)', r.s === 200 && r.j?.featuredGigs?.length > 0, short(r))
r = await call('GET', '/gigs'); const gigs = r.j?.items || []; ok('gigs list', r.s === 200 && gigs.length > 0)
r = await call('GET', '/freelancers'); ok('freelancers list', r.s === 200 && r.j?.items?.length > 0)
r = await call('GET', '/projects'); ok('projects list', r.s === 200)

// --- auth
const email = `e2e${Date.now()}@example.com`
r = await call('POST', '/auth/register', null, { name: 'E2E Buyer', email, password: 'password123' }); ok('register', r.s === 201 && r.j?.token, short(r))
let buyerTok = r.j?.token
r = await call('POST', '/auth/select-role', buyerTok, { mode: 'buyer' }); ok('select-role buyer', r.s === 200)
buyerTok = r.j?.token || buyerTok
r = await call('POST', '/auth/logout', buyerTok); ok('logout endpoint', r.s === 200)
r = await call('GET', '/auth/me', buyerTok); ok('logout revokes session token', r.s === 401)
buyerTok = await login(email, 'password123')
const buyer = buyerTok
r = await call('GET', '/auth/me', buyer); ok('/auth/me after login', r.s === 200 && r.j?.user?.email === email)
const bootstrapPassword = 'E2EAdminPassword123!'
const boot = await call('POST', '/auth/bootstrap-admin', null, {
  bootstrapToken: process.env.ADMIN_BOOTSTRAP_TOKEN || 'e2e-bootstrap-token',
  email: 'e2e-admin@skillrora.local',
  password: bootstrapPassword,
})
ok('admin bootstrap', boot.s === 201, short(boot))
const adminTok = await login('e2e-admin@skillrora.local', bootstrapPassword)
const admin = (await call('GET', '/auth/me', adminTok)).j?.user

const gig = gigs[0]
const users = (await call('GET', '/admin/users', adminTok)).j?.items || []
const seller = users.find((u) => u.id === gig.seller_id)
const sellerTok = await login(seller.email, 'Skillrora123!'); ok('seller (seeded) login', !!sellerTok, seller.email)
const other = users.find((u) => u.role === 'freelancer' && u.id !== gig.seller_id)
const otherTok = await login(other.email, 'Skillrora123!'); ok('other freelancer login', !!otherTok)

// --- unauth protections
for (const [m, p, b] of [['POST', '/offers', { gig_id: gig.id, price: 5 }], ['GET', '/tickets'], ['GET', '/favorites'], ['POST', '/milestones', { order_id: 1, title: 'x', amount: 5 }], ['POST', '/gig_extras', { gig_id: gig.id, title: 'x', price: 5 }], ['POST', '/milestones/1/release']]) {
  r = await call(m, p, null, b); ok(`unauth ${m} ${p} -> 401`, r.s === 401, r.s)
}

// --- order + escrow
r = await call('POST', '/orders', buyer, { gig_id: gig.id }); const order = r.j?.order; ok('create order', r.s === 201 && order, short(r))
r = await call('POST', `/orders/${order.id}/escrow/deposit`, buyer, { tx_hash: 'short' }); ok('deposit rejects bad hash', r.s === 400)
r = await call('POST', `/orders/${order.id}/escrow/deposit`, sellerTok, { tx_hash: hash() }); ok('seller cannot deposit', r.s === 403)
const h1 = hash()
r = await call('POST', `/orders/${order.id}/escrow/deposit`, buyer, { tx_hash: h1 }); ok('escrow deposit (simulated)', r.s === 200 && r.j?.order?.escrow_status === 'in_escrow', short(r))
r = await call('POST', `/orders/${order.id}/escrow/deposit`, buyer, { tx_hash: hash() }); ok('double deposit blocked', r.s === 400)
r = await call('POST', '/orders', buyer, { gig_id: gig.id }); const order2 = r.j?.order
r = await call('POST', `/orders/${order2.id}/escrow/deposit`, buyer, { tx_hash: h1 }); ok('tx hash replay blocked', r.s === 409, short(r))
r = await call('GET', '/payments/escrow/config', buyer); ok('escrow config endpoint', r.s === 200 && r.j?.mode === 'simulated')

// --- delivery flow
r = await call('POST', `/orders/${order.id}/submit`, sellerTok, { message: 'Here is the work', delivery_links: ['https://example.com/a'] }); ok('freelancer submits work', r.s === 200 || r.s === 201, short(r))
r = await call('GET', `/orders/${order.id}/submissions`, buyer); ok('buyer sees submissions', r.s === 200, short(r))
r = await call('POST', `/orders/${order.id}/revision`, buyer, { feedback: 'tweak colors' }); ok('buyer requests revision', r.s === 200 || r.s === 201, short(r))
r = await call('POST', `/orders/${order.id}/submit`, sellerTok, { message: 'Revised', delivery_links: ['https://example.com/b'] }); ok('freelancer resubmits', r.s === 200 || r.s === 201, short(r))
r = await call('POST', `/orders/${order.id}/accept`, buyer, {}); ok('buyer accepts delivery', r.s === 200, short(r))
r = await call('POST', `/orders/${order.id}/escrow/release`, buyer); const releasedAlready = r.s === 400
ok('escrow release (simulated) or already released on accept', (r.s === 200 && r.j?.order?.escrow_status === 'approved_released') || releasedAlready, short(r))
r = await call('GET', '/orders', buyer); const mine = r.j?.items?.find((o) => o.id === order.id)
ok('order final state completed + released', mine?.status === 'completed' && mine?.escrow_status === 'approved_released', JSON.stringify({ s: mine?.status, e: mine?.escrow_status }))
r = await call('POST', `/orders/${order.id}/review`, buyer, { rating: 5, comment: 'Great work!' }); ok('buyer review', r.s === 200 || r.s === 201, short(r))
r = await call('GET', '/payments', buyer); ok('payments list', r.s === 200)

// --- dispute flow
r = await call('POST', `/orders/${order2.id}/escrow/deposit`, buyer, { tx_hash: hash() }); ok('order2 deposit', r.s === 200, short(r))
r = await call('POST', `/orders/${order2.id}/dispute`, buyer, { reason: 'The work was never delivered after the deadline passed', evidence: [] }); ok('open dispute', r.s === 200 || r.s === 201, short(r))
const disputes = (await call('GET', '/admin/disputes', adminTok)).j?.items || []
const d = disputes.find((x) => x.order_id === order2.id); ok('admin sees dispute', !!d)
r = await call('PUT', `/admin/disputes/${d?.id}/resolve`, adminTok, { resolution: 'refund_to_client', admin_notes: 'ok' }); ok('admin resolves dispute', r.s === 200, short(r))

// --- milestones
const order3 = (await call('POST', '/orders', buyer, { gig_id: gig.id })).j.order
r = await call('POST', '/milestones', otherTok, { order_id: order3.id, title: 'Stranger', amount: 5 }); ok('stranger cannot create milestone', r.s === 403, r.s)
r = await call('POST', '/milestones', buyer, { order_id: order3.id, title: 'Phase 1', amount: 50 }); const ms = r.j?.milestone; ok('buyer creates milestone', r.s === 201 && ms, short(r))
r = await call('POST', `/milestones/${ms.id}/deposit`, sellerTok, { txHash: hash() }); ok('seller cannot deposit milestone', r.s === 403, r.s)
r = await call('POST', `/milestones/${ms.id}/deposit`, buyer, { txHash: hash() }); ok('buyer deposits milestone', r.s === 200 && r.j?.milestone?.status === 'deposited', short(r))
r = await call('POST', `/milestones/${ms.id}/release`, sellerTok); ok('seller cannot release milestone', r.s === 403, r.s)
r = await call('POST', `/milestones/${ms.id}/release`, buyer); ok('buyer releases milestone', r.s === 200 && r.j?.milestone?.status === 'released', short(r))
r = await call('GET', `/milestones/order/${order3.id}`, buyer); ok('list milestones', r.s === 200 && r.j?.milestones?.length === 1)

// --- offers / favorites / tickets / extras
r = await call('POST', '/offers', buyer, { gig_id: gig.id, price: 120, message: 'custom' }); const offer = r.j?.offer; ok('buyer creates offer', r.s === 201 && offer, short(r))
r = await call('PATCH', `/offers/${offer.id}`, otherTok, { status: 'accepted' }); ok('other seller cannot answer offer', r.s === 403, r.s)
r = await call('PATCH', `/offers/${offer.id}`, sellerTok, { status: 'accepted' }); ok('seller accepts offer', r.s === 200 && r.j?.offer?.status === 'accepted', short(r))
r = await call('POST', '/favorites', buyer, { target_type: 'gig', target_id: gig.id }); ok('favorite add', r.s === 200 && r.j?.favorited === true, short(r))
r = await call('POST', '/favorites', buyer, { target_type: 'gig', target_id: gig.id }); ok('favorite toggle off', r.j?.favorited === false)
r = await call('POST', '/tickets', buyer, { subject: 'Help', description: 'Need help with a payment', category: 'invalid' }); ok('ticket rejects invalid category', r.s === 400)
r = await call('POST', '/tickets', buyer, { subject: 'Payment help', description: 'Need help with a payment', category: 'payment', priority: 'high' }); const tk = r.j?.ticket; ok('create categorized ticket', r.s === 201 && tk?.category === 'payment' && tk?.priority === 'high', short(r))
r = await call('GET', '/tickets?page=1&limit=1', buyer); ok('ticket list pagination', r.s === 200 && r.j?.page === 1 && r.j?.limit === 1 && r.j?.total >= 1)
r = await call('GET', `/tickets/${tk.id}`, sellerTok); ok('other user cannot view ticket', r.s === 404)
r = await call('PATCH', `/tickets/${tk.id}`, buyer, { status: 'closed' }); ok('non-admin cannot patch ticket', r.s === 403, r.s)
r = await call('PATCH', `/tickets/${tk.id}`, adminTok, { status: 'resolved', assigned_admin_id: admin.id, admin_reply: 'We are checking this issue.' }); ok('admin patches and replies', r.s === 200 && r.j?.ticket?.status === 'resolved' && r.j?.ticket?.replies?.length === 1 && r.j?.ticket?.assigned_admin_id === admin.id, short(r))
r = await call('GET', '/tickets/all?status=resolved&page=1', adminTok); ok('admin filters ticket inbox', r.s === 200 && r.j?.tickets?.some((t) => t.id === tk.id))
r = await call('POST', '/gig_extras', otherTok, { gig_id: gig.id, title: 'Rush', price: 10 }); ok('non-owner cannot add extra', r.s === 403, r.s)
r = await call('POST', '/gig_extras', sellerTok, { gig_id: gig.id, title: 'Rush', price: 10 }); ok('owner adds gig extra', r.s === 201, short(r))
r = await call('GET', `/gig_extras/gig/${gig.id}`); ok('list gig extras', r.s === 200 && r.j?.extras?.length === 1)

// --- projects
r = await call('POST', '/projects', buyer, { title: 'Build landing page', category: 'Programming & Tech', description: 'Need a landing page built quickly', budget_min: 100, budget_max: 300, deadline: '2027-01-30' }); const proj = r.j?.project; ok('client posts project', r.s === 201 && proj, short(r))
r = await call('POST', `/projects/${proj?.id}/apply`, sellerTok, { cover_letter: 'I can do this well and quickly.', proposed_budget: 200, delivery_days: 5 }); ok('freelancer applies', r.s === 201 || r.s === 200, short(r))
const pd = (await call('GET', `/projects/${proj?.id}`, buyer)).j; const aid = (pd?.applications?.[0] || r.j?.application)?.id
r = await call('PUT', `/applications/${aid}/status`, buyer, { status: 'accepted' }); ok('client accepts application', r.s === 200, short(r))

// --- messaging
const peer = gig.seller_id
r = await call('POST', '/conversations', buyer, { peer_id: peer }); const cid = (r.j?.conversation || r.j)?.id; ok('start conversation', (r.s === 200 || r.s === 201) && cid, short(r))
r = await call('POST', `/conversations/${cid}/messages`, buyer, { content: 'Hello!' }); ok('send message', r.s === 200 || r.s === 201, short(r))
r = await call('GET', `/conversations/${cid}/messages`, sellerTok); ok('seller reads message', r.s === 200 && JSON.stringify(r.j).includes('Hello!'), short(r))
r = await call('GET', `/conversations/${cid}/messages`, otherTok); ok('stranger cannot read messages', r.s === 403 || r.s === 404, r.s)

// --- other
r = await call('GET', '/dashboard', buyer); ok('dashboard', r.s === 200)
r = await call('GET', '/notifications', sellerTok); ok('notifications', r.s === 200)
r = await call('PUT', '/profile/wallet', buyer, { wallet_address: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F' }); ok('save wallet', r.s === 200, short(r))
r = await call('GET', '/admin/stats', adminTok); ok('admin stats', r.s === 200)
r = await call('GET', '/admin/stats', buyer); ok('buyer blocked from admin', r.s === 403)
r = await call('GET', '/recommendations/buyer', buyer); ok('buyer recommendations', r.s === 200, r.s)
r = await call('GET', '/recommendations/seller', sellerTok); ok('seller recommendations', r.s === 200, r.s)

// --- sockets
const { io } = require('socket.io-client')
const connect = (token) => new Promise((res) => { const s = io(`http://localhost:${PORT}`, { auth: { token }, reconnection: false }); s.on('connect', () => res(s)); s.on('connect_error', (e) => res({ err: e.message })) })
const anon = await connect(null); ok('socket without token rejected', !!anon.err, 'connected anonymously')
const sb = await connect(buyer), ss = await connect(sellerTok), so = await connect(otherTok)
ok('socket with token connects', !sb.err && !ss.err && !so.err)
const ack = (sock, room) => new Promise((res) => sock.emit('joinRoom', room, res))
ok('cannot join someone elses user room', (await ack(so, `user:${peer}`)).ok === false)
ok('stranger cannot join conversation', (await ack(so, `conversation:${cid}`)).ok === false)
ok('participants join conversation', (await ack(sb, `conversation:${cid}`)).ok === true && (await ack(ss, `conversation:${cid}`)).ok === true)
let got = null, leak = false
ss.on('message', (m) => { got = m }); so.on('message', () => { leak = true })
sb.emit('message', { room: `conversation:${cid}`, message: 'live hi' }); so.emit('message', { room: `conversation:${cid}`, message: 'intruder' })
await new Promise((res) => setTimeout(res, 800))
ok('participant receives live message', got?.message === 'live hi', JSON.stringify(got))
ok('stranger message not delivered', !leak)
;[sb, ss, so].forEach((x) => x.close?.())
console.log(`\n${pass} passed, ${fail} failed`)
process.exitCode = fail > 0 ? 1 : 0
