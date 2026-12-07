// Teamwork-style drawers that open next to the sidebar:
//  - "projects": Jump to a project (Recent / Starred / All, search)  — Projects ">|" button or the S key
//  - "recent":   Recently opened projects and tasks                   — Sidebar → Recent
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Project } from '../lib/types'
import { useStars } from '../lib/useStars'
import { RECENT_CHANGED, recentProjectIds, recentTasks } from '../lib/workItems'
import { useApp, useCurrentUser } from '../store/useApp'
import { timeAgo } from '../utils/format'
import Icon from './Icon'

export type JumpMode = 'projects' | 'recent'
type Tab = 'recent' | 'starred' | 'all'

export default function JumpDrawer({ mode, projects, onClose }: { mode: JumpMode; projects: Project[] | undefined; onClose: () => void }) {
  const me = useCurrentUser()
  const { openTask } = useApp()
  const navigate = useNavigate()
  const stars = useStars()
  const [tab, setTab] = useState<Tab>('recent')
  const [q, setQ] = useState('')
  const [tick, setTick] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (ref.current && !ref.current.contains(t) && !t.closest('[data-jump-toggle]')) onClose()
    }
    const onRecent = () => setTick((n) => n + 1)
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    window.addEventListener(RECENT_CHANGED, onRecent)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener(RECENT_CHANGED, onRecent)
    }
  }, [onClose])

  const all = useMemo(() => (projects ?? []).filter((p) => !p.archived), [projects])
  const byId = useMemo(() => new Map(all.map((p) => [p.id, p])), [all])
  const recentIds = useMemo(() => recentProjectIds(me.id), [me.id, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  const tasks = useMemo(() => recentTasks(me.id), [me.id, tick]) // eslint-disable-line react-hooks/exhaustive-deps

  const needle = q.trim().toLowerCase()
  const match = (s: string | null | undefined) => !needle || (s ?? '').toLowerCase().includes(needle)

  const list: Project[] =
    tab === 'recent'
      ? recentIds.map((id) => byId.get(id)).filter((p): p is Project => !!p)
      : tab === 'starred'
        ? (stars.data ?? []).map((id) => byId.get(id)).filter((p): p is Project => !!p)
        : [...all].sort((a, b) => a.name.localeCompare(b.name))
  const shown = list.filter((p) => match(p.name) || match(p.client?.name))

  const go = (to: string) => {
    onClose()
    navigate(to)
  }

  const projectRow = (p: Project) => (
    <button key={p.id} type="button" className="jump-item" onClick={() => go(`/projects/${p.id}`)}>
      <span className="jump-dot" style={{ background: p.color }}>
        {p.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="jump-text">
        <span className="truncate">{p.name}</span>
        {p.client && <span className="muted small truncate">{p.client.name}</span>}
      </span>
      {(stars.data ?? []).includes(p.id) && <Icon name="star" size={13} className="jump-star" />}
    </button>
  )

  return (
    <div className="jump-drawer" ref={ref} role="dialog" aria-label={mode === 'projects' ? 'Jump to a project' : 'Recent'}>
      <div className="jump-head">
        <h2>{mode === 'projects' ? 'Projects' : 'Recent'}</h2>
        <div className="jump-head-actions">
          {mode === 'projects' && (
            <Link to="/projects?new=1" className="icon-btn" title="New project" aria-label="New project" onClick={onClose}>
              <Icon name="plus" size={16} />
            </Link>
          )}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" size={16} />
          </button>
        </div>
      </div>
      <label className="jump-search">
        <Icon name="search" size={15} />
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === 'projects' ? 'Search projects' : 'Search recent items'} aria-label="Search" />
      </label>

      {mode === 'projects' ? (
        <>
          <div className="jump-tabs" role="tablist">
            {(['recent', 'starred', 'all'] as Tab[]).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ph-tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
                {t === 'recent' ? 'Recent' : t === 'starred' ? 'Starred' : 'All'}
              </button>
            ))}
          </div>
          <div className="jump-list">
            {shown.length ? (
              shown.map(projectRow)
            ) : (
              <p className="muted small jump-empty">
                {!projects ? 'Loading…' : needle ? 'No projects match.' : tab === 'recent' ? 'Projects you open show up here.' : tab === 'starred' ? 'Star a project to keep it here.' : 'No projects yet.'}
              </p>
            )}
          </div>
          <div className="jump-foot">
            <Link to="/projects" onClick={onClose}>
              See all projects <Icon name="chevronRight" size={13} />
            </Link>
            <Link to="/templates" onClick={onClose}>
              Project templates <Icon name="chevronRight" size={13} />
            </Link>
          </div>
        </>
      ) : (
        <div className="jump-list">
          <div className="jump-section">Projects</div>
          {recentIds
            .map((id) => byId.get(id))
            .filter((p): p is Project => !!p && (match(p.name) || match(p.client?.name)))
            .map(projectRow)}
          {recentIds.length === 0 && <p className="muted small jump-empty">No projects opened yet.</p>}
          <div className="jump-section">Tasks</div>
          {tasks
            .filter((t) => match(t.title) || match(t.project))
            .map((t) => (
              <button
                key={t.id}
                type="button"
                className="jump-item"
                onClick={() => {
                  onClose()
                  openTask(t.id)
                }}
              >
                <span className="jump-task-icon" style={{ color: t.color ?? undefined }}>
                  <Icon name="checkCircle" size={16} />
                </span>
                <span className="jump-text">
                  <span className="truncate">{t.title}</span>
                  <span className="muted small truncate">
                    {t.project ? `${t.project} · ` : ''}
                    {timeAgo(t.at)}
                  </span>
                </span>
              </button>
            ))}
          {tasks.length === 0 && <p className="muted small jump-empty">No tasks opened yet.</p>}
        </div>
      )}
    </div>
  )
}
