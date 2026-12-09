// /finance — Budgets, Rates, Invoices, Expenses (Teamwork's Finance section). Migration 021 (+ 017 for budgets).
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { api, errorMessage } from '../lib/api'
import { finance, money, NEEDS_021, type Expense, type Invoice, type InvoiceStatus, type MemberRate } from '../lib/finance'
import { NEEDS_017 } from '../lib/extras'
import { usePermissions } from '../lib/permissions'
import { NoAccess } from './Clients'
import type { Member, Project } from '../lib/types'
import { useApi } from '../lib/useApi'
import { useDefaultCurrency } from '../lib/useDefaultCurrency'
import { useApp, useAuth } from '../store/useApp'
import { todayISO } from '../utils/format'
import '../styles/extras.css'
import '../styles/work-items.css'

type Tab = 'budgets' | 'rates' | 'invoices' | 'expenses'
const CURRENCIES = ['USD', 'EUR', 'GBP', 'PKR', 'AED', 'SAR', 'INR', 'CAD', 'AUD']

export default function Finance() {
  const { projectWorkspaces } = usePermissions()
  const manager = projectWorkspaces.length > 0
  const [params, setParams] = useSearchParams()
  const wanted = params.get('tab') as Tab | null
  const tabs: Tab[] = manager ? ['budgets', 'rates', 'invoices', 'expenses'] : ['expenses']
  const tab: Tab = wanted && tabs.includes(wanted) ? wanted : tabs[0]
  const projects = useApi(() => api.projects(), [], true, { cache: 'projects', persist: true })
  const list = (projects.data ?? []).filter((p) => !p.archived)
  // Like Teamwork: Finance is for admins and managers; members only see a project's budget.
  if (!manager) return <NoAccess what="Finance" />

  return (
    <div className="page">
      <PageHeader
        crumbs={[{ label: 'Finance' }]}
        icon="briefcase"
        title="Finance"
        tabs={tabs.map((t) => ({ id: t, label: t[0].toUpperCase() + t.slice(1), onClick: () => setParams(t === tabs[0] ? {} : { tab: t }, { replace: true }) }))}
        active={tab}
      />
      {tab === 'budgets' && <BudgetsTab projects={list} />}
      {tab === 'rates' && <RatesTab />}
      {tab === 'invoices' && <InvoicesTab projects={list} />}
      {tab === 'expenses' && <ExpensesTab projects={list} manager={manager} />}
    </div>
  )
}

