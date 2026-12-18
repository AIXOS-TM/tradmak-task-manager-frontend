import { useState, type FormEvent } from 'react'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import PasswordInput from '../components/PasswordInput'
import PageHeader from '../components/PageHeader'
import { Link, useSearchParams } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import { useTheme, type ThemeChoice } from '../lib/theme'
import { client } from '../lib/api'
import { loadAccountSettings, saveAccountSettings, type NotifyGroup, type NotifyPrefs, type Prefs } from '../lib/userSettings'
import { useApi } from '../lib/useApi'
import { formatDateTime, setDatePrefs } from '../utils/format'
import { useApp, useAuth, useCurrentUser } from '../store/useApp'
import '../styles/settings.css'

export default function Settings() {
  const currentUser = useCurrentUser()
  const { refreshProfile, workspaces } = useAuth()
  const { showToast } = useApp()
  const [name, setName] = useState(currentUser.name)
  const [role, setRole] = useState(currentUser.role)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [params, setParams] = useSearchParams()
  const isAdmin = workspaces.some((w) => w.member_role === 'owner' || w.member_role === 'admin')
  type STab = 'profile' | 'notifications' | 'appearance' | 'shortcuts' | 'organization'
  const TABS: { id: STab; label: string }[] = [
    { id: 'profile', label: 'Profile' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'shortcuts', label: 'Keyboard shortcuts' },
    ...(isAdmin ? [{ id: 'organization' as STab, label: 'Organization' }] : []),
  ]
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'profile') as STab

  const dirty = name.trim() !== currentUser.name || role.trim() !== currentUser.role

  const onSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    setError(null)
    try {
      await api.updateMe({ name: name.trim(), role: role.trim() })
      refreshProfile()
      showToast('Profile saved')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }


  return (
    <div className="page settings-page">
      <PageHeader
        crumbs={[{ label: 'Settings' }]}
        icon="settings"
        title="Settings"
        tabs={TABS.map((t) => ({ ...t, onClick: () => setParams(t.id === 'profile' ? {} : { tab: t.id }, { replace: true }) }))}
        active={tab}
        sub={<p className="muted">Manage your profile and notifications.</p>}
      />

      {tab === 'profile' && (
      <form className="card settings-card" onSubmit={onSave}>
        <div className="settings-card-head">
          <h2>Profile</h2>
          <p className="muted small">This is how you appear to your team.</p>
        </div>

        <div className="profile-row">
          <Avatar user={{ ...currentUser, name: name || currentUser.name }} size={64} />
          <div>
            <div className="strong">{currentUser.name}</div>
            <p className="muted small">
              {workspaces.map((w) => `${w.name} (${w.member_role})`).join(' · ') || 'No workspace'}
            </p>
          </div>
        </div>

        {error && <p className="form-error">{error}</p>}

        <div className="form-grid">
          <label className="field">
            <span>Full name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
          </label>
          <label className="field">
            <span>Email</span>
            <input className="input" type="email" value={currentUser.email} readOnly disabled title="Your login email can't be changed here" />
          </label>
          <label className="field">
            <span>Job title</span>
            <input className="input" value={role} onChange={(e) => setRole(e.target.value)} maxLength={100} />
          </label>
        </div>

        <div className="settings-actions">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={!dirty || saving}
            onClick={() => {
              setName(currentUser.name)
              setRole(currentUser.role)
            }}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!dirty || saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
      )}

      {tab === 'profile' && <PreferencesCard />}
      {tab === 'profile' && <PasswordCard />}
      {tab === 'appearance' && <Appearance />}
      {tab === 'shortcuts' && <Shortcuts />}
      {tab === 'organization' && (
        <section className="card settings-card">
          <div className="settings-card-head">
            <h2>Organization</h2>
            <p className="muted small">Members, invites, roles, projects and organization settings live in Admin.</p>
          </div>
          <div className="settings-links">
            <Link to="/admin" className="btn btn-secondary btn-sm">Organization settings</Link>
            <Link to="/admin?tab=invites" className="btn btn-secondary btn-sm">Invite people</Link>
            <Link to="/people?tab=roles" className="btn btn-secondary btn-sm">Roles & teams</Link>
            <Link to="/finance?tab=rates" className="btn btn-secondary btn-sm">Rates</Link>
            <Link to="/templates" className="btn btn-secondary btn-sm">Templates</Link>
          </div>
        </section>
      )}

      {tab === 'notifications' && <NotificationsCard />}
    </div>
  )
}

