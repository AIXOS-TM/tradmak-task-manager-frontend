/**
 * Settings saved to the person's account (migration 023), so they follow them to other devices.
 * Before 023 runs these quietly do nothing (callers keep using localStorage).
 */
import { client, me } from './api'

const isMissing = (err: { code?: string; message?: string } | null) =>
  !!err &&
  (err.code === '42P01' || err.code === 'PGRST205' || err.code === '42703' ||
    /does not exist|could not find the table|schema cache/i.test(err.message ?? ''))

/** My saved Home dashboards, or null when there are none yet (or 023 isn't run). */
export async function loadHome<T>(): Promise<T | null> {
  const res = await client().from('user_settings').select('home').eq('user_id', await me()).maybeSingle()
  if (res.error) {
    if (isMissing(res.error)) return null
    throw res.error
  }
  return ((res.data as { home: T | null } | null)?.home ?? null) as T | null
}

/** Save my Home dashboards to my account (ignored before 023). */
export async function saveHome(home: unknown): Promise<void> {
  const res = await client().from('user_settings').upsert({ user_id: await me(), home, updated_at: new Date().toISOString() })
  if (res.error && !isMissing(res.error)) throw res.error
}

// ---------------------------------------------------------------------------
// Notification switches + preferences (migration 024)
// ---------------------------------------------------------------------------
/** Groups match taskapp.notification_group() in 024. Missing = on. */
export type NotifyGroup = 'assigned' | 'task_updates' | 'comments' | 'chat' | 'projects' | 'meetings' | 'time'
export type NotifyPrefs = Partial<Record<NotifyGroup, boolean>>
export interface Prefs {
  /** IANA zone, e.g. Asia/Karachi ('' = this device's). */
  timeZone?: string
  /** 'auto' (browser), 'dmy', 'mdy' or 'ymd'. */
  dateFormat?: 'auto' | 'dmy' | 'mdy' | 'ymd'
  /** 1 = Monday, 0 = Sunday. */
  weekStart?: 0 | 1
  /** '12' or '24' hour clock ('' = browser). */
  clock?: '' | '12' | '24'
}
export interface AccountSettings {
  notify: NotifyPrefs
  prefs: Prefs
}

/** null = migration 024 not run yet. */
export async function loadAccountSettings(): Promise<AccountSettings | null> {
  const res = await client().from('user_settings').select('notify, prefs').eq('user_id', await me()).maybeSingle()
  if (res.error) {
    if (isMissing(res.error)) return null
    throw res.error
  }
  const row = res.data as { notify: NotifyPrefs | null; prefs: Prefs | null } | null
  return { notify: row?.notify ?? {}, prefs: row?.prefs ?? {} }
}

export async function saveAccountSettings(patch: Partial<AccountSettings>): Promise<void> {
  const res = await client().from('user_settings').upsert({ user_id: await me(), ...patch, updated_at: new Date().toISOString() })
  if (res.error) {
    if (isMissing(res.error)) throw new Error('This needs a database update: run database/migrations/024_prefs_messages.sql in the Supabase SQL Editor.')
    throw res.error
  }
}
