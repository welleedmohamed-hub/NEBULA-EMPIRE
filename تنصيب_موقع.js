/* ═══════════════════════════════════════════════════════════
   🌐 نور السماء — موقع التنصيب (نفس فكرة بوت تليجرام لكن على صفحة ويب)
   📁 plugins/تنصيب-موقع.js

   الأوامر:
     .تنشيط موقع          ← يشغّل موقع التنصيب (للمطور) ويفضل شغال بعد إعادة التشغيل
     .تنشيط موقع ايقاف     ← يوقف الموقع (للمطور)
     .لينك موقع            ← يجيب رابط الموقع (للجميع)

   الفكرة: الزائر يكتب رقمه ← السيرفر يستدعي yukiJadiBot (نفس مسار تنصيب تليجرام)
   ← يطلع كود ربط من 8 حروف يظهر في الصفحة ← الصفحة تتابع لحد ما الرقم يتصل.

   إعدادات اختيارية (متغيرات بيئة أو settings.js):
     WEB_INSTALL_PORT / PORT / SERVER_PORT   المنفذ (الافتراضي 3000)
     SITE_URL أو global.siteUrl              الرابط العام لو عندك دومين أو بروكسي
     WEB_TRUST_PROXY=1                       الاعتماد على X-Forwarded-For دائماً
     WEB_TUNNEL=0                             تعطيل النفق التلقائي يدوياً (نادراً ما تحتاجه)
   ═══════════════════════════════════════════════════════════ */

import http from 'http'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { spawn } from 'child_process'

/* ───────────── إعدادات ───────────── */
const LIMITS = {
  ipWindowMs: 10 * 60 * 1000, ipMax: 3,        // 3 طلبات كود لكل IP كل 10 دقائق
  phoneCooldownMs: 2 * 60 * 1000,              // نفس الرقم مرة كل دقيقتين
  maxActiveJobs: 6,                            // أقصى عمليات ربط متزامنة من الموقع
  jobTtlMs: 15 * 60 * 1000,                    // عمر العملية في الذاكرة
  creatingTimeoutMs: 100 * 1000,               // لو الكود ما طلعش خلال المهلة دي = فشل
  codeLifeSec: 60,                             // عمر الكود المعروض
  bodyMax: 2048,
}

/* ───────────── حالة مشتركة تعيش مع إعادة تحميل الإضافة ───────────── */
const prev = globalThis.__noorWeb
try { prev?.server?.closeAllConnections?.(); prev?.server?.close?.() } catch {}
try { clearInterval(prev?.sweeper) } catch {}
try { prev?.tunnel?.proc?.kill() } catch {}
const S = (globalThis.__noorWeb = { pointer: null, tunnel: null, tunnelBusy: null, sweeper: null, server: null, port: null, jobs: new Map(), ipHits: new Map(), phoneLast: new Map(), ipCache: null, startedAt: 0 })

/* ───────────── أدوات ───────────── */
const SIGN = '✦ *نور السماء* ✦'
const box = (title, lines = []) => `╭━━━❮ ${title} ❯━━━╮\n${lines.filter(Boolean).map(l => `┃ ${l}`).join('\n')}\n╰━━━━━━━━━━━━━━━━━━╯\n${SIGN}`

const jadiRoot = () => path.resolve(String(global.jadi || 'JadiBots'))
const readCreds = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'creds.json'), 'utf-8')) } catch { return null } }
const isComplete = (dir) => { const c = readCreds(dir); return !!(c && (c.registered || c.me?.id)) }
const wipeDir = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} }
const isOnline = (phone) => (global.conns || []).some(s => s?.user && (s.subId === phone || String(s.user.jid || s.user.id || '').split('@')[0].split(':')[0] === phone))
const onlineCount = () => (global.conns || []).filter(s => s?.user).length

