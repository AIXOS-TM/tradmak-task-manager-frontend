// Task panel sections for migration 019: tags, followers, reminders, subtasks, dependencies,
// and the "…" menu (duplicate, move / copy to another project, copy link).
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api, errorMessage } from '../lib/api'
import { NEEDS_019, power, reminderPresets, TAG_COLORS, type Tag } from '../lib/power'
import type { Task } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useApp, useCurrentUser } from '../store/useApp'
import { formatShortDate } from '../utils/format'
import Avatar from './Avatar'
import { DueDate } from './Badges'
import Icon from './Icon'
import TaskCheck from './TaskCheck'

/** Closes a popover on outside click / Escape. */
function usePopover(): [boolean, (v: boolean) => void, React.RefObject<HTMLDivElement | null>] {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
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
  return [open, setOpen, ref]
}

export function TagChip({ tag, onRemove }: { tag: Pick<Tag, 'name' | 'color'>; onRemove?: () => void }) {
  return (
    <span className="tag-chip" style={{ ['--tag' as string]: tag.color }}>
      <span className="tag-dot" />
      {tag.name}
      {onRemove && (
        <button type="button" className="tag-x" onClick={onRemove} aria-label={`Remove tag ${tag.name}`}>
          <Icon name="x" size={11} />
        </button>
      )}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export function TaskTagsField({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const { showToast, invalidate } = useApp()
  const mine = useApi(() => power.taskTags([task.id]), [task.id])
  const all = useApi(() => power.tags(task.workspace_id!), [task.workspace_id ?? ''], !!task.workspace_id, { cache: 'tags' })
  const [open, setOpen, ref] = usePopover()
  const [q, setQ] = useState('')
  const current = mine.data?.get(task.id) ?? []
  if (mine.data === null || all.data === null) return <span className="muted small">Not set up yet</span>

  const add = async (tag: Tag) => {
    try {
      await power.addTaskTag(task.id, tag.id)
      mine.reload()
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    }
  }
  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (!q.trim() || !task.workspace_id) return
    try {
      const tag = await power.createTag(task.workspace_id, q)
      all.reload()
      await add(tag)
      setQ('')
    } catch (err) {
      showToast(errorMessage(err), 'error')
    }
  }
  const remove = async (tag: Tag) => {
    try {
      await power.removeTaskTag(task.id, tag.id)
      mine.reload()
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    }
  }
  const options = (all.data ?? []).filter((t) => !current.some((c) => c.id === t.id) && t.name.toLowerCase().includes(q.trim().toLowerCase()))
  const exact = (all.data ?? []).some((t) => t.name.toLowerCase() === q.trim().toLowerCase())

  return (
    <div className="tag-field" ref={ref}>
      {current.map((t) => (
        <TagChip key={t.id} tag={t} onRemove={canEdit ? () => void remove(t) : undefined} />
      ))}
      {current.length === 0 && !canEdit && <span className="muted small">No tags</span>}
      {canEdit && (
        <button type="button" className="link-btn small" onClick={() => setOpen(!open)} aria-expanded={open}>
          <Icon name="plus" size={12} /> Tag
        </button>
      )}
      {open && (
        <div className="dropdown pop-menu tag-menu" role="menu">
          <form onSubmit={(e) => void create(e)}>
            <input className="input input-sm" autoFocus placeholder="Find or create a tag" value={q} onChange={(e) => setQ(e.target.value)} maxLength={40} aria-label="Tag name" />
          </form>
          <div className="pop-scroll">
            {options.map((t) => (
              <button key={t.id} type="button" className="dropdown-item" onClick={() => void add(t)}>
                <TagChip tag={t} />
              </button>
            ))}
            {q.trim() && !exact && (
              <button type="button" className="dropdown-item" onClick={(e) => void create(e as unknown as FormEvent)}>
                <Icon name="plus" size={13} /> Create “{q.trim()}”
              </button>
            )}
            {!q.trim() && options.length === 0 && <p className="muted small pop-empty">No more tags. Type to create one.</p>}
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Followers
// ---------------------------------------------------------------------------

export function FollowersField({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const me = useCurrentUser()
  const { showToast } = useApp()
  const list = useApi(() => power.followers(task.id), [task.id])
  const members = useApi(() => api.users(task.workspace_id), [task.workspace_id ?? ''], !!task.workspace_id && canEdit)
  const [open, setOpen, ref] = usePopover()
  if (list.data === null) return <span className="muted small">Not set up yet</span>
  const following = !!list.data?.some((u) => u.id === me.id)
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn()
      list.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    }
  }
  return (
    <div className="follow-field" ref={ref}>
      {(list.data ?? []).map((u) => (
        <span key={u.id} className="follow-person" title={u.name}>
          <Avatar user={u} size={22} />
          {canEdit && u.id !== me.id && (
            <button type="button" className="tag-x" onClick={() => void run(() => power.unfollow(task.id, u.id))} aria-label={`Remove ${u.name}`}>
              <Icon name="x" size={10} />
            </button>
          )}
        </span>
      ))}
      <button type="button" className={`btn btn-sm ${following ? 'btn-ghost' : 'btn-secondary'}`} onClick={() => void run(() => (following ? power.unfollow(task.id) : power.follow(task.id)))}>
        <Icon name="bell" size={13} /> {following ? 'Following' : 'Follow'}
      </button>
      {canEdit && (
        <button type="button" className="link-btn small" onClick={() => setOpen(!open)}>
          Add
        </button>
      )}
      {open && (
        <div className="dropdown pop-menu" role="menu">
          <div className="pop-scroll">
            {(members.data ?? [])
              .filter((m) => !list.data?.some((u) => u.id === m.id))
              .map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    setOpen(false)
                    void run(() => power.follow(task.id, m.id))
                  }}
                >
                  <Avatar user={m} size={20} /> {m.name}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------

export function ReminderField({ task }: { task: Task }) {
  const { showToast } = useApp()
  const list = useApi(() => power.reminders(task.id), [task.id])
  const [open, setOpen, ref] = usePopover()
  const [custom, setCustom] = useState('')
  if (list.data === null) return <span className="muted small">Not set up yet</span>
  const add = async (at: Date) => {
    if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() - 60_000) {
      showToast('Pick a time in the future', 'error')
      return
    }
    try {
      await power.addReminder(task.id, at)
      setOpen(false)
      setCustom('')
      list.reload()
      showToast(`I'll remind you ${at.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`)
    } catch (err) {
      showToast(errorMessage(err), 'error')
    }
  }
  const pending = (list.data ?? []).filter((r) => !r.sent_at)
  return (
    <div className="reminder-field" ref={ref}>
      {pending.map((r) => (
        <span key={r.id} className="chip chip-sm">
          <Icon name="bell" size={11} /> {new Date(r.remind_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
          <button type="button" className="tag-x" aria-label="Remove reminder" onClick={() => void power.deleteReminder(r.id).then(list.reload, (e) => showToast(errorMessage(e), 'error'))}>
            <Icon name="x" size={10} />
          </button>
        </span>
      ))}
      <button type="button" className="link-btn small" onClick={() => setOpen(!open)}>
        <Icon name="plus" size={12} /> Remind me
      </button>
      {open && (
        <div className="dropdown pop-menu" role="menu">
          {reminderPresets(task.due_date).map((p) => (
            <button key={p.label} type="button" className="dropdown-item" onClick={() => void add(p.at)}>
              {p.label}
            </button>
          ))}
          <form
            className="pop-custom"
            onSubmit={(e) => {
              e.preventDefault()
              void add(new Date(custom))
            }}
          >
            <input className="input input-sm" type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Custom reminder time" />
            <button type="submit" className="btn btn-primary btn-sm" disabled={!custom}>
              Set
            </button>
          </form>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Subtasks
// ---------------------------------------------------------------------------

export function SubtasksSection({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const { openTask, showToast, invalidate } = useApp()
  const subs = useApi(() => power.subtasks(task.id), [task.id])
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  if (task.source === 'personal' || task.parent_task_id) return null
  const done = (subs.data ?? []).filter((s) => s.status === 'done').length
  const add = async (e: FormEvent) => {
    e.preventDefault()
    const lines = title.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length) return
    setBusy(true)
    try {
      for (const l of lines) await power.addSubtask(task, l, task.assignee_id)
      setTitle('')
      subs.reload()
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel-section">
      <h3>
        Subtasks {!!subs.data?.length && <span className="count-pill">{done}/{subs.data.length}</span>}
      </h3>
      {subs.data === null ? (
        <p className="muted small">{NEEDS_019}</p>
      ) : (
        <>
          {!!subs.data?.length && (
            <div className="progress subtask-progress">
              <span style={{ width: `${Math.round((done / subs.data.length) * 100)}%` }} />
            </div>
          )}
          <ul className="subtask-list">
            {(subs.data ?? []).map((s) => (
              <li key={s.id} className={s.status === 'done' ? 'is-done' : ''}>
                <TaskCheck task={s} onChanged={() => subs.reload()} />
                <button type="button" className="link-cell" onClick={() => openTask(s.id)}>
                  {s.title}
                </button>
                {s.due_date && <DueDate date={s.due_date} done={s.status === 'done'} />}
                <Avatar user={s.assignee} size={20} />
              </li>
            ))}
          </ul>
          {canEdit && (
            <form className="subtask-add" onSubmit={(e) => void add(e)}>
              <input className="input input-sm" placeholder="Add a subtask (paste several lines to add many)" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} aria-label="New subtask" />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !title.trim()}>
                {busy ? 'Adding…' : 'Add'}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

export function DependenciesSection({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const { openTask, showToast, invalidate } = useApp()
  const deps = useApi(() => power.dependencies([task.id]), [task.id])
  const projectTasks = useApi(() => api.projectTasks(task.project_id!), [task.project_id ?? ''], !!task.project_id, { cache: 'project-tasks' })
  const [pick, setPick] = useState('')
  const byId = useMemo(() => new Map((projectTasks.data ?? []).map((t) => [t.id, t])), [projectTasks.data])
  if (!task.project_id || task.parent_task_id) return null
  if (deps.data === null) return null
  const waitsOn = (deps.data ?? []).filter((d) => d.task_id === task.id).map((d) => byId.get(d.depends_on_id)).filter((t): t is Task => !!t)
  const blocks = (deps.data ?? []).filter((d) => d.depends_on_id === task.id).map((d) => byId.get(d.task_id)).filter((t): t is Task => !!t)
  const blocked = waitsOn.some((t) => t.status !== 'done')
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn()
      deps.reload()
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    }
  }
  const row = (t: Task, remove?: () => void): ReactNode => (
    <li key={t.id} className={t.status === 'done' ? 'is-done' : ''}>
      <Icon name={t.status === 'done' ? 'checkCircle' : 'clock'} size={14} />
      <button type="button" className="link-cell" onClick={() => openTask(t.id)}>
        {t.title}
      </button>
      {t.due_date && <span className="muted small">{formatShortDate(`${t.due_date}T00:00`)}</span>}
      {remove && canEdit && (
        <button type="button" className="tag-x" onClick={remove} aria-label={`Remove ${t.title}`}>
          <Icon name="x" size={11} />
        </button>
      )}
    </li>
  )
  const candidates = (projectTasks.data ?? []).filter((t) => t.id !== task.id && !waitsOn.some((w) => w.id === t.id))
  return (
    <section className="panel-section">
      <h3>
        Dependencies {blocked && <span className="chip chip-sm chip-warn">Blocked</span>}
      </h3>
      {waitsOn.length === 0 && blocks.length === 0 && <p className="muted small">This task doesn’t wait on anything.</p>}
      {waitsOn.length > 0 && (
        <>
          <p className="small strong">Waits on</p>
          <ul className="dep-list">{waitsOn.map((t) => row(t, () => void run(() => power.removeDependency(task.id, t.id))))}</ul>
        </>
      )}
      {blocks.length > 0 && (
        <>
          <p className="small strong">Blocks</p>
          <ul className="dep-list">{blocks.map((t) => row(t))}</ul>
        </>
      )}
      {canEdit && (
        <div className="subtask-add">
          <select className="input input-sm" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Task this one waits on">
            <option value="">This task waits on…</option>
            {candidates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!pick}
            onClick={() =>
              void run(async () => {
                await power.addDependency(task.id, pick)
                setPick('')
              })
            }
          >
            Add
          </button>
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// "…" menu: duplicate, move / copy, copy link
// ---------------------------------------------------------------------------

export function TaskMoreMenu({ task, canEdit, onDone }: { task: Task; canEdit: boolean; onDone: (newTaskId?: string) => void }) {
  const { showToast, invalidate } = useApp()
  const [open, setOpen, ref] = usePopover()
  const [moving, setMoving] = useState<'move' | 'copy' | null>(null)
  const [busy, setBusy] = useState(false)
  if (task.source === 'personal') return null
  const duplicate = async () => {
    setOpen(false)
    setBusy(true)
    try {
      const copy = await power.copyTask(task, task.project_id!, task.list_id!, { titlePrefix: 'Copy of ' })
      invalidate()
      showToast('Task duplicated')
      onDone(copy.id)
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  const copyLink = async () => {
    setOpen(false)
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/dashboard?task=${task.id}`)
      showToast('Link copied')
    } catch {
      showToast('Could not copy the link', 'error')
    }
  }
  return (
    <div className="more-wrap" ref={ref}>
      <button type="button" className="icon-btn" onClick={() => setOpen(!open)} aria-label="More task actions" aria-expanded={open} disabled={busy}>
        <Icon name="more" />
      </button>
      {open && (
        <div className="dropdown pop-menu pop-right" role="menu">
          <button type="button" className="dropdown-item" onClick={() => void copyLink()}>
            <Icon name="paperclip" size={14} /> Copy link
          </button>
          {!task.parent_task_id && (
            <button type="button" className="dropdown-item" onClick={() => void duplicate()}>
              <Icon name="layers" size={14} /> Duplicate
            </button>
          )}
          {!task.parent_task_id && (
            <button type="button" className="dropdown-item" onClick={() => (setOpen(false), setMoving('copy'))}>
              <Icon name="file" size={14} /> Copy to another project…
            </button>
          )}
          {canEdit && !task.parent_task_id && (
            <button type="button" className="dropdown-item" onClick={() => (setOpen(false), setMoving('move'))}>
              <Icon name="arrowRight" size={14} /> Move to…
            </button>
          )}
          <button type="button" className="dropdown-item" onClick={() => (setOpen(false), window.print())}>
            <Icon name="download" size={14} /> Print / save as PDF
          </button>
        </div>
      )}
      {moving && <MoveTaskModal task={task} mode={moving} onClose={() => setMoving(null)} onDone={(id) => (setMoving(null), onDone(id))} />}
    </div>
  )
}

function MoveTaskModal({ task, mode, onClose, onDone }: { task: Task; mode: 'move' | 'copy'; onClose: () => void; onDone: (id?: string) => void }) {
  const { showToast, invalidate } = useApp()
  const projects = useApi(() => api.projects(), [])
  const [projectId, setProjectId] = useState(task.project_id ?? '')
  const lists = useApi(() => api.projectLists(projectId), [projectId], !!projectId)
  const [listId, setListId] = useState('')
  const [withSubs, setWithSubs] = useState(true)
  const [saving, setSaving] = useState(false)
  const effectiveList = listId && lists.data?.some((l) => l.id === listId) ? listId : (lists.data?.[0]?.id ?? '')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!projectId || !effectiveList) return
    setSaving(true)
    try {
      if (mode === 'move') {
        await power.moveTask(task, projectId, effectiveList)
        showToast('Task moved')
        invalidate()
        onDone()
      } else {
        const copy = await power.copyTask(task, projectId, effectiveList, { withSubtasks: withSubs })
        showToast('Task copied')
        invalidate()
        onDone(copy.id)
      }
    } catch (err) {
      showToast(errorMessage(err), 'error')
      setSaving(false)
    }
  }
  return (
    <>
      <div className="modal-backdrop" onClick={() => !saving && onClose()} />
      <form className="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="move-title" onSubmit={(e) => void submit(e)}>
        <header className="modal-header">
          <h2 id="move-title">{mode === 'move' ? 'Move task' : 'Copy task'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" disabled={saving}>
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">
          <p className="muted small">“{task.title}”{mode === 'move' ? ' and its subtasks move together. A milestone from the old project is cleared.' : ''}</p>
          <label className="field">
            <span>Project</span>
            <select className="input" value={projectId} onChange={(e) => (setProjectId(e.target.value), setListId(''))}>
              {(projects.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>List</span>
            <select className="input" value={effectiveList} onChange={(e) => setListId(e.target.value)} disabled={!lists.data}>
              {(lists.data ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          {mode === 'copy' && (
            <label className="check-row">
              <input type="checkbox" checked={withSubs} onChange={(e) => setWithSubs(e.target.checked)} /> Copy its subtasks too
            </label>
          )}
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || !effectiveList || (mode === 'move' && projectId === task.project_id && effectiveList === task.list_id)}>
            {saving ? 'Saving…' : mode === 'move' ? 'Move' : 'Copy'}
          </button>
        </footer>
      </form>
    </>
  )
}

/** Small colour picker used by the tag manager. */
export function ColorDots({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <span className="color-dots">
      {TAG_COLORS.map((c) => (
        <button key={c} type="button" className={`color-dot ${c === value ? 'is-on' : ''}`} style={{ background: c }} onClick={() => onChange(c)} aria-label={`Colour ${c}`} />
      ))}
    </span>
  )
}
