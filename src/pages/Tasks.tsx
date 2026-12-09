import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import { DueDate, PriorityBadge, StatusBadge } from '../components/Badges'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import TaskTable from '../components/TaskTable'
import type { Task } from '../lib/types'
import { useApi } from '../lib/useApi'
import { workItems } from '../lib/workItems'
import { useApp, useCurrentUser } from '../store/useApp'
import { BoardView } from './ProjectDetail'
import '../styles/projects.css'
import '../styles/project-detail.css'
import '../styles/work-items.css'

type View = 'tasks' | 'board' | 'table' | 'completed'
type Sort = 'due' | 'updated' | 'priority' | 'title'
const VIEWS: { id: View; label: string }[] = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'board', label: 'Board' },
  { id: 'table', label: 'Table' },
  { id: 'completed', label: 'Completed tasks' },
]
const PRIO: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 }

/** /tasks — every project task you can see: grouped list, board, table, completed (like Teamwork). */
export default function Tasks() {
  const [params, setParams] = useSearchParams()
  const view = (VIEWS.find((v) => v.id === params.get('view'))?.id ?? 'tasks') as View
  const setView = (v: View) => setParams(v === 'tasks' ? {} : { view: v }, { replace: true })
  const me = useCurrentUser()
  const { openTask } = useApp()
  // Board and Completed need done tasks too.
  const withDone = view === 'board' || view === 'completed'
  const tasks = useApi(() => workItems.allTasks(withDone), [withDone], true, { cache: withDone ? 'all-tasks:done' : 'all-tasks' })
  const [q, setQ] = useState('')
  const [mine, setMine] = useState(false)
  const [sort, setSort] = useState<Sort>('due')

  const needle = q.trim().toLowerCase()
  const filtered = useMemo(() => {
    let list = tasks.data ?? []
    if (view === 'completed') list = list.filter((t) => t.status === 'done')
    if (mine) list = list.filter((t) => t.assignee_id === me.id)
    if (needle) list = list.filter((t) => `${t.title} ${t.project?.name ?? ''} ${t.assignee?.name ?? ''}`.toLowerCase().includes(needle))
    const by: Record<Sort, (a: Task, b: Task) => number> = {
      due: (a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'),
      updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
      priority: (a, b) => (PRIO[a.priority] ?? 9) - (PRIO[b.priority] ?? 9),
      title: (a, b) => a.title.localeCompare(b.title),
    }
    return [...list].sort(by[sort])
  }, [tasks.data, view, mine, me.id, needle, sort])

  // Board works on the filtered set; moves write back into the loaded list.
  const boardState = { ...tasks, data: tasks.data ? filtered : tasks.data }

  return (
    <div className="page">
      <PageHeader crumbs={[{ label: 'Tasks' }]} icon="checkCircle" title="Tasks" tabs={VIEWS.map((v) => ({ ...v, onClick: () => setView(v.id) }))} active={view} />

      <div className="tw-toolbar">
        <label className="pill-search">
          <Icon name="search" size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" />
        </label>
        <div className="seg-pill" role="group" aria-label="Whose tasks">
          <button type="button" className={!mine ? 'on' : ''} onClick={() => setMine(false)}>
            All
          </button>
          <button type="button" className={mine ? 'on' : ''} onClick={() => setMine(true)}>
            Mine
          </button>
        </div>
        {view !== 'table' && (
          <label className="pill-select">
            <Icon name="list" size={15} />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort tasks">
              <option value="due">Due date</option>
              <option value="updated">Last updated</option>
              <option value="priority">Priority</option>
              <option value="title">Name (A–Z)</option>
            </select>
          </label>
        )}
        <span className="muted small tw-toolbar-count">{tasks.data ? `${filtered.length} task${filtered.length === 1 ? '' : 's'}` : ''}</span>
      </div>

      {tasks.error && !tasks.data ? (
        <div className="card">
          <ErrorState message={tasks.error} onRetry={tasks.reload} />
        </div>
      ) : !tasks.data ? (
        <div className="card">
          <LoadingState label="Loading tasks…" />
        </div>
      ) : view === 'board' ? (
        <BoardView project={null} tasks={boardState} />
      ) : view === 'table' || view === 'completed' ? (
        <TaskTable tasks={filtered} storageKey={view === 'completed' ? 'all-tasks-done' : 'all-tasks'} emptyText={view === 'completed' ? 'No completed tasks yet.' : 'No tasks match these filters.'} initialStatus={view === 'completed' ? 'all' : 'open'} hideSearch key={view} />
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState icon="tasks" title="No tasks here" text={needle || mine ? 'Try clearing the search or showing everyone’s tasks.' : 'Tasks in your projects show up here.'} />
        </div>
      ) : (
        <GroupedList tasks={filtered} onOpen={openTask} />
      )}
    </div>
  )
}

/** Tasks grouped by project → task list, as multiline rows (Teamwork's Tasks view). */
function GroupedList({ tasks, onOpen }: { tasks: Task[]; onOpen: (id: string) => void }) {
  const groups = new Map<string, { title: string; project: Task['project']; listName: string | null; tasks: Task[] }>()
  for (const t of tasks) {
    const key = `${t.project_id}:${t.list?.id ?? ''}`
    if (!groups.has(key)) groups.set(key, { title: t.list?.name ?? 'Tasks', project: t.project, listName: t.list?.name ?? null, tasks: [] })
    groups.get(key)!.tasks.push(t)
  }
  return (
    <div className="task-groups">
      {[...groups.entries()].map(([key, g]) => (
        <section key={key} className="card task-group">
          <header className="task-group-head">
            <h2>{g.title}</h2>
            {g.project && (
              <Link to={`/projects/${g.project.id}`} className="muted small task-group-project">
                <span className="dot" style={{ background: g.project.color }} /> {g.project.name}
              </Link>
            )}
            <span className="count-pill">{g.tasks.length}</span>
          </header>
          <ul className="task-rows">
            {g.tasks.map((t) => (
              <li key={t.id}>
                <button type="button" className={`task-row ${t.status === 'done' ? 'is-done' : ''}`} onClick={() => onOpen(t.id)}>
                  <Icon name={t.status === 'done' ? 'checkCircle' : 'tasks'} size={16} />
                  <span className="task-row-main">
                    <span className="task-row-title">{t.title}</span>
                    <span className="task-row-meta">
                      <StatusBadge status={t.status} />
                      {t.due_date && <DueDate date={t.due_date} done={t.status === 'done'} />}
                      <PriorityBadge priority={t.priority} />
                    </span>
                  </span>
                  <Avatar user={t.assignee} size={24} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