function normalizePhone(raw) {
  let s = String(raw || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶٧٨٩'.indexOf(d))
  let n = s.replace(/[^0-9]/g, '')
  if (n.startsWith('00')) n = n.slice(2)
  else if (/^01[0125]\d{8}$/.test(n)) n = '20' + n.slice(1)
  else if (/^05\d{8}$/.test(n)) n = '966' + n.slice(1)
  return n
}
async function validPhone(n) {
  if (!/^\d{10,15}$/.test(n)) return false
  try {
    const { default: pkg } = await import('google-libphonenumber')
    const u = pkg.PhoneNumberUtil.getInstance()
    return u.isValidNumber(u.parseAndKeepRawInput('+' + n))
  } catch { return true }
}

async function botCfg() { try { return await import('../lib/botconfig.js') } catch { return null } }

/* ───────────── مقدّم الكود: يلتقط رسالة الكود اللي بيبعتها yukiJadiBot ───────────── */
const CODE_RE = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/

function onText(job, raw) {
  const t = String(raw || '')
  if (!t || job.state === 'connected') return
  const code = t.match(CODE_RE)
  if (code) {
    if (job.state === 'creating') { job.code = code[1]; job.codeAt = Date.now(); job.state = 'code' }
    return
  }
  if (/متصل بالفعل/.test(t)) return fail(job, 'الرقم ده متصل بالفعل كبوت فرعي.')
  if (/تنصيب جارٍ/.test(t)) return fail(job, 'فيه عملية تنصيب شغالة لنفس الرقم، استنى شوية وجرّب تاني.')
  if (/انتهت مهلة/.test(t)) return fail(job, 'انتهت مهلة الربط. اطلب كود جديد وجرّب تاني.')
  if (/جلسة معلقة|اكتشفنا جلسة/.test(t)) return fail(job, 'الجلسة اتفصلت أو اتبدلت بجلسة تانية. احذف الأجهزة القديمة من واتساب واطلب كود جديد.')
  if (/تعذر|خطأ|⚠︎/.test(t) && job.state !== 'code') return fail(job, 'تعذّر إنشاء الكود حالياً، جرّب تاني بعد شوية.')
  if (/سجلت \*?بوت فرعي|أنت متصل بالفعل/.test(t)) job.state = 'connected'
}
function fail(job, msg) { if (job.state === 'connected') return; job.state = 'error'; job.message = msg }

function makeFakes(job) {
  const m = {
    chat: `web:${job.id}`,
    sender: `${job.phone}@s.whatsapp.net`,
    key: { id: 'WEB_' + job.id, fromMe: false },
    message: { conversation: '.تنصيب' },
    mentionedJid: [],
    reply: async (t) => { onText(job, t); return { key: { id: 'r' + Date.now() } } },
  }
  const conn = {
    user: { jid: global.conn?.user?.jid || '0@s.whatsapp.net' },
    waUploadToServer: async () => { throw new Error('web-mode') },
    reply: async (_jid, t) => { onText(job, t); return { key: { id: 'r' + Date.now() } } },
    sendMessage: async (_jid, c) => { onText(job, c?.caption || c?.text || ''); return { key: { id: 'm' + Date.now() } } },
    relayMessage: async (_jid, mc) => { onText(job, mc?.viewOnceMessage?.message?.interactiveMessage?.body?.text || '') },
  }
  return { m, conn }
}

/* ───────────── تنفيذ طلب ربط ───────────── */
async function startPair(phone, ip) {
  const bc = await botCfg()
  if (bc && bc.cfg().subBotsOpen === false) return { error: 'التنصيب مقفول حالياً من المطور.', code: 403 }
  const max = bc ? bc.getMaxSubBots() : 100
  const active = [...S.jobs.values()].filter(j => j.state === 'creating' || j.state === 'code')
  if (max && onlineCount() + active.length >= max) return { error: 'اكتملت الأماكن المتاحة للبوتات الفرعية.', code: 409 }
  if (active.length >= LIMITS.maxActiveJobs) return { error: 'الضغط عالي دلوقتي، جرّب بعد دقيقة.', code: 429 }
  if (active.some(j => j.phone === phone)) return { error: 'الرقم ده قيد المعالجة حالياً، استنى الكود.', code: 409 }

  const last = S.phoneLast.get(phone) || 0
  if (Date.now() - last < LIMITS.phoneCooldownMs) {
    const wait = Math.ceil((LIMITS.phoneCooldownMs - (Date.now() - last)) / 1000)
    return { error: `استنى ${wait} ثانية قبل طلب كود جديد لنفس الرقم.`, code: 429 }
  }

  if (isOnline(phone)) return { error: 'الرقم ده متصل بالفعل كبوت فرعي.', code: 409 }
  const dir = path.join(jadiRoot(), phone)
  if (isComplete(dir)) return { error: 'الرقم ده منصّب قبل كده وبيتم استرجاعه تلقائياً. لو حذفت الجهاز من واتساب استنى دقيقة وجرّب تاني.', code: 409 }

  try { if (fs.existsSync(dir) && Date.now() - fs.statSync(dir).mtimeMs < 130 * 1000) return { error: 'فيه عملية تنصيب شغالة لنفس الرقم، استنى دقيقتين وجرّب تاني.', code: 409 } } catch {}

  S.phoneLast.set(phone, Date.now())
  const job = { id: crypto.randomBytes(12).toString('hex'), phone, ip, state: 'creating', code: null, codeAt: 0, message: '', t: Date.now() }
  S.jobs.set(job.id, job)
  wipeDir(dir)

  const { m, conn } = makeFakes(job)
  ;(async () => {
    try {
      const { yukiJadiBot } = await import('./sockets-serbot.js')
      await yukiJadiBot({ pathYukiJadiBot: dir, m, conn, args: ['code'], usedPrefix: '.', command: 'code', fromCommand: true, targetPhoneNumber: phone })
    } catch (e) { fail(job, 'حصل خطأ في نظام التنصيب، جرّب تاني.'); console.error('[WEB-INSTALL]', e?.message || e) }
  })()
  console.log((`[WEB-INSTALL] طلب ربط +${phone} من ${ip}`))
  return { id: job.id }
}

function jobView(job) {
  if (!job) return { state: 'gone' }
  if (job.state === 'creating' && Date.now() - job.t > LIMITS.creatingTimeoutMs) fail(job, 'تأخر إنشاء الكود. جرّب تاني.')
  if ((job.state === 'code' || job.state === 'creating') && isOnline(job.phone) && job.code) job.state = 'connected'
  if (job.state === 'code') {
    const left = LIMITS.codeLifeSec - Math.floor((Date.now() - job.codeAt) / 1000)
    return { state: 'code', code: job.code, expiresIn: Math.max(0, left) }
  }
  if (job.state === 'error') return { state: 'error', message: job.message }
  return { state: job.state }
}

S.sweeper = setInterval(() => {
  const now = Date.now()
  for (const [id, j] of S.jobs) if (now - j.t > LIMITS.jobTtlMs) S.jobs.delete(id)
  for (const [ip, arr] of S.ipHits) { const keep = arr.filter(t => now - t < LIMITS.ipWindowMs); keep.length ? S.ipHits.set(ip, keep) : S.ipHits.delete(ip) }
  for (const [p, t] of S.phoneLast) if (now - t > LIMITS.phoneCooldownMs * 5) S.phoneLast.delete(p)
}, 60 * 1000)
S.sweeper.unref?.()

/* ───────────── السيرفر ───────────── */
const isPrivateAddr = (a = '') => /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fc|fd|::ffff:(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i.test(a)
function clientIp(req) {
  const ra = req.socket.remoteAddress || ''
  const xff = String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim()
  if (xff && (process.env.WEB_TRUST_PROXY === '1' || isPrivateAddr(ra))) return xff
  return ra.replace(/^::ffff:/, '')
}

function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', ...extra,
  })
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = []
    req.on('data', c => { size += c.length; if (size > LIMITS.bodyMax) { reject(new Error('big')); req.destroy() } else chunks.push(c) })
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')) } catch { reject(new Error('json')) } })
    req.on('error', reject)
  })
}

const PAGE = buildPage()
const CSP = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(PAGE.script).digest('base64')}'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`

async function route(req, res) {
  const url = new URL(req.url, 'http://x')
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) return send(res, 200, PAGE.html, 'text/html; charset=utf-8', { 'Content-Security-Policy': CSP })
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true })

  if (req.method === 'GET' && url.pathname === '/api/info') {
    const bc = await botCfg()
    const max = bc ? bc.getMaxSubBots() : 0
    const online = onlineCount()
    return send(res, 200, { name: global.botname || 'نور السماء', online, open: bc ? bc.cfg().subBotsOpen !== false : true, full: !!max && online >= max, channel: global.channel || '' })
  }

  if (req.method === 'POST' && url.pathname === '/api/pair') {
    const ip = clientIp(req)
    let body; try { body = await readBody(req) } catch { return send(res, 400, { ok: false, error: 'طلب غير صالح.' }) }
    if (body.website) return send(res, 200, { ok: true, id: crypto.randomBytes(12).toString('hex') })
    const phone = normalizePhone(body.phone)
    if (!(await validPhone(phone))) return send(res, 400, { ok: false, error: 'الرقم غير صحيح. اكتبه بكود الدولة، مثال: 201207244941' })

    const hits = (S.ipHits.get(ip) || []).filter(t => Date.now() - t < LIMITS.ipWindowMs)
    if (hits.length >= LIMITS.ipMax) {
      const mins = Math.ceil((LIMITS.ipWindowMs - (Date.now() - hits[0])) / 60000)
      return send(res, 429, { ok: false, error: `محاولات كتير. جرّب بعد ${mins} دقيقة.` })
    }
    const r = await startPair(phone, ip)
    if (r.error) return send(res, r.code || 400, { ok: false, error: r.error })
    hits.push(Date.now()); S.ipHits.set(ip, hits)
    return send(res, 200, { ok: true, id: r.id })
  }

  if (req.method === 'GET' && url.pathname === '/api/status') {
    const id = String(url.searchParams.get('id') || '')
    return send(res, 200, jobView(/^[a-f0-9]{24}$/.test(id) ? S.jobs.get(id) : null))
  }
  return send(res, 404, { error: 'not found' })
}

