// "Quick add": one button for everything you can create — a task in any project, a personal to-do,
// a milestone, a project, a meeting or a chat message. Managers see the manager-only options.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import { usePermissions } from '../lib/permissions'
import type { Project } from '../lib/types'
import { useApi } from '../lib/useApi'
import { workItems } from '../lib/workItems'
import { NewProjectModal } from '../pages/Projects'
import { useApp } from '../store/useApp'
import AddPersonalTaskModal from './AddPersonalTaskModal'
import Icon, { type IconName } from './Icon'
import NewTaskModal from './NewTaskModal'
import { LogTimeModal } from './TimeTracking'

type Kind = 'task' | 'personal' | 'milestone' | 'project' | 'time'

export default function QuickAdd({ onNavigate }: { onNavigate?: () => void }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<Kind | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const { openTask } = useApp()
  const { projectWorkspaces } = usePermissions()
  const manager = projectWorkspaces.length > 0

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const items: { id: string; icon: IconName; label: string; hint: string; key: string; run: () => void; show: boolean }[] = [
    { id: 'task', icon: 'tasks', label: 'Task', hint: 'In a project, for you or a teammate', key: 'T', run: () => setKind('task'), show: true },
    { id: 'personal', icon: 'lock', label: 'Personal to-do', hint: 'Only you can see it', key: 'D', run: () => setKind('personal'), show: true },
    { id: 'time', icon: 'clock', label: 'Log time', hint: 'Hours you worked on something', key: 'L', run: () => setKind('time'), show: true },
    { id: 'milestone', icon: 'flag', label: 'Milestone', hint: 'A big checkpoint in a project', key: 'M', run: () => setKind('milestone'), show: manager },
    { id: 'project', icon: 'folder', label: 'Project', hint: 'Start something new with your team', key: 'P', run: () => setKind('project'), show: manager },
    { id: 'meeting', icon: 'mic', label: 'Meeting', hint: 'Turn a transcript into tasks', key: 'E', run: () => navigate('/meetings/new'), show: manager },
    { id: 'message', icon: 'message', label: 'Message', hint: 'Write to your team in Chat', key: 'N', run: () => navigate('/chat'), show: true },
  ]
  const pick = (i: (typeof items)[number]) => {
    setOpen(false)
    if (i.id === 'meeting' || i.id === 'message') onNavigate?.()
    i.run()
  }
  // While the menu is open, its letter keys pick an item (T, D, L, M, P, E, N), like Teamwork.
  const pickRef = useRef(pick)
  pickRef.current = pick
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const hit = items.find((i) => i.show && i.key === e.key.toUpperCase())
      if (hit) {
        e.preventDefault()
        pickRef.current(hit)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, manager]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="quick-add" ref={ref}>
      <button type="button" className="btn btn-primary quick-add-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" data-tour="quick-add">
        <Icon name="plus" size={16} /> <span className="quick-label">Quick add</span>
      </button>
      {open && (
        <div className="dropdown quick-add-menu" role="menu">
          {items
            .filter((i) => i.show)
            .map((i) => (
              <button
                key={i.id}
                type="button"
                role="menuitem"
                className="dropdown-item"
                onClick={() => pick(i)}
              >
                <Icon name={i.icon} size={16} />
                <span>
                  <strong>{i.label}</strong>
                  <span className="muted small">{i.hint}</span>
                </span>
                <kbd className="key-chip">{i.key}</kbd>
              </button>
            ))}
        </div>
      )}
      {kind === 'task' && <ProjectTaskFlow onClose={() => setKind(null)} />}
      {kind === 'personal' && (
        <AddPersonalTaskModal
          onClose={() => setKind(null)}
          onAdded={(id) => {
            setKind(null)
            openTask(id)
          }}
        />
      )}
      {kind === 'milestone' && <QuickMilestoneModal onClose={() => setKind(null)} />}
      {kind === 'project' && <NewProjectModal onClose={() => setKind(null)} />}
      {kind === 'time' && <LogTimeModal onClose={() => setKind(null)} />}
    </div>
  )
}

