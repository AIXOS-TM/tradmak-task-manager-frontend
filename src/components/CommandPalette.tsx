// Ctrl+K (⌘K on Mac) search: pages, projects, people and tasks in one box. Arrow keys + Enter.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { usePermissions } from '../lib/permissions'
import { OPEN_SEARCH } from '../lib/search'
import { useApi } from '../lib/useApi'
import { workItems } from '../lib/workItems'
import { useApp, useAuth } from '../store/useApp'
import Avatar from './Avatar'
import Icon, { type IconName } from './Icon'

interface Hit {
  key: string
  group: 'Pages' | 'Projects' | 'People' | 'Tasks'
  label: string
  sub?: string
  icon?: IconName
  color?: string
  person?: { id: string; name: string; avatar_color: string }
  run: () => void
}

export default function CommandPalette() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    const show = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_SEARCH, show)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_SEARCH, show)
    }
  }, [])
  return open ? <Palette onClose={() => setOpen(false)} /> : null
}

function Palette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { openTask } = useApp()
  const { workspaces } = useAuth()
  const { projectWorkspaces } = usePermissions()
  const admin = workspaces.some((w) => w.member_role === 'owner' || w.member_role === 'admin')
  const manager = projectWorkspaces.length > 0
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })
  const people = useApi(() => api.users(), [], true, { cache: 'people-all' })
  const tasks = useApi(() => workItems.searchTasks(debounced), [debounced], debounced.trim().length >= 2)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 220)
    return () => clearTimeout(t)
  }, [q])

  const go = (to: string) => () => navigate(to)
  const hits = useMemo<Hit[]>(() => {
    const s = q.trim().toLowerCase()
    const match = (...texts: (string | null | undefined)[]) => !s || texts.some((t) => t?.toLowerCase().includes(s))
    const pages: Hit[] = (
      [
        ['My work', '/dashboard', 'tasks'],
        ['All tasks', '/tasks', 'list'],
        ['Projects', '/projects', 'folder'],
        ['Meetings', '/meetings', 'mic'],
        ['Chat', '/chat', 'message'],
        ['People', '/people', 'users'],
        ['Resources', '/resources', 'barChart'],
        ...(manager ? [['Clients', '/clients', 'briefcase'] as const] : []),
        ...(admin ? [['Admin', '/admin', 'shield'] as const] : []),
        ['Settings', '/settings', 'settings'],
      ] as const
    )
      .filter(([label]) => match(label))
      .map(([label, to, icon]) => ({ key: `page:${to}`, group: 'Pages', label, icon, run: go(to) }))
    const projectHits: Hit[] = (projects.data ?? [])
      .filter((p) => !p.archived && match(p.name, p.client?.name))
      .slice(0, s ? 8 : 5)
      .map((p) => ({ key: `project:${p.id}`, group: 'Projects', label: p.name, sub: p.client?.name, color: p.color, run: go(`/projects/${p.id}`) }))
    const seen = new Set<string>()
    const peopleHits: Hit[] = s
      ? (people.data ?? [])
          .filter((m) => m.status !== 'deactivated' && !seen.has(m.id) && seen.add(m.id) && match(m.name, m.email, m.role))
          .slice(0, 6)
          .map((m) => ({ key: `person:${m.id}`, group: 'People', label: m.name, sub: m.role || m.email, person: m, run: go(`/people?person=${m.id}`) }))
      : []
    const taskHits: Hit[] =
      s.length >= 2
        ? (tasks.data ?? []).map((t) => ({
            key: `task:${t.id}`,
            group: 'Tasks',
            label: t.title,
            sub: t.project?.name ?? 'Personal',
            icon: t.status === 'done' ? 'checkCircle' : 'tasks',
            color: t.project?.color,
            run: () => openTask(t.id),
          }))
        : []
    return [...taskHits, ...projectHits, ...peopleHits, ...pages]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, projects.data, people.data, tasks.data, manager, admin])

  useEffect(() => {
    setActive(0)
  }, [q])
  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const choose = (h: Hit | undefined) => {
    if (!h) return
    onClose()
    h.run()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(hits.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(hits[active])
    } else if (e.key === 'Escape') {
      onClose()
    }
  }

  const searchingTasks = q.trim().length >= 2 && (debounced !== q || tasks.loading)
  let lastGroup = ''
  return (
    <>
      <div className="modal-backdrop palette-backdrop" onClick={onClose} />
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search">
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search tasks, projects, people, pages…"
            aria-label="Search"
            aria-controls="palette-list"
            aria-activedescendant={hits[active] ? `pal-${active}` : undefined}
            role="combobox"
            aria-expanded="true"
          />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list" id="palette-list" role="listbox" ref={listRef}>
          {hits.length === 0 && !searchingTasks && <div className="palette-empty">Nothing found for “{q}”.</div>}
          {hits.map((h, i) => {
            const header = h.group !== lastGroup ? h.group : null
            lastGroup = h.group
            return (
              <div key={h.key}>
                {header && <div className="palette-group">{header}</div>}
                <button
                  type="button"
                  id={`pal-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-active={i === active}
                  className={`palette-item ${i === active ? 'active' : ''}`}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(h)}
                >
                  {h.person ? (
                    <Avatar user={h.person} size={22} />
                  ) : h.color && !h.icon ? (
                    <span className="palette-dot" style={{ background: h.color }} />
                  ) : (
                    <Icon name={h.icon ?? 'folder'} size={16} style={h.color ? { color: h.color } : undefined} />
                  )}
                  <span className="truncate">{h.label}</span>
                  {h.sub && <span className="palette-sub truncate">{h.sub}</span>}
                  {i === active && <Icon name="arrowRight" size={14} className="palette-enter" />}
                </button>
              </div>
            )
          })}
          {searchingTasks && <div className="palette-empty">Searching tasks…</div>}
        </div>
        <div className="palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> to move
          </span>
          <span>
            <kbd>Enter</kbd> to open
          </span>
          <span>
            <kbd>Ctrl</kbd> <kbd>K</kbd> anywhere
          </span>
        </div>
      </div>
    </>
  )
}