const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: ['Ctrl', 'K'], what: 'Search everything' },
  { keys: ['Ctrl', 'B'], what: 'Collapse or expand the sidebar' },
  { keys: ['S'], what: 'Jump to a project' },
  { keys: ['Esc'], what: 'Close a panel, menu or drawer' },
  { keys: ['Quick add', 'T'], what: 'New task' },
  { keys: ['Quick add', 'D'], what: 'New personal to-do' },
  { keys: ['Quick add', 'L'], what: 'Log time' },
  { keys: ['Quick add', 'M'], what: 'New milestone (managers)' },
  { keys: ['Quick add', 'P'], what: 'New project (managers)' },
  { keys: ['Quick add', 'E'], what: 'New meeting (managers)' },
  { keys: ['Quick add', 'N'], what: 'New chat message' },
]

function Shortcuts() {
  return (
    <section className="card settings-card">
      <div className="settings-card-head">
        <h2>Keyboard shortcuts</h2>
        <p className="muted small">Letter shortcuts don't fire while you're typing in a box.</p>
      </div>
      <ul className="shortcut-list">
        {SHORTCUTS.map((s) => (
          <li key={s.what}>
            <span>{s.what}</span>
            <span className="shortcut-keys">
              {s.keys.map((k) => (
                <kbd key={k} className="key-chip">
                  {k}
                </kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const THEMES: { id: ThemeChoice; label: string; icon: 'sun' | 'moon' | 'monitor'; desc: string }[] = [
  { id: 'light', label: 'Light', icon: 'sun', desc: 'Bright background' },
  { id: 'dark', label: 'Dark', icon: 'moon', desc: 'Easier on the eyes at night' },
  { id: 'system', label: 'System', icon: 'monitor', desc: 'Follow your device setting' },
]

/** Light / dark / system, saved on this device. */
function Appearance() {
  const { choice, setChoice } = useTheme()
  return (
    <section className="card settings-card">
      <div className="settings-card-head">
        <h2>Appearance</h2>
        <p className="muted small">Saved on this device.</p>
      </div>
      <div className="theme-options" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={choice === t.id}
            className={`theme-option ${choice === t.id ? 'active' : ''}`}
            onClick={() => setChoice(t.id)}
          >
            <span className={`theme-preview theme-preview-${t.id}`}>
              <Icon name={t.icon} size={18} />
            </span>
            <span className="strong">{t.label}</span>
            <span className="muted small">{t.desc}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Notifications: saved to the account; the server drops the kinds you turn off (024).
// ---------------------------------------------------------------------------
const NOTIFY_GROUPS: { key: NotifyGroup; label: string; desc: string }[] = [
  { key: 'assigned', label: 'Tasks assigned to me', desc: 'Someone gives you a task.' },
  { key: 'task_updates', label: 'Task updates', desc: 'Tasks you follow change or are completed, project updates, automations.' },
  { key: 'comments', label: 'Comments and mentions', desc: 'Comments on your tasks and @mentions.' },
  { key: 'chat', label: 'Chat', desc: 'Direct messages, @mentions and being added to channels.' },
  { key: 'projects', label: 'Projects and messages', desc: 'Added to a project, new project messages and replies.' },
  { key: 'meetings', label: 'Meetings', desc: 'Meeting notes are ready to review.' },
  { key: 'time', label: 'Time', desc: 'Time-logging reminders and timesheet decisions.' },
]

function NotificationsCard() {
  const { showToast } = useApp()
  const settings = useApi(() => loadAccountSettings(), [])
  const [saving, setSaving] = useState<NotifyGroup | null>(null)
  const notify: NotifyPrefs = settings.data?.notify ?? {}
  const toggle = async (key: NotifyGroup, on: boolean) => {
    setSaving(key)
    const next = { ...notify, [key]: on }
    settings.setData((cur) => (cur ? { ...cur, notify: next } : cur))
    try {
      await saveAccountSettings({ notify: next })
      showToast(on ? 'Turned on' : 'Turned off')
    } catch (err) {
      showToast(errorMessage(err), 'error')
      settings.reload()
    } finally {
      setSaving(null)
    }
  }
  return (
    <section className="card settings-card">
      <div className="settings-card-head">
        <h2>Notifications</h2>
        <p className="muted small">
          {settings.data === null
            ? 'Needs a database update: run database/migrations/024_prefs_messages.sql.'
            : 'Saved to your account. Turned-off kinds never reach your Inbox or bell. Your own task reminders always arrive.'}
        </p>
      </div>
      <ul className="toggle-list">
        {NOTIFY_GROUPS.map((o) => (
          <li key={o.key}>
            <div>
              <div className="strong">{o.label}</div>
              <div className="muted small">{o.desc}</div>
            </div>
            <label className="switch">
              <input type="checkbox" disabled={!settings.data || saving === o.key} checked={notify[o.key] !== false} onChange={(e) => void toggle(o.key, e.target.checked)} aria-label={o.label} />
              <span className="switch-track" />
            </label>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Preferences: time zone, date format, clock (saved to the account, used by every date in the app)
// ---------------------------------------------------------------------------
const ZONES = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []
  } catch {
    return []
  }
})()

function PreferencesCard() {
  const { showToast, invalidate } = useApp()
  const settings = useApi(() => loadAccountSettings(), [])
  const [draft, setDraft] = useState<Prefs | null>(null)
  const [saving, setSaving] = useState(false)
  const current: Prefs = draft ?? settings.data?.prefs ?? {}
  const set = (patch: Prefs) => setDraft({ ...current, ...patch })
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await saveAccountSettings({ prefs: current })
      setDatePrefs(current)
      settings.setData((cur) => (cur ? { ...cur, prefs: current } : cur))
      setDraft(null)
      invalidate()
      showToast('Preferences saved')
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setSaving(false)
    }
  }
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <form className="card settings-card" onSubmit={save}>
      <div className="settings-card-head">
        <h2>Date and time</h2>
        <p className="muted small">
          {settings.data === null ? 'Needs a database update: run database/migrations/024_prefs_messages.sql.' : `How dates and times look for you. Example: ${formatDateTime(new Date().toISOString())}`}
        </p>
      </div>
      <div className="settings-grid">
        <label className="field">
          <span>Time zone</span>
          <select className="input" value={current.timeZone ?? ''} onChange={(e) => set({ timeZone: e.target.value })}>
            <option value="">This device ({here})</option>
            {ZONES.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Date format</span>
          <select className="input" value={current.dateFormat ?? 'auto'} onChange={(e) => set({ dateFormat: e.target.value as Prefs['dateFormat'] })}>
            <option value="auto">Default (Dec 8)</option>
            <option value="dmy">Day first (8 Dec)</option>
            <option value="mdy">Month first (Dec 8)</option>
            <option value="ymd">Year first (2026-12-08)</option>
          </select>
        </label>
        <label className="field">
          <span>Clock</span>
          <select className="input" value={current.clock ?? ''} onChange={(e) => set({ clock: e.target.value as Prefs['clock'] })}>
            <option value="">Default</option>
            <option value="12">12-hour (3:30 PM)</option>
            <option value="24">24-hour (15:30)</option>
          </select>
        </label>
      </div>
      <div className="settings-actions">
        <button type="submit" className="btn btn-primary" disabled={!draft || saving || !settings.data}>
          {saving ? 'Saving…' : 'Save preferences'}
        </button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Password (Supabase Auth)
// ---------------------------------------------------------------------------
function PasswordCard() {
  const { showToast } = useApp()
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (pw.length < 8) return setError('Use at least 8 characters.')
    if (pw !== again) return setError('The two passwords don’t match.')
    setSaving(true)
    setError(null)
    try {
      const { error: err } = await client().auth.updateUser({ password: pw })
      if (err) throw err
      setPw('')
      setAgain('')
      showToast('Password changed')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }
  return (
    <form className="card settings-card" onSubmit={save}>
      <div className="settings-card-head">
        <h2>Password</h2>
        <p className="muted small">Change the password you sign in with.</p>
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="settings-grid">
        <label className="field">
          <span>New password</span>
          <PasswordInput autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} />
        </label>
        <label className="field">
          <span>Repeat new password</span>
          <PasswordInput autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} minLength={8} />
        </label>
      </div>
      <div className="settings-actions">
        <button type="submit" className="btn btn-primary" disabled={saving || !pw || !again}>
          {saving ? 'Saving…' : 'Change password'}
        </button>
      </div>
    </form>
  )
}
