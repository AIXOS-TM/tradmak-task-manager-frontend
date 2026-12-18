import { useState, type FormEvent } from 'react'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { TemplateCard, UseTemplateModal } from '../components/Templates'
import { api, errorMessage } from '../lib/api'
import { usePermissions } from '../lib/permissions'
import { NoAccess } from './Clients'
import { BUILT_IN_TEMPLATES, NEEDS_018, templatesByCategory, scheduleText, templates, WEEKDAYS, type Frequency, type ProjectTemplate } from '../lib/templates'
import type { Priority } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useApp, useAuth, useCurrentUser } from '../store/useApp'
import { formatMinutes, parseEstimate } from '../utils/format'
import { PRIORITY_LABELS, PRIORITY_ORDER } from '../utils/labels'
import '../styles/templates.css'
import '../styles/extras.css'

type Tab = 'projects' | 'tasks' | 'recurring'

/** /templates — project templates, task templates and recurring tasks. */
export default function Templates() {
  const { projectWorkspaces } = usePermissions()
  const manager = projectWorkspaces.length > 0
  const [tab, setTab] = useState<Tab>(manager ? 'projects' : 'tasks')
  if (!manager) return <NoAccess what="Templates" />
  return (
    <div className="page page-wide templates-page">
      <PageHeader
        crumbs={[{ label: 'Templates' }]}
        icon="layers"
        title="Templates"
        active={tab}
        tabs={(['projects', 'tasks', 'recurring'] as Tab[]).map((t) => ({ id: t, hidden: t === 'projects' && !manager, label: t === 'projects' ? 'Project templates' : t === 'tasks' ? 'Task templates' : 'Recurring tasks', onClick: () => setTab(t) }))}
        sub={<p className="muted">Start projects from a ready plan, reuse common tasks, and let regular tasks create themselves.</p>}
      />
      {tab === 'projects' && <ProjectTemplatesTab />}
      {tab === 'tasks' && <TaskTemplatesTab />}
      {tab === 'recurring' && <RecurringTab />}
    </div>
  )
}

function useWorkspacePicker() {
  const { workspaces } = useAuth()
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? '')
  const picker =
    workspaces.length > 1 ? (
      <select className="input input-sm" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} aria-label="Organization">
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    ) : null
  return { workspaceId, setWorkspaceId, workspaces, picker }
}

