/**
 * POST /api/signup-email  (Vercel serverless function)
 *
 * Emails for the sign-up approval flow (migration 026), sent through any SMTP mailbox:
 *   { kind: 'new' }                     - called by the person who just signed up: tells the
 *                                         website admin there is a request to review (once only).
 *   { kind: 'decision', user_id }       - called by the admin after approving/rejecting:
 *                                         tells the person the result.
 *   { kind: 'test' }                    - admin only: sends a test email to the admin, to check
 *                                         that the SMTP settings work.
 * Header: Authorization: Bearer <the caller's Supabase access token>. Everything is read with
 * the caller's own token, so Row Level Security decides what they can see.
 *
 * Server-only settings (never VITE_/NEXT_PUBLIC_):
 *   SMTP_HOST, SMTP_PORT (587 or 465), SMTP_USER, SMTP_PASS, MAIL_FROM (e.g. "Tradmak Tasks <noreply@tradmak.com>"),
 *   APP_URL (e.g. https://tasks.tradmak.com; defaults to the address the request came from).
 */

import nodemailer from 'nodemailer'
import { env, fail, isUuid, json } from './_ai.js'

type Row = Record<string, unknown>

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function mailer() {
  const host = env('SMTP_HOST')
  const user = env('SMTP_USER')
  const pass = env('SMTP_PASS')
  if (!host || !user || !pass) return null
  const port = Number(env('SMTP_PORT') || 587)
  return {
    from: env('MAIL_FROM') || user,
    transport: nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } }),
  }
}

function page(title: string, lines: string[], button?: { label: string; url: string }) {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f7fa;font-family:Segoe UI,Arial,sans-serif;color:#0b0f1f">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #edeff5;border-radius:12px;padding:28px">
<p style="margin:0 0 16px;font-size:13px;color:#64697d">Tradmak Tasks</p>
<h1 style="margin:0 0 16px;font-size:20px;font-weight:600">${esc(title)}</h1>
${lines.map((l) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.5">${l}</p>`).join('\n')}
${button ? `<p style="margin:20px 0 0"><a href="${esc(button.url)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#4461d7;color:#fff;text-decoration:none;font-size:14px">${esc(button.label)}</a></p>` : ''}
</div></body></html>`
}

export async function POST(request: Request): Promise<Response> {
  try {
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    if (!token) return fail(401, 'Sign in first.')
    let body: { kind?: unknown; user_id?: unknown }
    try {
      body = (await request.json()) as typeof body
    } catch {
      return fail(400, 'The request was not valid JSON.')
    }

    const url = env('NEXT_PUBLIC_SUPABASE_URL') || env('SUPABASE_URL')
    const anon = env('NEXT_PUBLIC_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY')
    if (!url || !anon) return fail(500, 'The server is missing the Supabase settings.')
    const headers = { apikey: anon, authorization: `Bearer ${token}`, 'accept-profile': 'taskapp', 'content-profile': 'taskapp', 'content-type': 'application/json' }
    const rpc = async <T>(fn: string): Promise<T | null> => {
      const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: '{}' })
      return r.ok ? ((await r.json()) as T) : null
    }
    const get = async (path: string): Promise<Row[]> => {
      const r = await fetch(`${url}/rest/v1/${path}`, { headers })
      return r.ok ? ((await r.json()) as Row[]) : []
    }

    const smtp = mailer()
    if (!smtp) {
      return json(503, { error: 'Email is not set up on the server yet (SMTP_HOST, SMTP_USER, SMTP_PASS).', code: 'email_not_configured' })
    }
    const appUrl = (env('APP_URL') || new URL(request.url).origin).replace(/\/$/, '')
    const send = (to: string, subject: string, html: string) => smtp.transport.sendMail({ from: smtp.from, to, subject, html })

    if (body.kind === 'new') {
      // Only once per request, and only for the person who made it.
      if (!(await rpc<boolean>('claim_signup_notice'))) return json(200, { sent: false })
      const me = (await get('signup_requests?select=name,email,job_title,phone,message&limit=1'))[0]
      const adminEmail = await rpc<string>('site_admin_email')
      if (!me || !adminEmail) return json(200, { sent: false })
      await send(
        adminEmail,
        `New sign-up request: ${String(me.name || me.email)}`,
        page(`${String(me.name || 'Someone')} asked to join`, [
          `<b>Email:</b> ${esc(me.email)}`,
          me.job_title ? `<b>Job title:</b> ${esc(me.job_title)}` : '',
          me.phone ? `<b>Phone:</b> ${esc(me.phone)}` : '',
          me.message ? `<b>Message:</b> ${esc(me.message)}` : '',
          'Review the details and approve or reject the request.',
        ].filter(Boolean), { label: 'Review the request', url: `${appUrl}/admin?tab=signups` }),
      )
      return json(200, { sent: true })
    }

    if (body.kind === 'decision' || body.kind === 'test') {
      if (!(await rpc<boolean>('is_site_admin'))) return fail(403, 'Only the website admin can send this email.')
      if (body.kind === 'test') {
        const adminEmail = await rpc<string>('site_admin_email')
        if (!adminEmail) return fail(404, 'The admin has no email address.')
        await send(adminEmail, 'Tradmak Tasks: test email', page('Email works', ['This test email was sent from Tradmak Tasks. Sign-up emails will arrive like this one.']))
        return json(200, { sent: true, to: adminEmail })
      }
      if (!isUuid(body.user_id)) return fail(400, 'Which request?')
      const req = (await get(`signup_requests?user_id=eq.${body.user_id}&select=name,email,status,decision_note&limit=1`))[0]
      if (!req || !req.email) return fail(404, 'This sign-up request was not found.')
      const name = String(req.name || '').split(' ')[0] || 'there'
      if (req.status === 'approved') {
        await send(
          String(req.email),
          'Your Tradmak Tasks account is approved',
          page(`Hi ${name}, you're in`, [
            'Your request to join Tradmak Tasks was approved. Log in with the email and password you signed up with.',
            req.decision_note ? `<b>Note from the admin:</b> ${esc(req.decision_note)}` : '',
          ].filter(Boolean), { label: 'Log in', url: `${appUrl}/login` }),
        )
      } else if (req.status === 'rejected') {
        await send(
          String(req.email),
          'Your Tradmak Tasks sign-up request',
          page(`Hi ${name}`, [
            'Your request to join Tradmak Tasks was not approved.',
            req.decision_note ? `<b>Note from the admin:</b> ${esc(req.decision_note)}` : 'If you think this is a mistake, contact your team admin.',
          ]),
        )
      } else {
        return json(200, { sent: false })
      }
      return json(200, { sent: true })
    }

    return fail(400, 'Unknown email kind.')
  } catch (err) {
    console.error('signup-email failed', err)
    const msg = err instanceof Error ? err.message : ''
    if (/auth|login|credential|535|534/i.test(msg)) return fail(502, 'The mail server rejected the SMTP username or password.')
    if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|getaddrinfo/i.test(msg)) return fail(502, 'Could not reach the mail server. Check SMTP_HOST and SMTP_PORT.')
    return fail(500, 'The email could not be sent.')
  }
}
