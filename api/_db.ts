/**
 * Calls a taskapp database function (Supabase RPC) from a server function.
 * `token` is the signed-in user's access token, or omitted to call as "anon" (the Fathom webhook:
 * its database functions check Fathom's signature themselves). Never uses the service_role key.
 */
import { env } from './_ai.js'

export type RpcResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string; code: string }

export async function rpc<T>(fn: string, args: Record<string, unknown>, token?: string): Promise<RpcResult<T>> {
  const url = env('NEXT_PUBLIC_SUPABASE_URL') || env('SUPABASE_URL')
  const anon = env('NEXT_PUBLIC_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY')
  if (!url || !anon) return { ok: false, status: 500, message: 'The server is missing the Supabase settings.', code: 'config' }
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: anon,
      authorization: `Bearer ${token || anon}`,
      'content-type': 'application/json',
      'content-profile': 'taskapp',
      'accept-profile': 'taskapp',
    },
    body: JSON.stringify(args),
  })
  const raw = await res.text()
  let body: unknown = null
  try {
    body = raw ? JSON.parse(raw) : null
  } catch {
    body = raw
  }
  if (!res.ok) {
    const e = (body && typeof body === 'object' ? body : {}) as { message?: string; code?: string }
    return { ok: false, status: res.status, message: e.message ?? String(raw).slice(0, 300), code: e.code ?? '' }
  }
  return { ok: true, data: body as T }
}

/** "function does not exist" → the migration has not been run yet. */
export const missingFunction = (r: { code: string; message: string }) =>
  r.code === 'PGRST202' || r.code === '42883' || /could not find the function/i.test(r.message)
