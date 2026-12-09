// Top bar: "Ask AI" (answers questions about your own work) and "Automations" (every project rule in one place).
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, ApiError, errorMessage } from '../lib/api'
import { extras } from '../lib/extras'
import { usePermissions } from '../lib/permissions'
import { supabase } from '../lib/supabase'
import { useApi } from '../lib/useApi'
import { useApp } from '../store/useApp'
import { timeAgo } from '../utils/format'
import Icon from './Icon'
import { ACTIONS, TRIGGERS } from './ProjectTabs'
import { EmptyState, ErrorState, LoadingState } from './States'

/** Closes on Esc and on clicks outside the panel (ignoring the button that opens it). */
function useDismiss(open: boolean, onClose: () => void, toggleSelector: string) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (ref.current?.contains(t) || t.closest(toggleSelector)) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open, onClose, toggleSelector])
  return ref
}

// ---------------------------------------------------------------------------
// Ask AI
// ---------------------------------------------------------------------------
type Turn = { role: 'user' | 'assistant'; text: string }
const SUGGESTIONS = ['What should I work on today?', 'Which of my tasks are late?', 'How many hours did I log this week?', 'Summarise my projects']

async function askAi(question: string, history: Turn[]): Promise<string> {
  const token = (await supabase?.auth.getSession())?.data.session?.access_token
  if (!token) throw new ApiError(401, 'Your session has expired. Sign in again.')
  let res: Response
  try {
    res = await fetch('/api/ask-ai', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ question, history }) })
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your internet connection.')
  }
  const data = (await res.json().catch(() => null)) as { answer?: string; error?: string } | null
  if (!res.ok || !data?.answer) throw new ApiError(res.status, data?.error ?? (res.status === 404 ? 'Ask AI is not deployed yet.' : `The request failed (${res.status}).`))
  return data.answer
}

export function AskAiButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="ask-ai-pill" data-ask-ai onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="sparkles" size={14} /> Ask AI
      </button>
      {open && <AskAiDrawer onClose={() => setOpen(false)} />}
    </>
  )
}

function AskAiDrawer({ onClose }: { onClose: () => void }) {
  const ref = useDismiss(true, onClose, '[data-ask-ai]')
  const [turns, setTurns] = useState<Turn[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Braces: newer browsers return a Promise from scrollIntoView, which must not reach React.
    end.current?.scrollIntoView({ block: 'end' })
  }, [turns, busy])
  const ask = async (question: string) => {
    const text = question.trim()
    if (!text || busy) return
    setBusy(true)
    setError(null)
    setQ('')
    const history = turns
    setTurns([...history, { role: 'user', text }])
    try {
      const answer = await askAi(text, history)
      setTurns((t) => [...t, { role: 'assistant', text: answer }])
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void ask(q)
  }
  return (
    <div className="notif-drawer ask-ai-drawer" ref={ref} role="dialog" aria-label="Ask AI">
      <div className="notif-drawer-head">
        <h2>Ask AI</h2>
        <div className="notif-drawer-actions">
          {turns.length > 0 && (
            <button type="button" className="link-btn small" onClick={() => (setTurns([]), setError(null))}>
              New chat
            </button>
          )}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" size={16} />
          </button>
        </div>
      </div>
      <div className="ask-ai-body">
        {turns.length === 0 && (
          <div className="ask-ai-intro">
            <p className="muted small">Ask about your tasks, deadlines, projects and time. The AI only sees what you can see, and nothing is saved.</p>
            <div className="ask-ai-suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" className="chip" onClick={() => void ask(s)} disabled={busy}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`ask-ai-turn ${t.role}`}>
            {t.text}
          </div>
        ))}
        {busy && <div className="ask-ai-turn assistant muted">Thinking…</div>}
        {error && <p className="form-error">{error}</p>}
        <div ref={end} />
      </div>
      <form className="ask-ai-form" onSubmit={submit}>
        <textarea
          className="input"
          rows={2}
          value={q}
          maxLength={1000}
          autoFocus
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void ask(q)
            }
          }}
          placeholder="Ask anything about your work…"
          aria-label="Your question"
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !q.trim()}>
          <Icon name="send" size={14} /> Ask
        </button>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Automations (all projects)
// ---------------------------------------------------------------------------
export function AutomationsButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="icon-btn" data-automations title="Automations" aria-label="Automations" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="sparkles" />
      </button>
      {open && <AutomationsDrawer onClose={() => setOpen(false)} />}
    </>
  )
}