function useRun(reload?: () => void) {
  const { showToast } = useApp()
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(true)
    try {
      await fn()
      if (okMsg) showToast(okMsg)
      reload?.()
      return true
    } catch (err) {
      showToast(errorMessage(err), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, run }
}

const NotSetUp = ({ text }: { text: string }) => (
  <div className="card">
    <EmptyState icon="briefcase" title="Not set up yet" text={text} />
  </div>
)
const Loading = ({ label = 'Loading…' }: { label?: string }) => (
  <div className="card">
    <LoadingState label={label} />
  </div>
)

// ---------------------------------------------------------------------------
// Budgets (overview of every project budget)
// ---------------------------------------------------------------------------
function BudgetsTab({ projects }: { projects: Project[] }) {
  const budgets = useApi(() => finance.budgets(), [])
  const ids = (budgets.data ?? []).map((b) => b.project_id)
  const usage = useApi(() => finance.projectMinutes(ids), [ids.join(',')], !!budgets.data)
  const rates = useApi(() => finance.allRates(), [])
  const spent = useApi(() => finance.expenses(), [])
  if (budgets.data === null) return <NotSetUp text={NEEDS_017} />
  if (budgets.error && !budgets.data) return <div className="card"><ErrorState message={budgets.error} onRetry={budgets.reload} /></div>
  if (!budgets.data) return <Loading label="Loading budgets…" />
  const byId = new Map(projects.map((p) => [p.id, p]))
  const rows = budgets.data.filter((b) => byId.has(b.project_id))
  if (!rows.length) {
    return (
      <div className="card">
        <EmptyState icon="briefcase" title="No budgets yet" text="Open a project → More → Finance to set a budget in hours or money." />
      </div>
    )
  }
  return (
    <div className="card wt-card">
      <table className="wt-table">
        <thead>
          <tr>
            <th>Project</th>
            <th>Type</th>
            <th>Budget</th>
            <th>Used</th>
            <th>Left</th>
            <th style={{ width: '22%' }}>Progress</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => {
            const p = byId.get(b.project_id)!
            const m = usage.data?.get(b.project_id) ?? { all: 0, billable: 0, billableBy: new Map<string, number>() }
            // Like invoices: each person's billable rate, else the budget's rate, plus billable expenses.
            const rateOf = (uid: string) => rates.data?.find((r) => r.workspace_id === p.workspace_id && r.user_id === uid)?.billable_rate ?? b.hourly_rate ?? 0
            const timeMoney = [...m.billableBy].reduce((n, [uid, mins]) => n + (mins / 60) * rateOf(uid), 0)
            const expenseMoney = (spent.data ?? []).filter((x) => x.project_id === b.project_id && x.billable).reduce((n, x) => n + x.amount, 0)
            const used = b.kind === 'hours' ? m.all / 60 : timeMoney + expenseMoney
            const fmt = (n: number) => (b.kind === 'hours' ? `${Math.round(n * 10) / 10}h` : money(n, b.currency))
            const pct = b.amount ? Math.round((used / b.amount) * 100) : 0
            return (
              <tr key={b.project_id}>
                <td>
                  <Link to={`/projects/${p.id}?view=finance`} className="with-avatar">
                    <span className="dot" style={{ background: p.color }} /> {p.name}
                  </Link>
                </td>
                <td>{b.kind === 'hours' ? 'Time' : 'Money'}</td>
                <td>{fmt(b.amount)}</td>
                <td>{usage.data ? fmt(used) : '…'}</td>
                <td className={used > b.amount ? 'text-danger' : ''}>{usage.data ? (used > b.amount ? `${fmt(used - b.amount)} over` : fmt(b.amount - used)) : '…'}</td>
                <td>
                  <div className={`progress budget-bar ${pct >= 100 ? 'over' : pct >= 80 ? 'warn' : ''}`}>
                    <span style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                  <span className="muted small">{pct}%</span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Rates (billable / cost per person)
// ---------------------------------------------------------------------------
function RatesTab() {
  const { workspaces } = useAuth()
  const { canManageWork } = usePermissions()
  const mine = workspaces.filter((w) => canManageWork(w.id))
  const [ws, setWs] = useState(mine[0]?.id ?? '')
  const members = useApi(() => api.users(ws), [ws], !!ws, { cache: 'team', persist: true })
  const rates = useApi(() => finance.rates(ws), [ws], !!ws)
  const { busy, run } = useRun(rates.reload)
  if (rates.data === null) return <NotSetUp text={NEEDS_021} />
  if (!members.data || !rates.data) return <Loading label="Loading rates…" />
  const byUser = new Map(rates.data.map((r) => [r.user_id, r]))
  return (
    <>
      <div className="tw-toolbar">
        <span className="muted small">Billable rate = what an hour is invoiced at. Cost rate = what an hour costs you. Invoices use the billable rate, else the project budget’s rate.</span>
        {mine.length > 1 && (
          <select className="input input-sm tw-toolbar-end" value={ws} onChange={(e) => setWs(e.target.value)} aria-label="Organization" style={{ width: 'auto' }}>
            {mine.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="card wt-card">
        <table className="wt-table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Billable rate / h</th>
              <th>Cost rate / h</th>
              <th>Currency</th>
              <th aria-label="Save" />
            </tr>
          </thead>
          <tbody>
            {members.data.map((m) => (
              <RateRow key={`${m.id}:${byUser.get(m.id)?.billable_rate}:${byUser.get(m.id)?.cost_rate}`} member={m} workspaceId={ws} rate={byUser.get(m.id)} busy={busy} onSave={(r) => void run(() => finance.saveRate(r), 'Rate saved')} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function RateRow({ member, workspaceId, rate, busy, onSave }: { member: Member; workspaceId: string; rate?: MemberRate; busy: boolean; onSave: (r: MemberRate) => void }) {
  const [bill, setBill] = useState(rate?.billable_rate != null ? String(rate.billable_rate) : '')
  const [cost, setCost] = useState(rate?.cost_rate != null ? String(rate.cost_rate) : '')
  const orgCurrency = useDefaultCurrency(workspaceId)
  const startCur = rate?.currency ?? orgCurrency
  const [picked, setCur] = useState<string | null>(null)
  const cur = picked ?? startCur
  const parse = (s: string) => (s.trim() === '' ? null : Math.max(0, Number(s)) || 0)
  const dirty = parse(bill) !== (rate?.billable_rate ?? null) || parse(cost) !== (rate?.cost_rate ?? null) || cur !== startCur
  return (
    <tr>
      <td>
        <span className="with-avatar">
          <Avatar user={member} size={24} /> {member.name}
        </span>
      </td>
      <td>
        <input className="input input-sm rate-input" type="number" min={0} step="0.01" value={bill} onChange={(e) => setBill(e.target.value)} placeholder="—" aria-label={`${member.name} billable rate`} />
      </td>
      <td>
        <input className="input input-sm rate-input" type="number" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="—" aria-label={`${member.name} cost rate`} />
      </td>
      <td>
        <select className="input input-sm rate-input" value={cur} onChange={(e) => setCur(e.target.value)} aria-label="Currency">
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </td>
      <td className="row-actions">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !dirty} onClick={() => onSave({ workspace_id: workspaceId, user_id: member.id, billable_rate: parse(bill), cost_rate: parse(cost), currency: cur })}>
          Save
        </button>
      </td>
    </tr>
  )
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------
const STATUS_LABEL: Record<InvoiceStatus, string> = { draft: 'Draft', sent: 'Sent', paid: 'Paid', void: 'Void' }

function InvoicesTab({ projects }: { projects: Project[] }) {
  const list = useApi(() => finance.invoices(), [])
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [status, setStatus] = useState<InvoiceStatus | 'all'>('all')
  const byId = new Map(projects.map((p) => [p.id, p]))
  if (list.data === null) return <NotSetUp text={NEEDS_021} />
  if (list.error && !list.data) return <div className="card"><ErrorState message={list.error} onRetry={list.reload} /></div>
  if (!list.data) return <Loading label="Loading invoices…" />
  const rows = list.data.filter((i) => status === 'all' || i.status === status)
  const open = list.data.find((i) => i.id === openId) ?? null
  const outstanding = list.data.filter((i) => i.status === 'sent')
  return (
    <>
      <div className="tw-toolbar">
        <label className="pill-select">
          <Icon name="filter" size={15} />
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status">
            <option value="all">All invoices</option>
            {(Object.keys(STATUS_LABEL) as InvoiceStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        {outstanding.length > 0 && <span className="muted small">{outstanding.length} sent and not paid yet</span>}
        <button type="button" className="btn btn-primary btn-sm tw-toolbar-end" onClick={() => setCreating(true)}>
          <Icon name="plus" size={15} /> New invoice
        </button>
      </div>
      {creating && <NewInvoice projects={projects} onCancel={() => setCreating(false)} onCreated={(id) => { setCreating(false); list.reload(); setOpenId(id) }} />}
      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="file" title="No invoices yet" text="Create one from a project's unbilled billable time and expenses." />
        </div>
      ) : (
        <div className="card wt-card">
          <table className="wt-table">
            <thead>
              <tr>
                <th>Number</th>
                <th>Project</th>
                <th>Issued</th>
                <th>Due</th>
                <th>Status</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => {
                const p = byId.get(i.project_id)
                const late = i.status === 'sent' && !!i.due_date && i.due_date < todayISO()
                return (
                  <tr key={i.id} className="clickable-row" onClick={() => setOpenId(i.id)}>
                    <td className="strong">{i.number}</td>
                    <td>{p ? <span className="with-avatar"><span className="dot" style={{ background: p.color }} /> {p.name}</span> : '—'}</td>
                    <td>{i.issue_date}</td>
                    <td className={late ? 'text-danger' : ''}>{i.due_date ?? '—'}{late ? ' · late' : ''}</td>
                    <td>
                      <span className={`chip chip-sm inv-${i.status}`}>{STATUS_LABEL[i.status]}</span>
                    </td>
                    <td className="num strong">{money(i.total, i.currency)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {open && <InvoiceDrawer invoice={open} project={byId.get(open.project_id)} onClose={() => setOpenId(null)} onChanged={list.reload} />}
    </>
  )
}

function NewInvoice({ projects, onCancel, onCreated }: { projects: Project[]; onCancel: () => void; onCreated: (id: string) => void }) {
  const { canManageWork } = usePermissions()
  const mine = projects.filter((p) => canManageWork(p.workspace_id))
  const today = todayISO()
  const monthStart = `${today.slice(0, 8)}01`
  const [projectId, setProjectId] = useState(mine[0]?.id ?? '')
  const [from, setFrom] = useState(monthStart)
  const [to, setTo] = useState(today)
  const [due, setDue] = useState('')
  const { busy, run } = useRun()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    let id = ''
    void run(async () => {
      id = await finance.createInvoice(projectId, from, to, due || null)
    }, 'Draft invoice created').then((ok) => ok && onCreated(id))
  }
  return (
    <form className="card setup-form" onSubmit={submit}>
      <h3>New invoice</h3>
      <p className="muted small">Adds every unbilled, billable hour (at each person’s billable rate) and billable expense in the period. You can edit lines afterwards.</p>
      <div className="setup-form-grid">
        <label className="field">
          <span>Project</span>
          <select className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)} required>
            {mine.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>From</span>
          <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
        </label>
        <label className="field">
          <span>To</span>
          <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} required />
        </label>
        <label className="field">
          <span>Due date (default +30 days)</span>
          <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      </div>
      <div className="setup-form-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !projectId}>
          {busy ? 'Creating…' : 'Create draft'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function InvoiceDrawer({ invoice, project, onClose, onChanged }: { invoice: Invoice; project?: Project; onClose: () => void; onChanged: () => void }) {
  const lines = useApi(() => finance.invoiceLines(invoice.id), [invoice.id, invoice.total])
  const reload = () => {
    lines.reload()
    onChanged()
  }
  const { busy, run } = useRun(reload)
  const [desc, setDesc] = useState('')
  const [qty, setQty] = useState('1')
  const [price, setPrice] = useState('')
  const editable = invoice.status === 'draft'
  const addLine = (e: FormEvent) => {
    e.preventDefault()
    if (!desc.trim()) return
    void run(() => finance.addLine(invoice.id, { description: desc.trim(), quantity: Number(qty) || 0, unit_price: Number(price) || 0, position: (lines.data?.length ?? 0) + 1 }), 'Line added').then((ok) => {
      if (ok) {
        setDesc('')
        setQty('1')
        setPrice('')
      }
    })
  }
  const setStatus = (s: InvoiceStatus) => {
    if (s === 'void' && !window.confirm('Void this invoice? Its time and expenses can then be billed again.')) return
    void run(() => finance.updateInvoice(invoice.id, { status: s }), `Marked as ${STATUS_LABEL[s].toLowerCase()}`)
  }
  return (
    <>
      <div className="panel-backdrop" onClick={onClose} />
      <aside className="task-panel invoice-panel" role="dialog" aria-label={`Invoice ${invoice.number}`}>
        <header className="panel-header">
          <div>
            <strong>{invoice.number}</strong> <span className={`chip chip-sm inv-${invoice.status}`}>{STATUS_LABEL[invoice.status]}</span>
            <div className="muted small">{project?.name ?? 'Project'}{invoice.period_from ? ` · ${invoice.period_from} → ${invoice.period_to}` : ''}</div>
          </div>
          <div className="panel-head-actions">
            <button type="button" className="icon-btn" title="Print" aria-label="Print" onClick={() => window.print()}>
              <Icon name="file" size={16} />
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              <Icon name="x" />
            </button>
          </div>
        </header>
        <div className="panel-body invoice-body">
          <div className="invoice-meta">
            <span>Issued <strong>{invoice.issue_date}</strong></span>
            <span>Due <strong>{invoice.due_date ?? '—'}</strong></span>
            <span>Total <strong>{money(invoice.total, invoice.currency)}</strong></span>
          </div>
          {!lines.data ? (
            <LoadingState label="Loading lines…" />
          ) : (
            <table className="wt-table invoice-lines">
              <thead>
                <tr>
                  <th>Description</th>
                  <th className="num">Qty</th>
                  <th className="num">Price</th>
                  <th className="num">Amount</th>
                  {editable && <th aria-label="Remove" />}
                </tr>
              </thead>
              <tbody>
                {lines.data.map((l) => (
                  <tr key={l.id}>
                    <td>{l.description}</td>
                    <td className="num">{l.kind === 'time' ? `${l.quantity}h` : l.quantity}</td>
                    <td className="num">
                      {editable ? (
                        <input className="input input-sm rate-input" type="number" min={0} step="0.01" defaultValue={l.unit_price} aria-label="Unit price" onBlur={(e) => Number(e.target.value) !== l.unit_price && void run(() => finance.updateLine(l.id, { unit_price: Number(e.target.value) || 0 }))} />
                      ) : (
                        money(l.unit_price, invoice.currency)
                      )}
                    </td>
                    <td className="num strong">{money(l.amount, invoice.currency)}</td>
                    {editable && (
                      <td className="row-actions">
                        <button type="button" className="icon-btn" aria-label="Remove line" disabled={busy} onClick={() => void run(() => finance.deleteLine(l.id))}>
                          <Icon name="trash" size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {lines.data.length === 0 && (
                  <tr>
                    <td colSpan={5} className="muted small">No unbilled time or expenses in this period. Add a line below.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {editable && (
            <form className="invoice-add" onSubmit={addLine}>
              <input className="input input-sm" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description" maxLength={300} aria-label="Line description" />
              <input className="input input-sm rate-input" type="number" min={0} step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Quantity" />
              <input className="input input-sm rate-input" type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price" aria-label="Unit price" />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !desc.trim()}>
                <Icon name="plus" size={14} /> Add line
              </button>
            </form>
          )}
          <div className="invoice-actions">
            {invoice.status === 'draft' && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => setStatus('sent')}>
                <Icon name="send" size={14} /> Mark as sent
              </button>
            )}
            {invoice.status === 'sent' && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => setStatus('paid')}>
                <Icon name="check" size={14} /> Mark as paid
              </button>
            )}
            {invoice.status === 'sent' && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setStatus('draft')}>
                Back to draft
              </button>
            )}
            {invoice.status === 'paid' && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setStatus('sent')}>
                Mark as unpaid
              </button>
            )}
            {(invoice.status === 'draft' || invoice.status === 'sent') && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setStatus('void')}>
                Void
              </button>
            )}
            {(invoice.status === 'draft' || invoice.status === 'void') && (
              <button
                type="button"
                className="btn btn-ghost btn-sm text-danger"
                disabled={busy}
                onClick={() => window.confirm(`Delete ${invoice.number}? Its time and expenses can be billed again.`) && void run(() => finance.deleteInvoice(invoice.id), 'Invoice deleted').then((ok) => ok && onClose())}
              >
                <Icon name="trash" size={14} /> Delete
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  )
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------
function ExpensesTab({ projects, manager }: { projects: Project[]; manager: boolean }) {
  const list = useApi(() => finance.expenses(), [])
  const [editing, setEditing] = useState<Partial<Expense> | null>(null)
  const [projectFilter, setProjectFilter] = useState('all')
  const { busy, run } = useRun(list.reload)
  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  if (list.data === null) return <NotSetUp text={NEEDS_021} />
  if (list.error && !list.data) return <div className="card"><ErrorState message={list.error} onRetry={list.reload} /></div>
  if (!list.data) return <Loading label="Loading expenses…" />
  const rows = list.data.filter((e) => projectFilter === 'all' || e.project_id === projectFilter)
  const totals = new Map<string, number>()
  for (const e of rows) totals.set(e.currency, (totals.get(e.currency) ?? 0) + e.amount)
  return (
    <>
      <div className="tw-toolbar">
        <label className="pill-select">
          <Icon name="folder" size={15} />
          <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Project">
            <option value="all">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <span className="muted small">
          {rows.length} expense{rows.length === 1 ? '' : 's'}
          {[...totals].map(([c, n]) => ` · ${money(n, c)}`).join('')}
          {!manager && ' · you see the expenses you added'}
        </span>
        <button type="button" className="btn btn-primary btn-sm tw-toolbar-end" onClick={() => setEditing({ project_id: projectFilter !== 'all' ? projectFilter : projects[0]?.id, billable: true, expense_date: todayISO(), name: '', note: '' })} disabled={!projects.length}>
          <Icon name="plus" size={15} /> Add expense
        </button>
      </div>
      {editing && <ExpenseForm expense={editing} projects={projects} busy={busy} onCancel={() => setEditing(null)} onSave={(e) => void run(() => finance.saveExpense(e), 'Expense saved').then((ok) => ok && setEditing(null))} />}
      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon="briefcase" title="No expenses yet" text="Log costs like travel, software or materials against a project. Billable ones go on the next invoice." />
        </div>
      ) : (
        <div className="card wt-card">
          <table className="wt-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Expense</th>
                <th>Project</th>
                <th>By</th>
                <th>Billable</th>
                <th className="num">Amount</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const p = byId.get(e.project_id)
                return (
                  <tr key={e.id}>
                    <td>{e.expense_date}</td>
                    <td>
                      <span className="strong">{e.name}</span>
                      {e.note && <div className="muted small">{e.note}</div>}
                    </td>
                    <td>{p ? <span className="with-avatar"><span className="dot" style={{ background: p.color }} /> {p.name}</span> : '—'}</td>
                    <td>{e.created_by && <span className="with-avatar"><Avatar user={e.created_by} size={20} /> {e.created_by.name}</span>}</td>
                    <td>{e.invoice_id ? <span className="chip chip-sm inv-paid">Invoiced</span> : e.billable ? 'Yes' : 'No'}</td>
                    <td className="num strong">{money(e.amount, e.currency)}</td>
                    <td className="row-actions">
                      {(!e.invoice_id || manager) && (
                        <>
                          <button type="button" className="icon-btn" aria-label={`Edit ${e.name}`} onClick={() => setEditing(e)}>
                            <Icon name="edit" size={14} />
                          </button>
                          <button type="button" className="icon-btn" aria-label={`Delete ${e.name}`} disabled={busy} onClick={() => window.confirm(`Delete "${e.name}"?`) && void run(() => finance.deleteExpense(e.id), 'Expense deleted')}>
                            <Icon name="trash" size={14} />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function ExpenseForm({ expense, projects, busy, onCancel, onSave }: { expense: Partial<Expense>; projects: Project[]; busy: boolean; onCancel: () => void; onSave: (e: { id?: string; project_id: string; name: string; amount: number; currency: string; expense_date: string; billable: boolean; note: string }) => void }) {
  const [projectId, setProjectId] = useState(expense.project_id ?? projects[0]?.id ?? '')
  const [name, setName] = useState(expense.name ?? '')
  const [amount, setAmount] = useState(expense.amount != null ? String(expense.amount) : '')
  const def = useDefaultCurrency(projects.find((p) => p.id === projectId)?.workspace_id)
  const [pickedCurrency, setCurrency] = useState<string | null>(null)
  const currency = pickedCurrency ?? expense.currency ?? def
  const [date, setDate] = useState(expense.expense_date ?? todayISO())
  const [billable, setBillable] = useState(expense.billable ?? true)
  const [note, setNote] = useState(expense.note ?? '')
  const valid = !!projectId && !!name.trim() && Number(amount) > 0
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (valid) onSave({ id: expense.id, project_id: projectId, name, amount: Number(amount), currency, expense_date: date, billable, note })
  }
  return (
    <form className="card setup-form" onSubmit={submit}>
      <h3>{expense.id ? 'Edit expense' : 'New expense'}</h3>
      <div className="setup-form-grid">
        <label className="field">
          <span>Project</span>
          <select className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>What was it?</span>
          <input className="input" autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="e.g. Stock photos" />
        </label>
        <label className="field">
          <span>Amount</span>
          <input className="input" type="number" min={0.01} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="field">
          <span>Currency</span>
          <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Date</span>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>Note</span>
        <input className="input" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </label>
      <label className="check-inline">
        <input type="checkbox" checked={billable} onChange={(e) => setBillable(e.target.checked)} /> Billable (goes on the next invoice)
      </label>
      <div className="setup-form-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !valid}>
          {busy ? 'Saving…' : 'Save expense'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  )
}