const defaultPort = () => Number(process.env.WEB_INSTALL_PORT || process.env.PORT || process.env.SERVER_PORT || 3000)

function startServer(port = defaultPort()) {
  if (S.server?.listening) return Promise.resolve({ port: S.port, already: true })
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => { route(req, res).catch(e => { console.error('[WEB-INSTALL]', e?.message || e); try { send(res, 500, { error: 'server' }) } catch {} }) })
    server.headersTimeout = 15000; server.requestTimeout = 15000
    server.once('error', reject)
    server.listen(port, '0.0.0.0', () => {
      server.removeListener('error', reject)
      server.on('error', e => console.error('[WEB-INSTALL] server error:', e?.message || e))
      S.server = server; S.port = port; S.startedAt = Date.now()
      console.log((`[WEB-INSTALL] موقع التنصيب شغال على المنفذ ${port}`))
      resolve({ port })
    })
  })
}
function stopServer() {
  stopTunnel()
  if (!S.server) return false
  try { S.server.closeAllConnections?.(); S.server.close() } catch {}
  S.server = null; S.port = null
  return true
}

const UNSAFE_PORTS = new Set([1,7,9,11,13,15,17,19,20,21,22,23,25,37,42,43,53,69,77,79,87,95,101,102,103,104,109,110,111,113,115,117,119,123,135,137,139,143,161,179,389,427,465,512,513,514,515,526,530,531,532,540,548,554,556,563,587,601,636,989,990,993,995,1719,1720,1723,2049,3659,4045,4190,5060,5061,6000,6566,6665,6666,6667,6668,6669,6679,6697,10080])
const hasOwnUrl = () => !!(process.env.SITE_URL || global.siteUrl || process.env.RENDER_EXTERNAL_URL || process.env.RAILWAY_PUBLIC_DOMAIN || process.env.REPLIT_DEV_DOMAIN)
const tunnelToken = () => String(process.env.WEB_TUNNEL_TOKEN || process.env.CLOUDFLARE_TUNNEL_TOKEN || '').trim()
// ✏️ عدّلنا هنا بس: كان بيعمل نفق لو البورت ممنوع من كروم بس. دلوقتي بيعمل نفق (ويدي لينك https حقيقي)
// في كل الحالات تلقائياً، إلا لو عندك دومين ثابت بتاعك (hasOwnUrl) أو قفلته إنت بإيدك بـ WEB_TUNNEL=0.
const needTunnel = (port) => !!tunnelToken() || process.env.WEB_TUNNEL === '1' || (process.env.WEB_TUNNEL !== '0' && !hasOwnUrl())
const tunnelBin = () => process.env.WEB_CLOUDFLARED_BIN || path.resolve('tmp', 'cloudflared')

async function downloadCloudflared(bin) {
  if (fs.existsSync(bin)) return
  if (process.platform !== 'linux') throw new Error('النفق التلقائي يدعم لينكس فقط')
  const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'arm' ? 'arm' : 'amd64'
  const res = await fetch(`https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${arch}`, { redirect: 'follow', signal: AbortSignal.timeout(180000) })
  if (!res.ok) throw new Error(`تعذر تنزيل cloudflared (HTTP ${res.status})`)
  fs.mkdirSync(path.dirname(bin), { recursive: true })
  fs.writeFileSync(bin + '.part', Buffer.from(await res.arrayBuffer()))
  fs.chmodSync(bin + '.part', 0o755)
  fs.renameSync(bin + '.part', bin)
}

