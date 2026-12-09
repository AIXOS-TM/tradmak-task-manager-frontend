/**
 * Finance (migration 021): people's rates, expenses and invoices. Budgets are in extras (017).
 * Before 021 runs, readers return null ("not set up yet").
 */
import { ApiError, check, client, fetchByIds, me, refOf } from './api'
import type { ProfileRow } from './rows'
import type { UserRef } from './types'

export const NEEDS_021 = 'This needs a database update: run database/migrations/021_finance.sql in the Supabase SQL Editor.'
const isMissing = (err: { code?: string; message?: string } | null) =>
  !!err &&
  (err.code === '42P01' || err.code === 'PGRST205' || err.code === 'PGRST202' || err.code === '42883' || err.code === '42703' ||
    /does not exist|could not find the (table|function)|schema cache/i.test(err.message ?? ''))
type Res = { data: unknown; error: { code?: string; message?: string } | null }
function ok<T>(res: Res, what: string): T {
  if (isMissing(res.error)) throw new ApiError(500, NEEDS_021)
  return check<T>(res as never, what)
}
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

export const money = (n: number, currency = 'USD') => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(n)
  } catch {
    return `${n.toFixed(2)} ${currency}`
  }
}

// ---------------------------------------------------------------------------
// Rates
// ---------------------------------------------------------------------------
export interface MemberRate {
  workspace_id: string
  user_id: string
  billable_rate: number | null
  cost_rate: number | null
  currency: string
}
async function rates(workspaceId: string): Promise<MemberRate[] | null> {
  const res = await client().from('member_rates').select('workspace_id, user_id, billable_rate, cost_rate, currency').eq('workspace_id', workspaceId)
  if (isMissing(res.error)) return null
  return check<MemberRate[]>(res, 'load rates').map((r) => ({ ...r, billable_rate: num(r.billable_rate), cost_rate: num(r.cost_rate) }))
}
async function saveRate(r: MemberRate): Promise<void> {
  if (r.billable_rate === null && r.cost_rate === null) {
    ok(await client().from('member_rates').delete().eq('workspace_id', r.workspace_id).eq('user_id', r.user_id), 'clear the rate')
    return
  }
  ok(await client().from('member_rates').upsert({ ...r, updated_at: new Date().toISOString() }), 'save the rate')
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------
export interface Expense {
  id: string
  project_id: string
  name: string
  amount: number
  currency: string
  expense_date: string
  billable: boolean
  note: string
  invoice_id: string | null
  created_by: UserRef | null
  created_at: string
}
async function expenses(): Promise<Expense[] | null> {
  const res = await client().from('expenses').select('*').order('expense_date', { ascending: false }).limit(500)
  if (isMissing(res.error)) return null
  const rows = check<(Omit<Expense, 'created_by'> & { created_by: string })[]>(res, 'load expenses')
  const people = await fetchByIds<ProfileRow>('profiles', rows.map((r) => r.created_by))
  return rows.map((r) => ({ ...r, amount: Number(r.amount), created_by: refOf(people, r.created_by) }))
}
async function saveExpense(e: { id?: string; project_id: string; name: string; amount: number; currency: string; expense_date: string; billable: boolean; note: string }): Promise<void> {
  const body = { project_id: e.project_id, name: e.name.trim(), amount: e.amount, currency: e.currency, expense_date: e.expense_date, billable: e.billable, note: e.note.trim() }
  if (e.id) ok(await client().from('expenses').update(body).eq('id', e.id), 'save the expense')
  else ok(await client().from('expenses').insert({ ...body, created_by: await me() }), 'add the expense')
}
async function deleteExpense(id: string): Promise<void> {
  ok(await client().from('expenses').delete().eq('id', id), 'delete the expense')
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------
export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'void'
export interface InvoiceLine {
  id: string
  invoice_id: string
  kind: 'time' | 'expense' | 'custom'
  description: string
  quantity: number
  unit_price: number
  amount: number
  position: number
}
export interface Invoice {
  id: string
  project_id: string
  number: string
  status: InvoiceStatus
  issue_date: string
  due_date: string | null
  period_from: string | null
  period_to: string | null
  currency: string
  notes: string
  total: number
  created_at: string
}
async function invoices(): Promise<Invoice[] | null> {
  const res = await client().from('invoices').select('*').order('issue_date', { ascending: false }).order('created_at', { ascending: false }).limit(300)
  if (isMissing(res.error)) return null
  return check<Invoice[]>(res, 'load invoices').map((i) => ({ ...i, total: Number(i.total) }))
}
async function invoiceLines(invoiceId: string): Promise<InvoiceLine[]> {
  const rows = ok<InvoiceLine[]>(await client().from('invoice_lines').select('*').eq('invoice_id', invoiceId).order('position'), 'load invoice lines')
  return rows.map((l) => ({ ...l, quantity: Number(l.quantity), unit_price: Number(l.unit_price), amount: Number(l.amount) }))
}
async function createInvoice(projectId: string, from: string, to: string, due: string | null): Promise<string> {
  return ok<string>(await client().rpc('create_invoice', { p_project: projectId, p_from: from, p_to: to, p_due: due }), 'create the invoice')
}
async function updateInvoice(id: string, patch: Partial<Pick<Invoice, 'status' | 'number' | 'due_date' | 'issue_date' | 'notes'>>): Promise<void> {
  ok(await client().from('invoices').update(patch).eq('id', id), 'update the invoice')
}
async function deleteInvoice(id: string): Promise<void> {
  ok(await client().from('invoices').delete().eq('id', id), 'delete the invoice')
}
async function addLine(invoiceId: string, line: { description: string; quantity: number; unit_price: number; position: number }): Promise<void> {
  ok(await client().from('invoice_lines').insert({ invoice_id: invoiceId, kind: 'custom', ...line }), 'add the line')
}
async function updateLine(id: string, patch: Partial<Pick<InvoiceLine, 'description' | 'quantity' | 'unit_price'>>): Promise<void> {
  ok(await client().from('invoice_lines').update(patch).eq('id', id), 'update the line')
}
async function deleteLine(id: string): Promise<void> {
  ok(await client().from('invoice_lines').delete().eq('id', id), 'remove the line')
}

/** All budgets I can see (managers), for the Finance → Budgets overview (null before 017). */
export interface BudgetRow {
  project_id: string
  kind: 'hours' | 'money'
  amount: number
  hourly_rate: number | null
  currency: string
}
async function budgets(): Promise<BudgetRow[] | null> {
  const res = await client().from('project_budgets').select('project_id, kind, amount, hourly_rate, currency')
  if (isMissing(res.error)) return null
  return check<BudgetRow[]>(res, 'load budgets').map((b) => ({ ...b, amount: Number(b.amount), hourly_rate: num(b.hourly_rate) }))
}
/** Logged minutes per project (all / billable) for the projects with budgets. */
export interface ProjectUsage {
  all: number
  billable: number
  /** Billable minutes per person (to price them at each person's rate). */
  billableBy: Map<string, number>
}
async function projectMinutes(projectIds: string[]): Promise<Map<string, ProjectUsage>> {
  const out = new Map<string, ProjectUsage>()
  if (!projectIds.length) return out
  const res = await client().from('time_entries').select('project_id, user_id, minutes, billable').in('project_id', projectIds).limit(20000)
  for (const r of check<{ project_id: string; user_id: string; minutes: number; billable: boolean }[]>(res, 'load time')) {
    const cur = out.get(r.project_id) ?? { all: 0, billable: 0, billableBy: new Map<string, number>() }
    cur.all += r.minutes
    if (r.billable) {
      cur.billable += r.minutes
      cur.billableBy.set(r.user_id, (cur.billableBy.get(r.user_id) ?? 0) + r.minutes)
    }
    out.set(r.project_id, cur)
  }
  return out
}

/** Every rate I can see, in all my organizations (null before 021). */
async function allRates(): Promise<MemberRate[] | null> {
  const res = await client().from('member_rates').select('workspace_id, user_id, billable_rate, cost_rate, currency')
  if (isMissing(res.error)) return null
  return check<MemberRate[]>(res, 'load rates').map((r) => ({ ...r, billable_rate: num(r.billable_rate), cost_rate: num(r.cost_rate) }))
}

export const finance = {
  rates,
  allRates,
  saveRate,
  expenses,
  saveExpense,
  deleteExpense,
  invoices,
  invoiceLines,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  addLine,
  updateLine,
  deleteLine,
  budgets,
  projectMinutes,
}