function AutomationsDrawer({ onClose }: { onClose: () => void }) {
  const ref = useDismiss(true, onClose, '[data-automations]')
  const { showToast } = useApp()
  const navigate = useNavigate()
  const { canManageWork } = usePermissions()
  const rules = useApi(() => extras.allRules(), [])
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })
  const [tab, setTab] = useState<'manage' | 'usage'>('manage')
  const [busy, setBusy] = useState<string | null>(null)
  const byId = new Map((projects.data ?? []).map((p) => [p.id, p]))
  const managed = (projects.data ?? []).filter((p) => !p.archived && canManageWork(p.workspace_id))
  const toggle = async (id: string, enabled: boolean) => {
    const r = rules.data?.find((x) => x.id === id)
    if (!r) return
    setBusy(id)
    try {
      const { run_count: _rc, last_run_at: _lr, ...rest } = r
      void _rc
      void _lr
      await extras.saveRule({ ...rest, enabled })
      showToast(enabled ? 'Automation turned on' : 'Automation paused')
      rules.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(null)
    }
  }
  const list = rules.data ?? []
  const runs = list.reduce((n, r) => n + r.run_count, 0)
  return (
    <div className="notif-drawer" ref={ref} role="dialog" aria-label="Automations">
      <div className="notif-drawer-head">
        <h2>Automations</h2>
        <div className="notif-drawer-actions">
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" size={16} />
          </button>
        </div>
      </div>
      <div className="notif-drawer-tabs" role="tablist">
        {(['manage', 'usage'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ph-tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t === 'manage' ? 'Manage' : 'Usage'}
          </button>
        ))}
      </div>
      <div className="automations-body">
        {rules.data === null ? (
          <EmptyState icon="sparkles" title="Automations aren't set up yet" text="Run database/migrations/017_time_budgets_fields_automations.sql." />
        ) : rules.error && !rules.data ? (
          <ErrorState message={rules.error} onRetry={rules.reload} />
        ) : !rules.data ? (
          <LoadingState label="Loading automations…" />
        ) : tab === 'usage' ? (
          <div className="automations-usage">
            <div className="report-kpis">
              <div className="card report-kpi">
                <span className="report-kpi-value">{list.length}</span>
                <span className="muted small">Automations</span>
              </div>
              <div className="card report-kpi">
                <span className="report-kpi-value">{list.filter((r) => r.enabled).length}</span>
                <span className="muted small">Turned on</span>
              </div>
              <div className="card report-kpi">
                <span className="report-kpi-value">{runs}</span>
                <span className="muted small">Times run</span>
              </div>
            </div>
            <ul className="automation-list">
              {[...list].sort((a, b) => b.run_count - a.run_count).map((r) => (
                <li key={r.id}>
                  <span className="strong">{r.name || TRIGGERS[r.trigger_kind]}</span>
                  <span className="muted small">
                    {byId.get(r.project_id)?.name ?? 'Project'} · ran {r.run_count}× {r.last_run_at ? `· last ${timeAgo(r.last_run_at)}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <p className="muted small">Rules run by themselves when tasks change, e.g. "a task moves to Done → notify the owner". Each project has its own.</p>
            {list.length === 0 ? (
              <EmptyState icon="sparkles" title="No automations yet" text="Open a project → More → Automations to add one." />
            ) : (
              <ul className="automation-list">
                {list.map((r) => {
                  const p = byId.get(r.project_id)
                  const canEdit = !!p && canManageWork(p.workspace_id)
                  return (
                    <li key={r.id}>
                      <div>
                        <span className="strong">{r.name || 'Automation'}</span>
                        <span className="muted small">
                          {TRIGGERS[r.trigger_kind]}
                          {r.trigger_value ? ` ${r.trigger_value}` : ''} → {ACTIONS[r.action_kind]}
                        </span>
                        {p && (
                          <Link to={`/projects/${p.id}?view=automations`} className="small" onClick={onClose}>
                            {p.name}
                          </Link>
                        )}
                      </div>
                      <label className="switch" title={canEdit ? undefined : 'Only managers of this project can change it'}>
                        <input type="checkbox" checked={r.enabled} disabled={!canEdit || busy === r.id} onChange={(e) => void toggle(r.id, e.target.checked)} aria-label={`Turn ${r.name || 'automation'} ${r.enabled ? 'off' : 'on'}`} />
                        <span className="switch-track" />
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
            {managed.length > 0 && (
              <div className="automations-new">
                <span className="muted small">Add one to a project:</span>
                <select
                  className="input input-sm"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      onClose()
                      navigate(`/projects/${e.target.value}?view=automations`)
                    }
                  }}
                  aria-label="Pick a project"
                >
                  <option value="">Pick a project…</option>
                  {managed.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