function ProjectTemplatesTab() {
  const { showToast } = useApp()
  const { projectWorkspaces } = usePermissions()
  const [workspaceId, setWorkspaceId] = useState(projectWorkspaces[0]?.id ?? '')
  const saved = useApi(() => templates.projectTemplates(workspaceId), [workspaceId], !!workspaceId)
  const [using, setUsing] = useState<ProjectTemplate | null | 'pick'>(null)
  const categories = templatesByCategory(BUILT_IN_TEMPLATES).map((g) => g.category)
  const [category, setCategory] = useState('All')
  return (
    <>
      <div className="time-bar">
        {projectWorkspaces.length > 1 && (
          <select className="input input-sm" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} aria-label="Organization">
            {projectWorkspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        )}
        <span className="muted small">Save your own from any project: More → Save as template</span>
      </div>
      {saved.data === null && <p className="form-info">{NEEDS_018}</p>}
      {saved.error && !saved.data && <ErrorState message={saved.error} onRetry={saved.reload} />}
      {!!saved.data?.length && (
        <>
          <h2 className="tpl-section">Your templates</h2>
          <ul className="tpl-grid">
            {saved.data.map((t) => (
              <TemplateCard
                key={t.id}
                t={t}
                plain
                onUse={() => setUsing(t)}
                onDelete={() => window.confirm(`Delete the template "${t.name}"? Projects made from it stay.`) && void templates.deleteProjectTemplate(t.id).then(() => (showToast('Template deleted'), saved.reload()), (e) => showToast(errorMessage(e), 'error'))}
              />
            ))}
          </ul>
        </>
      )}
      <h2 className="tpl-section">Starter templates</h2>
      <div className="segmented tpl-cats" role="group" aria-label="Category">
        {['All', ...categories].map((c) => (
          <button key={c} type="button" className={category === c ? 'active' : ''} aria-pressed={category === c} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      {templatesByCategory(BUILT_IN_TEMPLATES)
        .filter((g) => category === 'All' || g.category === category)
        .map((g) => (
          <section key={g.category} className="tpl-cat">
            <h3 className="tpl-cat-title">
              {g.category} <span className="muted num">{g.items.length}</span>
            </h3>
            <ul className="tpl-grid">
              {g.items.map((t) => (
                <TemplateCard key={t.id} t={t} plain onUse={() => (saved.data === null ? showToast(NEEDS_018, 'error') : setUsing(t))} />
              ))}
            </ul>
          </section>
        ))}
      {using && using !== 'pick' && <UseTemplateModal initial={using} defaultWorkspaceId={workspaceId} onClose={() => setUsing(null)} />}
    </>
  )
}

function TaskTemplatesTab() {
  const { showToast } = useApp()
  const me = useCurrentUser()
  const { canManageWork } = usePermissions()
  const { workspaceId, setWorkspaceId, workspaces, picker } = useWorkspacePicker()
  const list = useApi(() => templates.taskTemplates(workspaceId), [workspaceId], !!workspaceId, { cache: 'task-templates' })
  const [name, setName] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [estimate, setEstimate] = useState('')
  const [busy, setBusy] = useState(false)
  if (list.data === null) return <div className="card"><EmptyState icon="layers" title="Task templates aren't set up yet" text={NEEDS_018} /></div>
  const add = async (e: FormEvent) => {
    e.preventDefault()
    const est = estimate.trim() ? parseEstimate(estimate) : null
    if (est !== null && Number.isNaN(est)) return showToast('Write the estimate like 2h or 45m.', 'error')
    setBusy(true)
    try {
      await templates.saveTaskTemplate({ workspace_id: workspaceId, name: (name || title).trim().slice(0, 120), title: title.trim(), description, priority, estimate_minutes: est })
      showToast('Task template saved')
      setName('')
      setTitle('')
      setDescription('')
      setEstimate('')
      list.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="tpl-two">
      <section>
        <div className="time-bar">
          {picker}
          <span className="muted small">Use them from New task → Use a task template</span>
        </div>
        {!list.data ? (
          <LoadingState label="Loading…" />
        ) : list.data.length === 0 ? (
          <div className="card"><EmptyState icon="layers" title="No task templates yet" text="Make one here, or type a task in “New task” and click “Save this as a template”." /></div>
        ) : (
          <ul className="rule-list">
            {list.data.map((t) => (
              <li key={t.id} className="card rule">
                <span className="rule-icon" aria-hidden="true">
                  <Icon name="layers" size={16} />
                </span>
                <div className="rule-main">
                  <strong>{t.name}</strong>
                  <span className="small">
                    “{t.title}” · {PRIORITY_LABELS[t.priority]}
                    {t.estimate_minutes ? ` · ${formatMinutes(t.estimate_minutes)}` : ''}
                  </span>
                  {t.description && <span className="muted small tpl-desc-line">{t.description}</span>}
                </div>
                {(t.created_by === me.id || canManageWork(t.workspace_id)) && (
                  <button type="button" className="icon-btn" aria-label={`Delete ${t.name}`} onClick={() => window.confirm(`Delete "${t.name}"?`) && void templates.deleteTaskTemplate(t.id).then(list.reload, (e) => showToast(errorMessage(e), 'error'))}>
                    <Icon name="trash" size={14} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <form className="card rule-form" onSubmit={add}>
        <h3>New task template</h3>
        <label className="field">
          <span>Organization</span>
          <select className="input" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} required>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Task title</span>
          <input id="tt-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Set up a new client" required maxLength={200} />
        </label>
        <label className="field">
          <span>Template name (optional)</span>
          <input id="tt-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Same as the title" maxLength={120} />
        </label>
        <label className="field">
          <span>Description / checklist</span>
          <textarea id="tt-desc" className="input textarea" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={'- Contract signed\n- Invoice sent\n- Kick-off call booked'} maxLength={5000} />
        </label>
        <div className="modal-row modal-row-even">
          <label className="field">
            <span>Priority</span>
            <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITY_ORDER.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Estimate</span>
            <input className="input" value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="e.g. 2h" />
          </label>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || !title.trim()}>
          {busy ? 'Saving…' : 'Save template'}
        </button>
      </form>
    </div>
  )
}

function RecurringTab() {
  const { showToast } = useApp()
  const me = useCurrentUser()
  const { canManageWork } = usePermissions()
  const list = useApi(() => templates.recurring(), [])
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })
  const [projectId, setProjectId] = useState('')
  const project = projects.data?.find((p) => p.id === projectId)
  const manager = project ? canManageWork(project.workspace_id) : false
  const people = useApi(() => api.users(project!.workspace_id), [project?.workspace_id ?? ''], !!project && manager)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [assignee, setAssignee] = useState(me.id)
  const [frequency, setFrequency] = useState<Frequency>('weekly')
  const [weekday, setWeekday] = useState(1)
  const [monthDay, setMonthDay] = useState(1)
  const [dueAfter, setDueAfter] = useState(0)
  const [priority, setPriority] = useState<Priority>('medium')
  const [first, setFirst] = useState(() => {
    const d = new Date()
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  })
  const [busy, setBusy] = useState(false)
  if (list.data === null) return <div className="card"><EmptyState icon="clock" title="Recurring tasks aren't set up yet" text={NEEDS_018} /></div>

  const add = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      // First run: the first matching day on or after the chosen date.
      const d = new Date(`${first}T00:00`)
      if (frequency === 'weekly') while (d.getDay() !== weekday) d.setDate(d.getDate() + 1)
      if (frequency === 'monthly') {
        if (d.getDate() > monthDay) d.setMonth(d.getMonth() + 1)
        d.setDate(monthDay)
      }
      const next = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
      await templates.saveRecurring({
        project_id: projectId || null,
        list_id: null,
        title: title.trim(),
        description,
        priority,
        estimate_minutes: null,
        assignee_id: projectId ? (manager ? assignee || null : me.id) : me.id,
        frequency,
        weekday: frequency === 'weekly' ? weekday : null,
        month_day: frequency === 'monthly' ? monthDay : null,
        due_after_days: dueAfter,
        next_run: next,
        active: true,
      })
      const made = await templates.runRecurring()
      showToast(made ? `Recurring task saved · ${made} created for today` : `Recurring task saved · first one on ${new Date(`${next}T00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`)
      setTitle('')
      setDescription('')
      list.reload()
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tpl-two">
      <section>
        {!list.data ? (
          <LoadingState label="Loading…" />
        ) : list.data.length === 0 ? (
          <div className="card"><EmptyState icon="clock" title="No recurring tasks yet" text="For things that repeat, like “Weekly report every Monday” or “Pay rent on the 1st”." /></div>
        ) : (
          <ul className="rule-list">
            {list.data.map((r) => {
              const p = projects.data?.find((x) => x.id === r.project_id)
              return (
                <li key={r.id} className={`card rule ${r.active ? '' : 'is-off'}`}>
                  <span className="rule-icon" aria-hidden="true">
                    <Icon name="clock" size={16} />
                  </span>
                  <div className="rule-main">
                    <strong>{r.title}</strong>
                    <span className="small">
                      {scheduleText(r)}
                      {r.due_after_days ? `, due ${r.due_after_days} day${r.due_after_days === 1 ? '' : 's'} later` : ', due the same day'} · {p ? p.name : 'Personal to-do'}
                    </span>
                    <span className="muted small">
                      Next: {new Date(`${r.next_run}T00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                      {r.last_run ? ` · last made ${new Date(`${r.last_run}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}
                    </span>
                  </div>
                  <RecurringAssignee id={r.assignee_id} workspaceId={r.workspace_id} />
                  {(r.created_by === me.id || (r.project_id && p && canManageWork(p.workspace_id))) && (
                    <div className="milestone-actions">
                      <label className="switch" title={r.active ? 'On' : 'Paused'}>
                        <input type="checkbox" checked={r.active} aria-label={`${r.title} on`} onChange={(e) => void templates.saveRecurring({ ...r, active: e.target.checked }).then(list.reload, (err) => showToast(errorMessage(err), 'error'))} />
                        <span />
                      </label>
                      <button type="button" className="icon-btn" aria-label={`Delete ${r.title}`} onClick={() => window.confirm(`Stop "${r.title}" for good? Tasks it already made stay.`) && void templates.deleteRecurring(r.id).then(list.reload, (err) => showToast(errorMessage(err), 'error'))}>
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
      <form className="card rule-form" onSubmit={add}>
        <h3>New recurring task</h3>
        <label className="field">
          <span>Title</span>
          <input id="rt-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Send the weekly report" required maxLength={200} />
        </label>
        <label className="field">
          <span>Project</span>
          <select id="rt-project" className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">None: a personal to-do for me</option>
            {(projects.data ?? [])
              .filter((p) => !p.archived)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        {project && manager && (
          <label className="field">
            <span>Give it to</span>
            <select id="rt-assignee" className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">Nobody (leave it open)</option>
              {(people.data ?? [])
                .filter((m) => m.status !== 'deactivated')
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.id === me.id ? ' (you)' : ''}
                  </option>
                ))}
            </select>
          </label>
        )}
        <div className="modal-row modal-row-even">
          <label className="field">
            <span>Repeats</span>
            <select id="rt-frequency" className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
              <option value="daily">Every day</option>
              <option value="weekly">Every week</option>
              <option value="monthly">Every month</option>
            </select>
          </label>
          {frequency === 'weekly' && (
            <label className="field">
              <span>On</span>
              <select id="rt-weekday" className="input" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
          )}
          {frequency === 'monthly' && (
            <label className="field">
              <span>Day of the month</span>
              <select id="rt-monthday" className="input" value={monthDay} onChange={(e) => setMonthDay(Number(e.target.value))}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="modal-row modal-row-even">
          <label className="field">
            <span>Due</span>
            <select id="rt-due" className="input" value={dueAfter} onChange={(e) => setDueAfter(Number(e.target.value))}>
              <option value={0}>The same day</option>
              <option value={1}>1 day later</option>
              <option value={2}>2 days later</option>
              <option value={3}>3 days later</option>
              <option value={7}>A week later</option>
            </select>
          </label>
          <label className="field">
            <span>Priority</span>
            <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITY_ORDER.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>Starting from</span>
          <input id="rt-first" className="input" type="date" value={first} onChange={(e) => setFirst(e.target.value)} required />
        </label>
        <label className="field">
          <span>Description (optional)</span>
          <textarea className="input textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || !title.trim()}>
          {busy ? 'Saving…' : 'Save recurring task'}
        </button>
        <small className="muted">Tasks are created on the day, the first time someone opens the app.</small>
      </form>
    </div>
  )
}

function RecurringAssignee({ id, workspaceId }: { id: string | null; workspaceId: string | null }) {
  const people = useApi(() => api.users(workspaceId), [workspaceId ?? ''], !!id && !!workspaceId, { cache: 'people-all' })
  const p = people.data?.find((m) => m.id === id)
  return p ? <Avatar user={p} size={24} /> : null
}