const ghEnabled = () => !!(process.env.WEB_GH_TOKEN && /^[\w.-]+\/[\w.-]+$/.test(process.env.WEB_GH_REPO || ''))
const pointerHtml = (url) => {
  const u = String(url).replace(/[<>"'&]/g, '')
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>تنصيب بوت فرعي</title><meta http-equiv="refresh" content="0;url=${u}"><style>body{font-family:system-ui,sans-serif;background:#070b1f;color:#eef1ff;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center}a{color:#e8c46c}</style></head><body><p>جاري تحويلك لموقع التنصيب…<br><a href="${u}">اضغط هنا لو ما اتحوّلتش</a></p><script>location.replace(${JSON.stringify(u)})</script></body></html>`
}
async function publishPointer(url) {
  if (!ghEnabled()) return null
  const repo = process.env.WEB_GH_REPO, api = (process.env.WEB_GH_API || 'https://api.github.com').replace(/\/+$/, '')
  const headers = { Authorization: `Bearer ${process.env.WEB_GH_TOKEN}`, 'User-Agent': 'noor-alsama-bot', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' }
  const branch = process.env.WEB_GH_BRANCH ? `?ref=${encodeURIComponent(process.env.WEB_GH_BRANCH)}` : ''
  const endpoint = `${api}/repos/${repo}/contents/index.html`
  let sha
  const cur = await fetch(endpoint + branch, { headers, signal: AbortSignal.timeout(20000) })
  if (cur.ok) sha = (await cur.json()).sha
  else if (cur.status !== 404) throw new Error(`GitHub رفض الطلب (${cur.status}) — راجع التوكن واسم المستودع`)
  const body = { message: 'update install link', content: Buffer.from(pointerHtml(url)).toString('base64'), ...(sha ? { sha } : {}), ...(process.env.WEB_GH_BRANCH ? { branch: process.env.WEB_GH_BRANCH } : {}) }
  const put = await fetch(endpoint, { method: 'PUT', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) })
  if (!put.ok) throw new Error(`تعذّر تحديث الصفحة على GitHub (${put.status})`)
  const [owner, name] = repo.split('/')
  return process.env.WEB_GH_URL || (name.toLowerCase() === `${owner.toLowerCase()}.github.io` ? `https://${name}/` : `https://${owner}.github.io/${name}/`)
}
function updatePointer(url) {
  if (!ghEnabled()) return Promise.resolve(null)
  S.pointer = { url: null, pending: true, err: '' }
  return publishPointer(url)
    .then(stable => { S.pointer = { url: stable, pending: false, err: '' }; console.log(`[WEB-INSTALL] الرابط الثابت: ${stable}`); return stable })
    .catch(e => { S.pointer = { url: null, pending: false, err: e?.message || String(e) }; console.error('[WEB-INSTALL] pointer:', S.pointer.err); return null })
}

async function notifyOwners(url, direct) {
  try {
    const bc = await botCfg(); if (!bc || bc.cfg().webLastUrl === url) return
    const owners = [...new Set((global.owner || []).map(o => String(Array.isArray(o) ? o[0] : o).replace(/\D/g, '')).filter(Boolean))]
    for (let i = 0; i < 30 && !global.conn?.user; i++) await new Promise(r => setTimeout(r, 5000))
    if (!global.conn?.user || !owners.length) return
    const text = box('🌐 رابط موقع التنصيب', ['البوت اشتغل والرابط الحالي:', url, direct && direct !== url ? `🔁 مباشر: ${direct}` : null, '', 'ℹ️ الرابط بيتغيّر بعد كل إعادة تشغيل (وصلك هنا تلقائياً).'])
    for (const n of owners) await global.conn.sendMessage(`${n}@s.whatsapp.net`, { text }).catch(() => {})
    bc.cfg().webLastUrl = url
  } catch (e) { console.error('[WEB-INSTALL] notify:', e?.message || e) }
}

function stopTunnel() { try { S.tunnel?.proc?.kill() } catch {}; S.tunnel = null }

async function ensureTunnel(port, opts = {}) {
  if (S.tunnel?.url) return S.tunnel.url
  if (S.tunnelBusy) return S.tunnelBusy
  S.tunnelBusy = (async () => {
    const bin = tunnelBin()
    await downloadCloudflared(bin)
    const token = tunnelToken()
    return await new Promise((resolve, reject) => {
      const fixed = token ? (process.env.SITE_URL || global.siteUrl || '').replace(/\/+$/, '') : ''
      if (token && !fixed) return reject(new Error('مع WEB_TUNNEL_TOKEN لازم تضبط SITE_URL = رابط دومينك (https://...)'))
      const args = token ? ['tunnel', '--no-autoupdate', 'run', '--token', token] : ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate']
      const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
      let done = false
      const timer = setTimeout(() => { if (!done) { done = true; try { proc.kill() } catch {}; reject(new Error('انتهت مهلة إنشاء الرابط')) } }, 45000)
      const onData = (d) => {
        if (token) {
          if (!done && /Registered tunnel connection|Connection .* registered/i.test(String(d))) { done = true; clearTimeout(timer); S.tunnel = { proc, url: fixed, fixed: true }; console.log(`[WEB-INSTALL] النفق الثابت شغال: ${fixed}`); resolve(fixed) }
          return
        }
        const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i)
        if (m && !done) { done = true; clearTimeout(timer); S.tunnel = { proc, url: m[0] }; console.log(`[WEB-INSTALL] رابط النفق: ${m[0]}`); const _u = m[0]; if (opts.notify) updatePointer(_u).then(st => notifyOwners(st || _u, _u)); else updatePointer(_u); resolve(_u) }
      }
      proc.stdout.on('data', onData); proc.stderr.on('data', onData)
      proc.once('error', (e) => { if (!done) { done = true; clearTimeout(timer); reject(e) } })
      proc.once('exit', () => { if (S.tunnel?.proc === proc) S.tunnel = null; if (!done) { done = true; clearTimeout(timer); reject(new Error('cloudflared توقف فجأة')) } })
    })
  })().finally(() => { S.tunnelBusy = null })
  return S.tunnelBusy
}
process.once('exit', () => { try { globalThis.__noorWeb?.tunnel?.proc?.kill() } catch {} })

async function publicBase() {
  if (S.tunnel?.url) return { url: S.pointer?.url || S.tunnel.url, direct: S.tunnel.url, stable: !!S.pointer?.url, guessed: false, tunnel: true }
  const env = process.env.SITE_URL || global.siteUrl || process.env.RENDER_EXTERNAL_URL ||
    (process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`) ||
    (process.env.REPLIT_DEV_DOMAIN && `https://${process.env.REPLIT_DEV_DOMAIN}`)
  if (env) return { url: String(env).replace(/\/+$/, ''), guessed: false }
  if (!S.ipCache || Date.now() - S.ipCache.t > 10 * 60 * 1000) {
    let ip = null
    try { ip = (await (await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(4000) })).text()).trim() } catch {}
    S.ipCache = { ip, t: Date.now() }
  }
  const host = S.ipCache.ip || 'IP-السيرفر'
  return { url: `http://${host}:${S.port || defaultPort()}`, guessed: true }
}

async function autoStart(tries = 0) {
  const bc = await botCfg()
  if (!global.db?.data || !bc) { if (tries < 6) setTimeout(() => autoStart(tries + 1), 5000); return }
  if (bc.cfg().webInstall !== true) return
  startServer().then(r => needTunnel(r.port) ? ensureTunnel(r.port, { notify: true }).catch(e => console.error('[WEB-INSTALL] تعذر إنشاء رابط النفق:', e?.message)) : null)
    .catch(e => console.error('[WEB-INSTALL] تعذر التشغيل التلقائي:', e?.code === 'EADDRINUSE' ? `المنفذ مشغول (${defaultPort()})` : e?.message))
}
setTimeout(() => autoStart(), 6000).unref?.()

const SITE_WORDS = /^(موقع|الموقع|site|web)$/i
const OFF_WORDS = /^(ايقاف|إيقاف|وقف|اطفاء|إطفاء|off|stop)$/i

let handler = async (m, ctx) => {
  try { return await run(m, ctx) }
  catch (e) {
    console.error('[WEB-INSTALL] خطأ في الأمر:', e)
    try { await say(m, ctx.conn, `⚠️ خطأ في أمر الموقع: ${e?.message || e}`) } catch {}
  }
}

async function say(m, conn, text) {
  try { return await conn.sendMessage(m.chat, { text }, { quoted: m }) }
  catch { if (typeof m.reply === 'function') return m.reply(text); throw new Error('تعذر الإرسال') }
}
const denyOwner = (m, conn) => typeof global.dfail === 'function' ? global.dfail('rowner', m, conn) : say(m, conn, '💀 الأمر حصري لمطوري البوت')

async function run(m, { conn, command, args, isROwner }) {
  const [first, second] = args || []
  const reply = (text) => say(m, conn, text)
  const usage = () => reply(box('🌐 موقع التنصيب', [
    S.server?.listening ? '🟢 الحالة: شغال' : '🔴 الحالة: متوقف',
    '*.تنشيط موقع* ← تشغيل الموقع (للمطور)', '*.تنشيط موقع ايقاف* ← إيقافه (للمطور)', '*.لينك موقع* ← رابط الموقع',
    'بدائل: *.webinstall on|off|link*',
  ]))

  let action = null
  if (command === 'webinstall' || command === 'موقع_التنصيب') {
    const w = String(first || '').toLowerCase()
    action = /^(on|start|تنشيط|تفعيل|شغل)$/.test(w) ? 'on' : /^(off|stop|ايقاف|إيقاف|وقف)$/.test(w) ? 'off' : /^(link|لينك|رابط|url)$/.test(w) ? 'link' : null
    if (!action) return usage()
  } else if (!first || !SITE_WORDS.test(first)) {
    if (command === 'تنشيط') return usage()
    return
  } else action = command === 'لينك' ? 'link' : (second && OFF_WORDS.test(second) ? 'off' : 'on')
  const bc = await botCfg()

  if (action === 'link') {
    if (!S.server?.listening) return reply(box('🌐 موقع التنصيب', ['الموقع غير مفعّل حالياً.', isROwner ? 'فعّله بـ *.تنشيط موقع*' : 'اطلب من المطور تفعيله.']))
    const { url, direct, stable } = await publicBase()
    return reply(box('🌐 موقع التنصيب', ['🔗 الرابط:', url, stable ? `🔁 مباشر: ${direct}` : null, '', '📱 افتحه، اكتب رقمك، وهيطلعلك كود الربط.']))
  }

  if (!isROwner) return denyOwner(m, conn)
  if (action === 'off') {
    if (bc) bc.cfg().webInstall = false
    const was = stopServer()
    return reply(box('🌐 موقع التنصيب', [was ? '⛔ تم إيقاف الموقع.' : 'الموقع كان متوقف أصلاً.', 'لن يعمل تلقائياً بعد إعادة التشغيل.']))
  }
  try {
    const r = await startServer()
    if (bc) bc.cfg().webInstall = true
    let tunnelErr = ''
    if (needTunnel(r.port)) {
      if (!S.tunnel?.url) await reply('⏳ جاري إنشاء رابط https عادي (أول مرة بتاخد دقيقة)...')
      try { await ensureTunnel(r.port) } catch (e) { tunnelErr = e?.message || String(e) }
    }
    if (S.pointer?.pending) await new Promise(r => setTimeout(r, 4000))
    const { url, guessed, tunnel, stable, direct } = await publicBase()
    const unsafe = UNSAFE_PORTS.has(r.port)
    return reply(box('🌐 تم تنشيط موقع التنصيب', [
      r.already ? '✅ الموقع شغال بالفعل.' : '✅ الموقع اشتغل.',
      `🔗 ${url}`, `🔌 المنفذ: ${r.port}`, '♻️ بيشتغل تلقائياً بعد أي إعادة تشغيل.',
      stable ? '📌 ده رابط ثابت (تحويل تلقائي) — ثبّته في القناة. بعد كل ريستارت قد ياخد حوالي دقيقة ليتحدّث.' : null,
      stable ? `🔁 الرابط المباشر الحالي: ${direct}` : null,
      S.pointer?.err ? `⚠️ تعذّر تحديث الرابط الثابت: ${S.pointer.err}` : null,
      tunnel && !stable && !S.tunnel?.fixed ? 'ℹ️ رابط النفق بيتغيّر مع كل إعادة تشغيل، استخدم *.لينك موقع* دايماً.' : null,
      S.tunnel?.fixed ? '📌 رابط ثابت — مش هيتغيّر مع الريستارت.' : null,
      tunnelErr ? '' : null, tunnelErr ? `⚠️ تعذّر إنشاء رابط النفق: ${tunnelErr}` : null,
      !tunnel && unsafe ? '⚠️ المنفذ ده بيمنعه كروم (ERR_UNSAFE_PORT). غيّر WEB_INSTALL_PORT لمنفذ تاني أو استخدم النفق.' : null,
      !tunnel && guessed && !unsafe ? '⚠️ الرابط مبني على IP السيرفر. لو الاستضافة بتغيّر المنفذ أو عندك دومين، ضع SITE_URL.' : null,
      '', '⛔ للإيقاف: *.تنشيط موقع ايقاف*',
    ]))
  } catch (e) {
    return reply(box('⚠️ تعذّر التنشيط', [e?.code === 'EADDRINUSE' ? `المنفذ ${defaultPort()} مشغول. غيّر WEB_INSTALL_PORT أو أوقف البرنامج اللي عليه.` : `السبب: ${e?.message || e}`]))
  }
}

handler.help = ['تنشيط موقع', 'لينك موقع', 'webinstall']
handler.tags = ['serbot']
handler.command = ['تنشيط', 'لينك', 'webinstall', 'موقع_التنصيب']

export default handler

console.log('[WEB-INSTALL] ✅ إضافة موقع التنصيب اتحمّلت — الأوامر: .تنشيط موقع | .لينك موقع | .webinstall')

/* ═══════════════════════════ صفحة الموقع — تصميم هندسي (لوحة فرعون الحاكم) ═══════════════════════════ */
function buildPage() {
  const name = String(global.botname || 'نور السماء').replace(/[<>&"]/g, '')
  const css = `
:root{
  --bg:#050810;--bg2:#0a1020;
  --panel:rgba(10,16,32,.92);--panel2:rgba(14,22,42,.9);
  --gold:#e8c46c;--gold2:#fff2c6;--goldd:#a8873a;
  --teal:#38d9b9;
  --txt:#f1f4ff;--mut:#97a6c9;
  --line:rgba(232,196,108,.30);--line2:rgba(151,166,201,.16);
  --ok:#34d399;--err:#fb7185;
}
*{box-sizing:border-box;margin:0}
html{-webkit-text-size-adjust:100%}
body{
  min-height:100vh;color:var(--txt);line-height:1.65;
  font-family:'Tajawal',system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif;
  background:
    linear-gradient(rgba(232,196,108,.045) 1px,transparent 1px) 0 0/120px 120px,
    linear-gradient(90deg,rgba(232,196,108,.045) 1px,transparent 1px) 0 0/120px 120px,
    linear-gradient(rgba(151,166,201,.05) 1px,transparent 1px) 0 0/24px 24px,
    linear-gradient(90deg,rgba(151,166,201,.05) 1px,transparent 1px) 0 0/24px 24px,
    radial-gradient(700px 380px at 90% -5%,rgba(56,217,185,.12),transparent 65%),
    radial-gradient(700px 380px at 5% 0%,rgba(232,196,108,.10),transparent 65%),
    linear-gradient(180deg,var(--bg2),var(--bg));
  background-attachment:fixed;
  padding:22px 14px 40px;overflow-x:hidden;display:flex;justify-content:center;
}
main{width:100%;max-width:560px;position:relative}

/* ── ترويسة ── */
.hero{position:relative;text-align:center;padding:26px 18px 22px;border:1px solid var(--line);background:var(--panel);margin-bottom:14px}
.hero::before,.hero::after,.sec::before,.sec::after{content:"";position:absolute;width:16px;height:16px;border:2px solid var(--gold);pointer-events:none}
.hero::before,.sec::before{top:-2px;right:-2px;border-left:0;border-bottom:0}
.hero::after,.sec::after{bottom:-2px;left:-2px;border-right:0;border-top:0}
.logo{width:84px;height:84px;margin:0 auto 12px;display:block;filter:drop-shadow(0 6px 20px rgba(232,196,108,.28))}
.tag{display:inline-block;font:700 .72rem ui-monospace,Menlo,Consolas,monospace;letter-spacing:2px;color:var(--teal);border:1px solid rgba(56,217,185,.4);padding:3px 10px;margin-bottom:12px;direction:ltr}
.welcome{color:var(--mut);font-size:.98rem;font-weight:500}
h1{font-size:1.55rem;font-weight:800;line-height:1.5;margin:4px 0 6px;background:linear-gradient(120deg,var(--gold2),var(--gold) 55%,var(--teal));-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{color:var(--txt);font-size:1.02rem;font-weight:700}
.sub b{color:var(--gold)}
.stats{display:grid;grid-template-columns:1fr 1fr;gap:0;margin-top:18px;border:1px solid var(--line2)}
.stat{padding:10px 8px;background:rgba(5,8,16,.6)}
.stat+.stat{border-right:1px solid var(--line2)}
.stat small{display:block;color:var(--mut);font-size:.76rem}
.stat b{font-size:1.15rem;color:var(--gold2);font-family:ui-monospace,Menlo,Consolas,monospace}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--ok);margin-left:6px;box-shadow:0 0 0 0 rgba(52,211,153,.55);animation:pu 2.2s infinite}
.dot.off{background:var(--err);animation:none}
@keyframes pu{70%{box-shadow:0 0 0 8px rgba(52,211,153,0)}100%{box-shadow:0 0 0 0 rgba(52,211,153,0)}}

/* ── الأقسام ── */
.sec{position:relative;border:1px solid var(--line);background:var(--panel);margin-bottom:14px;padding:18px 16px 18px}
.sh{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.sh .n{font:800 .8rem ui-monospace,Menlo,Consolas,monospace;color:#141005;background:var(--gold);padding:3px 8px;clip-path:polygon(0 0,100% 0,100% 70%,85% 100%,0 100%)}
.sh h2{font-size:1.08rem;font-weight:800;color:var(--gold2);white-space:nowrap}
.sh i{flex:1;height:1px;background:linear-gradient(90deg,var(--line),transparent);transform:scaleX(-1)}
label{display:block;font-weight:700;margin-bottom:8px;color:var(--gold2)}
.hint{color:var(--mut);font-size:.86rem;margin-top:8px;line-height:1.75}
input[type=tel]{
  width:100%;padding:14px 15px;border:1.5px solid rgba(151,166,201,.3);border-radius:0;background:rgba(3,6,14,.9);
  color:var(--txt);font:inherit;font-size:1.15rem;letter-spacing:1.5px;direction:ltr;text-align:left;outline:none;transition:border-color .2s,box-shadow .2s
}
input[type=tel]::placeholder{color:#59688a}
input[type=tel]:focus{border-color:var(--gold);box-shadow:0 0 0 3px rgba(232,196,108,.16)}
.hp{position:absolute;top:0;right:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden}
.btn{
  width:100%;margin-top:14px;padding:14px;border:0;border-radius:0;font:inherit;font-weight:800;font-size:1.05rem;cursor:pointer;
  color:#141005;background:linear-gradient(135deg,var(--gold2),var(--gold));
  clip-path:polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px);transition:filter .15s,transform .15s
}
.btn:hover{filter:brightness(1.06)}.btn:active{transform:translateY(1px)}
.btn[disabled]{opacity:.5;cursor:not-allowed;filter:grayscale(.4)}
.err{color:var(--err);font-size:.92rem;margin-top:10px;min-height:1.2em}
.center{text-align:center}
.spin{width:52px;height:52px;margin:6px auto 14px;border:3px solid rgba(151,166,201,.2);border-top-color:var(--gold);animation:sp 1s linear infinite;transform:rotate(45deg)}
@keyframes sp{to{transform:rotate(405deg)}}
h3{font-size:1.2rem;margin-bottom:6px}

/* ── الكود ── */
.code{display:flex;justify-content:center;align-items:center;gap:6px;direction:ltr;margin:6px 0 4px;flex-wrap:nowrap}
.grp{display:flex;gap:5px}
.cell{width:clamp(28px,8.6vw,40px);height:clamp(40px,12vw,54px);display:grid;place-items:center;background:rgba(3,6,14,.95);border:1.5px solid var(--gold);color:var(--gold2);font-weight:800;font-size:clamp(1.15rem,5.6vw,1.6rem);font-family:ui-monospace,Menlo,Consolas,monospace;box-shadow:0 0 16px rgba(232,196,108,.16);animation:pop .45s both}
.sep{color:var(--gold);font-weight:800}
@keyframes pop{from{transform:translateY(8px) scale(.9);opacity:0}}
.timer{color:var(--mut);font-size:.9rem;margin-top:10px}
.bar{height:4px;background:rgba(151,166,201,.2);overflow:hidden;margin:10px auto 0;max-width:260px}
.bar i{display:block;height:100%;width:100%;background:linear-gradient(90deg,var(--gold),var(--teal));transform-origin:right;transition:transform 1s linear}
ol.st{list-style:none;counter-reset:s;margin-top:16px;display:grid;gap:9px;text-align:right}
ol.st li{counter-increment:s;display:flex;gap:10px;align-items:flex-start;color:#e6eefc;font-size:.92rem}
ol.st li::before{content:counter(s);flex:none;width:24px;height:24px;display:grid;place-items:center;border:1px solid var(--line);color:var(--gold);font:800 .8rem ui-monospace,Menlo,Consolas,monospace;margin-top:2px}
.ok-ic{width:72px;height:72px;margin:4px auto 12px;display:grid;place-items:center;background:rgba(52,211,153,.12);border:2px solid var(--ok);color:var(--ok);font-size:2.2rem;transform:rotate(45deg);animation:pop .5s both}
.ok-ic span{transform:rotate(-45deg)}

/* ── شبكة الخطوات والمميزات ── */
.grid{display:grid;grid-template-columns:1fr 1fr;gap:0;border:1px solid var(--line2)}
.cellb{padding:14px 12px;background:var(--panel2);border-bottom:1px solid var(--line2)}
.cellb:nth-child(odd){border-left:1px solid var(--line2)}
.cellb:nth-last-child(-n+2){border-bottom:0}
.cellb .k{font:800 .74rem ui-monospace,Menlo,Consolas,monospace;color:var(--teal);letter-spacing:1px}
.cellb h4{font-size:.98rem;color:var(--gold2);margin:4px 0 4px}
.cellb p{font-size:.83rem;color:var(--mut);line-height:1.7}
.rows{display:grid;gap:0;border:1px solid var(--line2)}
.row{display:flex;gap:12px;padding:11px 13px;background:var(--panel2);border-bottom:1px solid var(--line2)}
.row:last-child{border-bottom:0}
.row .b{flex:none;width:8px;margin-top:8px;height:8px;background:var(--gold);transform:rotate(45deg)}
.row p{font-size:.88rem;color:#dbe5fb;line-height:1.75}
.row b{color:var(--gold2)}
code{font-family:ui-monospace,Menlo,Consolas,monospace;color:var(--teal);direction:ltr;unicode-bidi:embed}

/* ── تواصل ── */
.contact{position:relative;border:1px solid var(--line);background:var(--panel);padding:20px 16px;text-align:center}
.contact p{color:var(--mut);font-size:.9rem;margin-bottom:12px}
.tg{display:inline-flex;align-items:center;justify-content:center;gap:10px;padding:12px 22px;text-decoration:none;color:#06121a;font-weight:800;font-size:1.05rem;background:linear-gradient(135deg,#7fe9d3,var(--teal));clip-path:polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px);direction:ltr}
.tg:hover{filter:brightness(1.07)}
footer{margin-top:16px;text-align:center;color:var(--mut);font-size:.8rem}
[hidden]{display:none!important}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
@media (max-width:380px){h1{font-size:1.35rem}.grid{grid-template-columns:1fr}.cellb{border-left:0!important;border-bottom:1px solid var(--line2)!important}}
`
  const script = `
(function(){
var $=function(s){return document.querySelector(s)};
try{var fl=document.createElement('link');fl.rel='stylesheet';fl.href='https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap';document.head.appendChild(fl)}catch(e){}
var views=['form','wait','code','done','error'];
var jobId=null,pollT=null,tickT=null,busy=false;
function show(n){views.forEach(function(v){$('#v-'+v).hidden=(v!==n)})}
function digits(s){return String(s||'').replace(/[٠-٩]/g,function(d){return '٠١٢٣٤٥٦٧٨٩'.indexOf(d)}).replace(/[۰-۹]/g,function(d){return '۰۱۲۳۴۵۶٧٨٩'.indexOf(d)})}
var ph=$('#phone');
ph.addEventListener('input',function(){ph.value=digits(ph.value).replace(/[^0-9+\\s]/g,'');$('#ferr').textContent=''});
function setErr(t){$('#ferr').textContent=t||''}
function stop(){clearTimeout(pollT);clearInterval(tickT);jobId=null}
function reset(){stop();busy=false;$('#go').disabled=false;show('form');ph.focus()}
$('#again').onclick=reset;
function info(){fetch('/api/info').then(function(r){return r.json()}).then(function(i){
 $('#online').textContent=i.online;
 var off=(!i.open||i.full);
 $('#stxt').textContent=off?(i.open?'ممتلئ':'مغلق'):'شغال';
 if(off){$('#go').disabled=true;$('#dot').className='dot off';setErr(i.open?'اكتملت الأماكن المتاحة حالياً.':'التنصيب مقفول حالياً.')}
}).catch(function(){})}
info();
$('#f').addEventListener('submit',function(e){
 e.preventDefault();if(busy)return;
 var v=digits(ph.value).replace(/[^0-9]/g,'');
 if(v.length<9){setErr('اكتب رقم واتساب كامل بكود الدولة.');return}
 busy=true;$('#go').disabled=true;show('wait');
 fetch('/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:ph.value,website:$('#hp').value})})
 .then(function(r){return r.json()}).then(function(j){
  if(!j.ok){busy=false;$('#go').disabled=false;show('form');setErr(j.error||'حصل خطأ.');return}
  jobId=j.id;poll(0)
 }).catch(function(){busy=false;$('#go').disabled=false;show('form');setErr('تعذّر الاتصال بالسيرفر.')})
});
function fail(msg){stop();busy=false;$('#emsg').textContent=msg||'حصل خطأ.';show('error')}
function poll(n){
 if(!jobId)return;
 fetch('/api/status?id='+jobId).then(function(r){return r.json()}).then(function(s){
  if(s.state==='code'){showCode(s)}
  else if(s.state==='connected'){stop();busy=false;show('done')}
  else if(s.state==='error'||s.state==='gone'){fail(s.message||'انتهت العملية. اطلب كود جديد.')}
  else if(n>90){fail('تأخر الرد. جرّب تاني.')}
  else pollT=setTimeout(function(){poll(n+1)},1400);
  if(s.state==='code')pollT=setTimeout(function(){poll(n+1)},1800);
 }).catch(function(){pollT=setTimeout(function(){poll(n+1)},2500)})
}
var shown=null,left=0;
function showCode(s){
 if(shown!==s.code){
  shown=s.code;var c=s.code.split('-');var h='';
  c.forEach(function(g,gi){h+='<div class="grp">';g.split('').forEach(function(ch,i){h+='<div class="cell" style="animation-delay:'+((gi*4+i)*45)+'ms">'+ch+'</div>'});h+='</div>';if(gi===0)h+='<span class="sep">-</span>'});
  $('#code').innerHTML=h;$('#copy').textContent='نسخ الكود';show('code');
  left=s.expiresIn;clearInterval(tickT);tick();tickT=setInterval(tick,1000)
 } else {left=s.expiresIn}
}
function tick(){
 var m=Math.floor(left/60),sec=left%60;$('#t').textContent=m+':'+(sec<10?'0':'')+sec;
 $('#fill').style.transform='scaleX('+Math.max(0,left/60)+')';
 if(left<=0){clearInterval(tickT);shown=null;stop();busy=false;$('#emsg').textContent='انتهى وقت الكود. اطلب كود جديد.';show('error');return}
 left--
}
$('#copy').onclick=function(){
 var t=(shown||'').replace('-','');var b=$('#copy');
 function ok(){b.textContent='تم النسخ ✓'}
 if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(t).then(ok).catch(fb)}else fb();
 function fb(){var x=document.createElement('textarea');x.value=t;x.style.position='fixed';x.style.opacity='0';document.body.appendChild(x);x.select();try{document.execCommand('copy');ok()}catch(e){}document.body.removeChild(x)}
};
})();
`
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#050810">
<meta name="robots" content="noindex">
<title>لوحة فرعون الحاكم — تنصيب ${name}</title>
<style>${css}</style>
</head>
<body>
<main>

 <header class="hero">
  <svg class="logo" viewBox="0 0 100 100" aria-hidden="true">
   <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2c6"/><stop offset="1" stop-color="#e8c46c"/></linearGradient></defs>
   <polygon points="50,4 91,27 91,73 50,96 9,73 9,27" fill="none" stroke="url(#g)" stroke-width="2.5"/>
   <polygon points="50,18 79,34 79,66 50,82 21,66 21,34" fill="none" stroke="#38d9b9" stroke-width="1.2" opacity=".7"/>
   <polygon points="50,28 68,68 32,68" fill="url(#g)"/>
   <circle cx="50" cy="52" r="4.5" fill="#060a14"/>
   <path d="M50 4v14M91 27L79 34M91 73L79 66M50 96V82M9 73l12-7M9 27l12 7" stroke="#e8c46c" stroke-width="1.2" opacity=".6"/>
  </svg>
  <div class="tag">PHARAOH · CONTROL PANEL</div>
  <p class="welcome">أهلاً ومرحباً بك في</p>
  <h1>لوحة فرعون الحاكم</h1>
  <p class="sub">لتنصيب بوت <b>${name}</b></p>
  <div class="stats">
   <div class="stat"><small>حالة النظام</small><b><span class="dot" id="dot"></span><span id="stxt">–</span></b></div>
   <div class="stat"><small>بوتات متصلة الآن</small><b id="online">–</b></div>
  </div>
 </header>

 <section class="sec">
  <div class="sh"><span class="n">01</span><h2>نظام التنصيب</h2><i></i></div>

  <div id="v-form">
   <form id="f" autocomplete="off" novalidate>
    <label for="phone">رقم واتساب</label>
    <input id="phone" type="tel" inputmode="numeric" placeholder="201207244941" maxlength="22" dir="ltr" autofocus>
    <input id="hp" class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <p class="hint">اكتب الرقم بكود الدولة (أو بصيغة 01xxxxxxxxx للأرقام المصرية). الكود بيشتغل على رقمك أنت بس.</p>
    <p class="err" id="ferr" role="alert"></p>
    <button class="btn" id="go" type="submit">احصل على كود الربط</button>
   </form>
  </div>

  <div id="v-wait" class="center" hidden>
   <div class="spin"></div>
   <h3>جاري إنشاء الكود…</h3>
   <p class="hint">ثواني قليلة، متقفلش الصفحة.</p>
  </div>

  <div id="v-code" class="center" hidden>
   <p class="hint" style="margin:0 0 8px">كود الربط الخاص بك</p>
   <div class="code" id="code" aria-live="polite"></div>
   <div class="timer">ينتهي خلال <b id="t">1:00</b></div>
   <div class="bar"><i id="fill"></i></div>
   <button class="btn" id="copy" type="button">نسخ الكود</button>
   <ol class="st">
    <li>افتح واتساب على الرقم اللي كتبته</li>
    <li>اضغط ⋮ ثم <b>الأجهزة المرتبطة</b></li>
    <li>اضغط <b>ربط جهاز</b></li>
    <li>اختر <b>الربط برقم الهاتف بدلاً من ذلك</b></li>
    <li>اكتب الكود اللي فوق</li>
   </ol>
   <p class="hint">لو لقيت أجهزة مرتبطة قديمة امسحها الأول. الصفحة هتتحدث لوحدها أول ما الربط يكتمل.</p>
  </div>

  <div id="v-done" class="center" hidden>
   <div class="ok-ic"><span>✓</span></div>
   <h3>تم ربط بوتك بنجاح</h3>
   <p class="hint">البوت شغال على رقمك دلوقتي، وهيتفاعل مع الاستوريهات تلقائياً.</p>
  </div>

  <div id="v-error" class="center" hidden>
   <div class="ok-ic" style="border-color:var(--err);color:var(--err);background:rgba(251,113,133,.12)"><span>!</span></div>
   <h3>لم يكتمل الربط</h3>
   <p class="hint" id="emsg"></p>
   <button class="btn" id="again" type="button">حاول مرة أخرى</button>
  </div>
 </section>

 <section class="sec">
  <div class="sh"><span class="n">02</span><h2>كيف يتم التنصيب</h2><i></i></div>
  <div class="grid">
   <div class="cellb"><div class="k">STEP 01</div><h4>اكتب رقمك</h4><p>رقم واتساب بكود الدولة، وتضغط «احصل على كود الربط».</p></div>
   <div class="cellb"><div class="k">STEP 02</div><h4>استلم الكود</h4><p>بيظهر كود من 8 حروف في ثواني، وصلاحيته دقيقة واحدة.</p></div>
   <div class="cellb"><div class="k">STEP 03</div><h4>اربط الجهاز</h4><p>واتساب ← الأجهزة المرتبطة ← ربط جهاز ← الربط برقم الهاتف، واكتب الكود.</p></div>
   <div class="cellb"><div class="k">STEP 04</div><h4>انتهى</h4><p>الصفحة بتتحدث لوحدها وبوتك يشتغل على رقمك فوراً.</p></div>
  </div>
 </section>

 <section class="sec">
  <div class="sh"><span class="n">03</span><h2>مميزات البوت</h2><i></i></div>
  <div class="grid">
   <div class="cellb"><div class="k">AUTO</div><h4>تفاعل الاستوريهات</h4><p>بيتفاعل مع استوريهات جهات اتصالك تلقائياً من غير ما تعمل حاجة.</p></div>
   <div class="cellb"><div class="k">LINK</div><h4>ربط بكود فقط</h4><p>من غير QR ولا برامج إضافية، كود واحد وخلاص.</p></div>
   <div class="cellb"><div class="k">LIGHT</div><h4>خفيف وسريع</h4><p>نسخة مركزة على المهم، فمفيهاش حمل زيادة.</p></div>
   <div class="cellb"><div class="k">SAFE</div><h4>على رقمك أنت</h4><p>الكود مرتبط برقمك بس، وبيتسترجع تلقائياً بعد إعادة التشغيل.</p></div>
  </div>
 </section>

 <section class="sec">
  <div class="sh"><span class="n">04</span><h2>شرح الاستخدام</h2><i></i></div>
  <div class="rows">
   <div class="row"><span class="b"></span><p><b>بعد الربط:</b> سيب البوت شغال وهو بيتفاعل مع الاستوريهات تلقائياً.</p></div>
   <div class="row"><span class="b"></span><p><b>الكود مش ظاهر؟</b> استنى شوية وحاول تاني، ولو في أجهزة قديمة مرتبطة امسحها من واتساب الأول.</p></div>
   <div class="row"><span class="b"></span><p><b>الكود انتهى؟</b> اضغط «حاول مرة أخرى» واطلب كود جديد (نفس الرقم كل دقيقتين).</p></div>
   <div class="row"><span class="b"></span><p><b>حدود الأمان:</b> 3 طلبات كود لكل جهاز كل 10 دقائق، ولو الرقم متنصّب قبل كده هيرجع تلقائياً.</p></div>
  </div>
 </section>

 <section class="contact">
  <div class="sh" style="justify-content:center"><h2>الدعم والتواصل</h2></div>
  <p>لو واجهتك مشكلة أو عندك استفسار عن التنصيب أو البوت، كلّمني على تليجرام:</p>
  <a class="tg" href="https://t.me/Alfraon09" target="_blank" rel="noopener">✈ @Alfraon09</a>
 </section>

 <footer>© ${name} — لوحة فرعون الحاكم</footer>
</main>
<script>${script}</script>
</body>
</html>`
  return { html, script }
}