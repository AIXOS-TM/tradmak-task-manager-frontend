// Sends a test email with the SMTP settings from .env.local and logs every step,
// so you can see where it breaks: settings, DNS, connection, login, sending, or the domain's records.
// Usage: node scripts/send-test-email.cjs someone@example.com
const fs = require('fs')
const path = require('path')
const dns = require('dns').promises
const util = require('util')
const nodemailer = require('nodemailer')

const to = process.argv[2]
if (!to) {
  console.error('Usage: node scripts/send-test-email.cjs <email>')
  process.exit(1)
}

const t0 = Date.now()
const log = (step, msg) => console.log(`[${String(Date.now() - t0).padStart(5)}ms] ${step.padEnd(8)} ${msg}`)
const ok = (step, msg) => log(step, `OK    ${msg}`)
const warn = (step, msg) => log(step, `WARN  ${msg}`)
const fail = (step, msg, hint) => {
  log(step, `FAIL  ${msg}`)
  if (hint) log(step, `HINT  ${hint}`)
  process.exit(1)
}

/** DNS lookups through Google DNS over HTTPS, since the local DNS can time out. */
async function doh(name, type) {
  const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, { signal: AbortSignal.timeout(10000) })
  const body = await res.json()
  return (body.Answer ?? []).map((a) => String(a.data))
}

async function main() {
  // 1. Settings
  const envFile = path.join(__dirname, '..', '.env.local')
  if (!fs.existsSync(envFile)) fail('settings', `${envFile} not found`)
  const env = {}
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m) env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1')
  }
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS']) {
    if (!env[key]) fail('settings', `${key} is missing in .env.local`)
  }
  const port = Number(env.SMTP_PORT)
  const from = env.MAIL_FROM || env.SMTP_USER
  ok('settings', `host=${env.SMTP_HOST} port=${port} user=${env.SMTP_USER} pass=(${env.SMTP_PASS.length} chars) from=${from}`)

  // 2. DNS for the mail server
  let ip
  try {
    ip = (await dns.lookup(env.SMTP_HOST)).address
    ok('dns', `${env.SMTP_HOST} -> ${ip}`)
  } catch (err) {
    warn('dns', `local DNS failed (${err.code}); trying Google DNS`)
    const ips = await doh(env.SMTP_HOST, 'A').catch(() => [])
    if (!ips.length) fail('dns', `cannot resolve ${env.SMTP_HOST}`, 'check your internet connection or the SMTP_HOST value')
    ip = ips[0]
    ok('dns', `${env.SMTP_HOST} -> ${ip} (via Google DNS)`)
  }

  // 3. Connect + log in
  const transport = nodemailer.createTransport({
    host: ip,
    port,
    secure: port === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    tls: { servername: env.SMTP_HOST },
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    logger: {
      // SMTP conversation, with the login lines hidden.
      info: () => {},
      debug: (_data, message, ...args) => {
        const line = util.format(String(message ?? ''), ...args).split('\n')[0]
        if (!line || /^[A-Za-z0-9+/=]{12,}$/.test(line) || /AUTH (PLAIN|LOGIN)/.test(line)) return
        log('smtp', line.slice(0, 160))
      },
      warn: (_e, msg, ...a) => warn('smtp', util.format(String(msg), ...a)),
      error: (_e, msg, ...a) => log('smtp', `ERROR ${util.format(String(msg), ...a)}`),
      trace: () => {},
      fatal: (_e, msg) => log('smtp', `FATAL ${msg}`),
      level: () => {},
    },
    debug: true,
  })
  try {
    await transport.verify()
    ok('login', `connected to ${ip}:${port} and logged in as ${env.SMTP_USER}`)
  } catch (err) {
    const hint =
      err.code === 'EAUTH'
        ? 'wrong SMTP_USER / SMTP_PASS'
        : err.code === 'ETIMEDOUT' || err.code === 'ECONNECTION'
          ? 'port blocked or wrong host/port (465 = SSL, 587 = STARTTLS)'
          : undefined
    fail('login', `${err.code ?? ''} ${err.response ?? err.message}`, hint)
  }

  // 4. Send
  let info
  try {
    info = await transport.sendMail({
      from,
      to,
      subject: 'Tradmak Tasks test email',
      text: `This is a test email from Tradmak Tasks.\n\nSent from ${env.SMTP_USER} via ${env.SMTP_HOST} at ${new Date().toLocaleString()}.`,
    })
  } catch (err) {
    fail('send', `${err.code ?? ''} ${err.response ?? err.message}`, 'the server refused the message; read the smtp lines above')
  }
  if (info.rejected.length) fail('send', `server rejected: ${info.rejected.join(', ')} (${info.response})`)
  ok('send', `server accepted for ${info.accepted.join(', ')}: "${info.response}" (message id ${info.messageId})`)
  log('send', 'NOTE  accepted only means our mail server queued it. If it never arrives, check the domain records below')

  // 5. Domain records that decide inbox vs spam
  const domain = (from.match(/@([^>\s]+)/) ?? [])[1]
  if (!domain) return
  try {
    const txt = await doh(domain, 'TXT')
    const spf = txt.filter((r) => r.includes('v=spf1'))
    if (spf.length === 0) warn('spf', `${domain} has no SPF record`)
    else if (spf.length > 1 || (spf[0].match(/v=spf1/g) ?? []).length > 1) warn('spf', `${domain} SPF is broken (duplicated): ${spf.join(' | ')}`)
    else ok('spf', spf[0])

    const dmarc = (await doh(`_dmarc.${domain}`, 'TXT')).find((r) => r.includes('v=DMARC1'))
    if (dmarc) ok('dmarc', dmarc)
    else warn('dmarc', `${domain} has no DMARC record`)

    const selectors = ['default', 'x', 'google', 'selector1', 'selector2', 'k1', 'dkim']
    let dkim = null
    for (const s of selectors) {
      const rec = (await doh(`${s}._domainkey.${domain}`, 'TXT')).find((r) => r.includes('p='))
      if (rec) {
        dkim = s
        break
      }
    }
    if (dkim) ok('dkim', `found key at ${dkim}._domainkey.${domain}`)
    else warn('dkim', `no DKIM key found for ${domain}; Gmail will likely send it to Spam (cPanel > Email Deliverability > Install DKIM)`)
  } catch (err) {
    warn('records', `could not check DNS records: ${err.message}`)
  }

  log('done', `check ${to}: Inbox, Spam, Promotions and All Mail`)
}

main().catch((err) => fail('error', err.stack ?? String(err)))
