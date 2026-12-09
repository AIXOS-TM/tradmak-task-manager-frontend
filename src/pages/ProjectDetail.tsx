import { useEffect, useState, type DragEvent, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Avatar, { AvatarStack } from '../components/Avatar'
import { DueDate, PriorityBadge, ProjectStatusBadge, StatusBadge } from '../components/Badges'
import Icon, { type IconName } from '../components/Icon'
import { ProjectAutomations, ProjectFields, ProjectFiles, ProjectFinance, ProjectOverview, ProjectTime } from '../components/ProjectTabs'
import Timeline from '../components/Timeline'
import { SaveTemplateModal } from '../components/Templates'
import MilestonesView from '../components/MilestonesView'
import { ProjectMessages, ProjectPeople } from '../components/ProjectMessages'
import NewTaskModal from '../components/NewTaskModal'
import { MilestoneForm } from '../components/QuickAdd'
import StarButton from '../components/StarButton'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import TaskCheck from '../components/TaskCheck'
import TaskTable from '../components/TaskTable'
import { api, errorMessage } from '../lib/api'
import { usePermissions } from '../lib/permissions'
import type { Project, Task, TaskList, TaskStatus } from '../lib/types'
import { useStars } from '../lib/useStars'
import { useApi, type ApiState } from '../lib/useApi'
import { rememberProject, workItems } from '../lib/workItems'
import { extras } from '../lib/extras'
import { useApp, useCurrentUser } from '../store/useApp'
import { daysUntil, formatDue } from '../utils/format'
import { STATUS_LABELS, STATUS_ORDER, byStatusThenDue } from '../utils/labels'
import '../styles/projects.css'
import '../styles/project-detail.css'
import '../styles/work-items.css'
import '../styles/extras.css'

type View = 'overview' | 'list' | 'board' | 'table' | 'timeline' | 'milestones' | 'time' | 'files' | 'finance' | 'automations' | 'fields' | 'messages' | 'people'
const VIEWS: { id: View; label: string; icon: IconName; more?: boolean }[] = [
  { id: 'overview', label: 'Overview', icon: 'barChart' },
  { id: 'list', label: 'List', icon: 'list' },
  { id: 'board', label: 'Board', icon: 'board' },
  { id: 'table', label: 'Table', icon: 'table' },
  { id: 'timeline', label: 'Timeline', icon: 'timeline' },
  { id: 'milestones', label: 'Milestones', icon: 'flag' },
  { id: 'messages', label: 'Messages', icon: 'message', more: true },
  { id: 'files', label: 'Files', icon: 'paperclip', more: true },
  { id: 'people', label: 'People', icon: 'users', more: true },
  { id: 'time', label: 'Time', icon: 'clock', more: true },
  { id: 'finance', label: 'Finance', icon: 'briefcase', more: true },
  { id: 'automations', label: 'Automations', icon: 'sparkles', more: true },
  { id: 'fields', label: 'Fields', icon: 'settings', more: true },
]

export default function ProjectDetail() {
  const { projectId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const project = useApi(() => api.project(projectId), [projectId], true, { cache: 'project', persist: true })
  const lists = useApi(() => api.projectLists(projectId), [projectId], true, { cache: 'project-lists', persist: true })
  const tasks = useApi(() => api.projectTasks(projectId), [projectId], true, { cache: 'project-tasks', persist: true })
  const milestones = useApi(() => workItems.milestones(projectId), [projectId], true, { cache: 'milestones' })
  const stars = useStars()
  const currentUser = useCurrentUser()
  const { canManageMembers, canManageWork } = usePermissions()
  const [showNewMilestone, setShowNewMilestone] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [savingTemplate, setSavingTemplate] = useState(false)
  const fields = useApi(() => extras.fields(projectId), [projectId], true, { cache: 'fields' })
  const taskIds = (tasks.data ?? []).map((t) => t.id).join(',')
  const fieldValues = useApi(() => extras.fieldValues(taskIds ? taskIds.split(',') : []), [taskIds], !!fields.data?.length)
  // Shown under "Recent" in the sidebar.
  useEffect(() => {
    if (projectId) rememberProject(currentUser.id, projectId)
  }, [projectId, currentUser.id])
  const { showToast, invalidate } = useApp()
  const navigate = useNavigate()
  const [showNewTask, setShowNewTask] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const view: View = VIEWS.some((v) => v.id === params.get('view')) ? (params.get('view') as View) : 'list'

  const deleteProject = async () => {
    if (!project.data) return
    if (!window.confirm(`Delete "${project.data.name}" and all of its tasks? This can't be undone.`)) return
    setDeleting(true)
    try {
      await api.deleteProject(project.data.id)
      showToast(`Project "${project.data.name}" deleted`)
      invalidate()
      navigate('/projects')
    } catch (err) {
      showToast(errorMessage(err), 'error')
      setDeleting(false)
    }
  }

  if (project.error && !project.data) {
    const notFound = project.error.toLowerCase().includes('not found')
    return (
      <div className="page">
        <Link to="/projects" className="back-link">
          <Icon name="chevronLeft" size={16} /> All projects
        </Link>
        <div className="card">
          {notFound ? (
            <EmptyState icon="folder" title="Project not found" text="It may have been deleted, or you don't have access to it." />
          ) : (
            <ErrorState message={project.error} onRetry={project.reload} />
          )}
        </div>
      </div>
    )
  }

  if (!project.data) {
    return (
      <div className="page">
        <div className="card">
          <LoadingState label="Loading project…" />
        </div>
      </div>
    )
  }

  const p = project.data
  const projectTasks = tasks.data ?? []
  const doneCount = projectTasks.filter((t) => t.status === 'done').length
  const total = tasks.data ? projectTasks.length : p.task_count
  const done = tasks.data ? doneCount : p.done_count
  const pct = total ? Math.round((done / total) * 100) : 0
  const overdue = projectTasks.filter((t) => t.status !== 'done' && t.due_date && daysUntil(t.due_date) < 0).length
  const owner = p.members.find((m) => m.id === p.owner_id)

  return (
    <div className="page">
      <nav className="crumbs small" aria-label="Breadcrumb">
        <Link to="/home">
          <Icon name="home" size={13} /> Home
        </Link>
        <Icon name="chevronRight" size={12} />
        <Link to="/projects">Projects</Link>
        <Icon name="chevronRight" size={12} />
        <span aria-current="page">{p.name}</span>
      </nav>

      <div className="project-hero flat">
        <div className="project-hero-main">
          <span className="project-icon lg round" style={{ background: p.color, color: '#fff' }}>
            <Icon name="folder" size={18} />
          </span>
          <div>
            <div className="project-hero-title">
              <h1>{p.name}</h1>
              <StarButton projectId={p.id} name={p.name} starredIds={stars.data} />
              <ProjectStatusBadge status={p.status} />
              {canManageMembers(p.workspace_id) && (
                <button type="button" className="link-btn link-danger small hero-delete" onClick={() => void deleteProject()} disabled={deleting}>
                  {deleting ? 'Deleting…' : 'Delete project'}
                </button>
              )}
            </div>
            {p.description && <p className="muted">{p.description}</p>}
          </div>
        </div>
        <div className="project-hero-stats">
          <div>
            <span className="muted small">Owner</span>
            <span className="with-avatar">
              <Avatar user={owner} size={22} />
              {owner?.name ?? '—'}
            </span>
          </div>
          <div>
            <span className="muted small">Team</span>
            {p.members.length ? <AvatarStack users={p.members} max={5} size={24} /> : <span className="muted">—</span>}
          </div>
          <div>
            <span className="muted small">Due</span>
            <span className="strong">{p.due_date ? formatDue(p.due_date) : '—'}</span>
          </div>
          <div>
            <span className="muted small">Tasks</span>
            <span className="strong">
              {done}/{total} done
              {overdue > 0 && <span className="text-danger"> · {overdue} overdue</span>}
            </span>
          </div>
          <div className="hero-progress">
            <span className="muted small">Progress · {pct}%</span>
            <div className="progress">
              <span style={{ width: `${pct}%`, background: p.color }} />
            </div>
          </div>
        </div>
      </div>

      <div className="view-bar">
        <div className="segmented project-tabs" role="tablist" aria-label="View">
          {VIEWS.filter((v) => !v.more && (v.id !== 'milestones' || milestones.data !== null)).map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={view === v.id}
              className={view === v.id ? 'active' : ''}
              onClick={() => setParams(v.id === 'list' ? {} : { view: v.id }, { replace: true })}
            >
              <Icon name={v.icon} size={15} /> {v.label}
              {v.id === 'milestones' && !!milestones.data?.length && <span className="seg-count">{milestones.data.length}</span>}
            </button>
          ))}
          <div className="tab-more">
            <button type="button" role="tab" aria-selected={!!VIEWS.find((v) => v.id === view)?.more} aria-haspopup="menu" aria-expanded={moreOpen} className={VIEWS.find((v) => v.id === view)?.more ? 'active' : ''} onClick={() => setMoreOpen((o) => !o)}>
              {VIEWS.find((v) => v.id === view && v.more)?.label ?? 'More'} <Icon name="chevronDown" size={13} />
            </button>
            {moreOpen && (
              <div className="dropdown tab-more-menu" role="menu" onMouseLeave={() => setMoreOpen(false)}>
                {VIEWS.filter((v) => v.more).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    role="menuitem"
                    className="dropdown-item"
                    onClick={() => {
                      setMoreOpen(false)
                      setParams({ view: v.id }, { replace: true })
                    }}
                  >
                    <Icon name={v.icon} size={15} /> {v.label}
                  </button>
                ))}
                {canManageWork(p.workspace_id) && (
                  <button
                    type="button"
                    role="menuitem"
                    className="dropdown-item"
                    onClick={() => {
                      setMoreOpen(false)
                      setSavingTemplate(true)
                    }}
                  >
                    <Icon name="layers" size={15} /> Save as template
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        {view === 'board' && <span className="muted small hide-sm">Drag cards between columns to change their status.</span>}
        {['overview', 'time', 'files', 'finance', 'automations', 'fields', 'messages', 'people'].includes(view) ? null : view === 'milestones' ? (
          canManageWork(p.workspace_id) && (
            <button type="button" className="btn btn-primary btn-sm view-bar-action" onClick={() => setShowNewMilestone(true)}>
              <Icon name="plus" size={15} /> New milestone
            </button>
          )
        ) : (
          <button type="button" className="btn btn-primary btn-sm view-bar-action" onClick={() => setShowNewTask(true)} disabled={!lists.data}>
            <Icon name="plus" size={15} /> New task
          </button>
        )}
      </div>

      {showNewTask && lists.data && <NewTaskModal project={p} lists={lists.data} onClose={() => setShowNewTask(false)} />}
      {savingTemplate && lists.data && tasks.data && (
        <SaveTemplateModal project={p} lists={lists.data} tasks={tasks.data} onClose={() => setSavingTemplate(false)} />
      )}
      {showNewMilestone && <MilestoneForm projectId={p.id} projectName={p.name} onClose={() => setShowNewMilestone(false)} onSaved={milestones.reload} />}

      {tasks.error && !tasks.data ? (
        <div className="card">
          <ErrorState message={tasks.error} onRetry={tasks.reload} />
        </div>
      ) : !tasks.data || !lists.data ? (
        lists.error ? (
          <div className="card">
            <ErrorState message={lists.error} onRetry={lists.reload} />
          </div>
        ) : (
          <div className="card">
            <LoadingState label="Loading tasks…" />
          </div>
        )
      ) : view === 'overview' ? (
        <ProjectOverview project={p} tasks={tasks.data} milestones={milestones.data} manager={canManageWork(p.workspace_id)} onOpenTab={(v) => setParams({ view: v }, { replace: true })} />
      ) : view === 'timeline' ? (
        <Timeline tasks={tasks.data} milestones={milestones.data} />
      ) : view === 'time' ? (
        <ProjectTime project={p} manager={canManageWork(p.workspace_id)} />
      ) : view === 'files' ? (
        <ProjectFiles project={p} />
      ) : view === 'finance' ? (
        <ProjectFinance project={p} manager={canManageWork(p.workspace_id)} />
      ) : view === 'automations' ? (
        <ProjectAutomations project={p} manager={canManageWork(p.workspace_id)} milestones={milestones.data} />
      ) : view === 'messages' ? (
        <ProjectMessages project={p} manager={canManageWork(p.workspace_id)} />
      ) : view === 'people' ? (
        <ProjectPeople project={p} manager={canManageWork(p.workspace_id)} />
      ) : view === 'fields' ? (
        <ProjectFields project={p} manager={canManageWork(p.workspace_id)} />
      ) : view === 'milestones' ? (
        milestones.data ? (
          <MilestonesView projectId={p.id} projectName={p.name} milestones={milestones.data} tasks={tasks.data} canManage={canManageWork(p.workspace_id)} reload={milestones.reload} />
        ) : milestones.error ? (
          <div className="card">
            <ErrorState message={milestones.error} onRetry={milestones.reload} />
          </div>
        ) : (
          <div className="card">
            <LoadingState label="Loading milestones…" />
          </div>
        )
      ) : view === 'table' ? (
        <TaskTable tasks={tasks.data} storageKey="project" showProject={false} milestones={milestones.data} customFields={fields.data ?? undefined} fieldValues={fieldValues.data} emptyText="No tasks match these filters." />
      ) : view === 'list' ? (
        <ListView lists={lists.data} tasks={tasks.data} />
      ) : (
        <BoardView project={p} tasks={tasks} />
      )}
    </div>
  )
}

function ListView({ lists, tasks }: { lists: TaskList[]; tasks: Task[] }) {
  const { openTask } = useApp()

  if (tasks.length === 0) {
    return (
      <div className="card">
        <EmptyState title="No tasks in this project yet" text='Switch to the Board view and use "Add task" to create one.' />
      </div>
    )
  }

  // Tasks whose list isn't in this project's lists (shouldn't happen) still get shown.
  const known = new Set(lists.map((l) => l.id))
  const groups: { id: string; name: string; tasks: Task[] }[] = lists.map((l) => ({
    id: l.id,
    name: l.name,
    tasks: tasks.filter((t) => t.list_id === l.id),
  }))
  const other = tasks.filter((t) => !t.list_id || !known.has(t.list_id))
  if (other.length) groups.push({ id: 'other', name: 'Other', tasks: other })

  return (
    <div className="list-view">
      {groups.map((group) => {
        const sorted = [...group.tasks].sort(byStatusThenDue)
        const doneCount = sorted.filter((t) => t.status === 'done').length
        return (
          <section key={group.id} className="card task-group">
            <header className="task-group-head">
              <h2>{group.name}</h2>
              <span className="muted small">
                {doneCount}/{sorted.length} done
              </span>
            </header>
            {sorted.length === 0 && <div className="empty">No tasks in this list.</div>}
            {sorted.map((t) => (
              <div
                key={t.id}
                className={`list-row ${t.status === 'done' ? 'is-done' : ''}`}
                tabIndex={0}
                role="button"
                onClick={() => openTask(t.id)}
                onKeyDown={(e) => e.key === 'Enter' && openTask(t.id)}
              >
                <TaskCheck task={t} />
                <span className="list-title">{t.title}</span>
                <span className="list-assignee">
                  <Avatar user={t.assignee} size={22} />
                  <span className="truncate">{t.assignee?.name ?? 'Unassigned'}</span>
                </span>
                <span className="list-due">
                  <DueDate date={t.due_date} done={t.status === 'done'} />
                </span>
                <span className="list-priority">
                  <PriorityBadge priority={t.priority} />
                </span>
                <span className="list-status">
                  <StatusBadge status={t.status} />
                </span>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}

/** Status columns with drag & drop. Without a project (Tasks → Board) it shows each card's project
 *  and leaves out the per-column "Add task" form. */
export function BoardView({ project, tasks }: { project: Project | null; tasks: ApiState<Task[]> }) {
  const { openTask, showToast, invalidate } = useApp()
  const currentUser = useCurrentUser()
  const { canEditTask } = usePermissions()
  const [dragId, setDragId] = useState<string | null>(null)
  const [overCol, setOverCol] = useState<TaskStatus | null>(null)
  const [adding, setAdding] = useState<TaskStatus | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [creating, setCreating] = useState(false)

  const all = tasks.data ?? []
  const column = (status: TaskStatus) => all.filter((t) => t.status === status).sort((a, b) => a.position - b.position)

  const moveTo = async (id: string, status: TaskStatus) => {
    const task = all.find((t) => t.id === id)
    if (!task || task.status === status) return
    // Drop at the bottom of the target column.
    const position = column(status).length
    const before = all
    // Optimistic: move the card right away, then save.
    tasks.setData((cur) => cur?.map((t) => (t.id === id ? { ...t, status, position } : t)))
    try {
      await api.updateTask(id, { status, position })
      invalidate()
    } catch (err) {
      tasks.setData(() => before) // put it back
      showToast(errorMessage(err), 'error')
    }
  }

  const onDrop = (e: DragEvent<HTMLDivElement>, status: TaskStatus) => {
    e.preventDefault()
    const id = e.dataTransfer.getData('text/plain') || dragId
    setDragId(null)
    setOverCol(null)
    if (id) void moveTo(id, status)
  }

  const submitNew = async (e: FormEvent, status: TaskStatus) => {
    e.preventDefault()
    const title = newTitle.trim()
    if (!title || creating || !project) return
    setCreating(true)
    try {
      await api.createTask({ title, project_id: project.id, status, assignee_id: currentUser.id })
      setNewTitle('')
      setAdding(null)
      invalidate()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="board">
      {STATUS_ORDER.map((status) => {
        const colTasks = column(status)
        return (
          <div
            key={status}
            className={`board-col col-${status} ${overCol === status ? 'drag-over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (overCol !== status) setOverCol(status)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverCol(null)
            }}
            onDrop={(e) => onDrop(e, status)}
          >
            <header className="board-col-head">
              <span className="board-col-dot" />
              <h2>{STATUS_LABELS[status]}</h2>
              <span className="count-pill">{colTasks.length}</span>
            </header>

            <div className="board-cards">
              {colTasks.map((t) => (
                <article
                  key={t.id}
                  className={`board-card ${dragId === t.id ? 'dragging' : ''} ${t.status === 'done' ? 'is-done' : ''}`}
                  draggable={canEditTask(t)}
                  title={canEditTask(t) ? undefined : 'Only admins, managers and the task owner can move this card'}
                  tabIndex={0}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', t.id)
                    e.dataTransfer.effectAllowed = 'move'
                    setDragId(t.id)
                  }}
                  onDragEnd={() => {
                    setDragId(null)
                    setOverCol(null)
                  }}
                  onClick={() => openTask(t.id)}
                  onKeyDown={(e) => e.key === 'Enter' && openTask(t.id)}
                >
                  <div className="board-card-top">
                    <span className="list-tag">{project ? (t.list?.name ?? 'No list') : (t.project?.name ?? 'No project')}</span>
                    <PriorityBadge priority={t.priority} />
                  </div>
                  <h3>{t.title}</h3>
                  <div className="board-card-foot">
                    <DueDate date={t.due_date} done={t.status === 'done'} />
                    <span className="board-card-meta">
                      {t.meeting_id && (
                        <span className="meta-icon" title="Created from a meeting">
                          <Icon name="mic" size={13} />
                        </span>
                      )}
                      {t.comment_count > 0 && (
                        <span className="meta-icon">
                          <Icon name="message" size={13} />
                          {t.comment_count}
                        </span>
                      )}
                      <Avatar user={t.assignee} size={24} />
                    </span>
                  </div>
                </article>
              ))}
              {colTasks.length === 0 && <div className="board-empty">Drop tasks here</div>}
            </div>

            {adding === status ? (
              <form className="board-add-form" onSubmit={(e) => void submitNew(e, status)}>
                <input
                  className="input"
                  autoFocus
                  placeholder="Task title…"
                  value={newTitle}
                  disabled={creating}
                  onChange={(e) => setNewTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && setAdding(null)}
                />
                <div className="board-add-actions">
                  <button type="submit" className="btn btn-primary btn-sm" disabled={!newTitle.trim() || creating}>
                    {creating ? 'Adding…' : 'Add task'}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(null)} disabled={creating}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : project && (
              <button
                type="button"
                className="board-add"
                onClick={() => {
                  setAdding(status)
                  setNewTitle('')
                }}
              >
                <Icon name="plus" size={15} /> Add task
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