/** Pick the project first, then the normal "New task" form for it. */
function ProjectTaskFlow({ onClose }: { onClose: () => void }) {
  const [project, setProject] = useState<Project | null>(null)
  const lists = useApi(() => api.projectLists(project!.id), [project?.id ?? ''], !!project)
  if (project && lists.data) return <NewTaskModal project={project} lists={lists.data} onClose={onClose} />
  return <ProjectPicker title="New task" subtitle="Which project is it for?" onPick={setProject} onClose={onClose} busy={!!project && !lists.error} error={lists.error} />
}

function ProjectPicker({
  title,
  subtitle,
  onPick,
  onClose,
  busy,
  error,
  managedOnly = false,
}: {
  title: string
  subtitle: string
  onPick: (p: Project) => void
  onClose: () => void
  busy?: boolean
  error?: string | null
  managedOnly?: boolean
}) {
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })
  const { canManageWork } = usePermissions()
  const [q, setQ] = useState('')
  const list = (projects.data ?? [])
    .filter((p) => !p.archived && (!managedOnly || canManageWork(p.workspace_id)))
    .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      <div className="modal-backdrop" onClick={onClose} />
      <div className="modal picker-modal" role="dialog" aria-modal="true" aria-labelledby="picker-title">
        <header className="modal-header">
          <div>
            <h2 id="picker-title">{title}</h2>
            <p className="muted small">{subtitle}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">
          {error && <p className="form-error">{error}</p>}
          <input className="input" autoFocus placeholder="Search projects…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
          <div className="picker-list" role="listbox" aria-label="Projects">
            {!projects.data ? (
              <p className="muted small">Loading projects…</p>
            ) : list.length === 0 ? (
              <p className="muted small">No projects{q ? ` match “${q}”` : ''}.</p>
            ) : (
              list.map((p) => (
                <button key={p.id} type="button" role="option" aria-selected={false} className="picker-item" onClick={() => onPick(p)} disabled={busy}>
                  <span className="dot" style={{ background: p.color }} />
                  <span className="truncate">{p.name}</span>
                  {p.client && <span className="muted small truncate">{p.client.name}</span>}
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  )
}

function QuickMilestoneModal({ onClose }: { onClose: () => void }) {
  const [project, setProject] = useState<Project | null>(null)
  if (!project) return <ProjectPicker title="New milestone" subtitle="Which project is it in?" onPick={setProject} onClose={onClose} managedOnly />
  return <MilestoneForm projectId={project.id} projectName={project.name} onClose={onClose} />
}

/** Add or edit a milestone. Used by Quick add and the project's Milestones tab. */
export function MilestoneForm({
  projectId,
  projectName,
  existing,
  onClose,
  onSaved,
}: {
  projectId: string
  projectName?: string
  existing?: { id: string; title: string; description: string; due_date: string | null }
  onClose: () => void
  onSaved?: () => void
}) {
  const { showToast, invalidate } = useApp()
  const navigate = useNavigate()
  const [title, setTitle] = useState(existing?.title ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [due, setDue] = useState(existing?.due_date ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    setSaving(true)
    setError(null)
    try {
      if (existing) await workItems.updateMilestone(existing.id, { title, description, due_date: due || null })
      else await workItems.createMilestone(projectId, { title, description, due_date: due || null })
      showToast(existing ? 'Milestone saved' : `Milestone "${title.trim()}" added`)
      invalidate()
      onSaved?.()
      if (!existing && !onSaved) navigate(`/projects/${projectId}?view=milestones`)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <>
      <div className="modal-backdrop" onClick={() => !saving && onClose()} />
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="ms-title" onSubmit={submit}>
        <header className="modal-header">
          <div>
            <h2 id="ms-title">{existing ? 'Edit milestone' : 'New milestone'}</h2>
            {projectName && <p className="muted small">In {projectName}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" disabled={saving}>
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">
          {error && <p className="form-error">{error}</p>}
          <label className="field">
            <span>Title</span>
            <input id="ms-name" className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Beta launch" maxLength={200} required />
          </label>
          <label className="field">
            <span>Due date</span>
            <input id="ms-due" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label className="field">
            <span>Description (optional)</span>
            <textarea className="input textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What has to be true when this is done?" maxLength={5000} />
          </label>
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || !title.trim()}>
            {saving ? 'Saving…' : existing ? 'Save' : 'Add milestone'}
          </button>
        </footer>
      </form>
    </>
  )
}
