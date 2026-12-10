/**
 * Project templates, task templates and recurring tasks (migration 018), plus four built-in
 * starter project templates. Dates in a project template are "days after the project starts";
 * people are ROLES ("Designer") that are matched to real people when a project is created.
 */
import { ApiError, check, client, me } from './api'
import type { AutomationRule, CustomField } from './extras'
import type { Milestone, Priority, Project, Task, TaskList } from './types'

export const NEEDS_018 = 'This needs a database update: run database/migrations/018_templates_recurring.sql in the Supabase SQL Editor.'
const isMissing = (err: { code?: string; message?: string } | null) =>
  !!err && (err.code === '42P01' || err.code === 'PGRST205' || err.code === 'PGRST202' || err.code === '42883' || /does not exist|could not find the (table|function)|schema cache/i.test(err.message ?? ''))
const need = (err: { code?: string; message?: string } | null) => {
  if (isMissing(err)) throw new ApiError(500, NEEDS_018)
}

// ---------------------------------------------------------------------------
// Project templates
// ---------------------------------------------------------------------------

export interface TemplateTask {
  title: string
  description?: string
  priority?: Priority
  estimate_minutes?: number | null
  /** Days after the project start. */
  start_offset?: number | null
  due_offset?: number | null
  role?: string
  /** key of a milestone in the same template */
  milestone?: string
  /** Optional starting status (migration 027). Without it: In progress once its start date has come, else To do. */
  status?: 'todo' | 'in_progress' | 'done'
}
export interface TemplatePayload {
  roles: string[]
  lists: { name: string; tasks: TemplateTask[] }[]
  milestones?: { key: string; title: string; description?: string; due_offset?: number | null }[]
  fields?: { name: string; kind: CustomField['kind']; options?: string[] }[]
  automations?: { name: string; trigger_kind: AutomationRule['trigger_kind']; trigger_value: string; action_kind: AutomationRule['action_kind']; action_value: string }[]
}
export interface ProjectTemplate {
  id: string
  workspace_id: string | null
  name: string
  description: string
  color: string
  payload: TemplatePayload
  builtIn?: boolean
  /** Starter templates only: the industry or kind of work it is for, e.g. "Beauty & Spa". */
  category?: string
}

export function templateStats(p: TemplatePayload) {
  const tasks = p.lists.flatMap((l) => l.tasks)
  const days = Math.max(0, ...tasks.map((t) => t.due_offset ?? 0), ...(p.milestones ?? []).map((m) => m.due_offset ?? 0))
  return { lists: p.lists.length, tasks: tasks.length, milestones: p.milestones?.length ?? 0, fields: p.fields?.length ?? 0, automations: p.automations?.length ?? 0, days }
}

async function projectTemplates(workspaceId: string): Promise<ProjectTemplate[] | null> {
  const res = await client().from('project_templates').select('*').eq('workspace_id', workspaceId).order('name')
  if (isMissing(res.error)) return null
  return check<ProjectTemplate[]>(res, 'load templates')
}

async function saveProjectTemplate(t: { id?: string; workspace_id: string; name: string; description: string; color: string; payload: TemplatePayload }): Promise<void> {
  const body = { workspace_id: t.workspace_id, name: t.name.trim(), description: t.description.trim(), color: t.color, payload: t.payload, updated_at: new Date().toISOString() }
  const res = t.id ? await client().from('project_templates').update(body).eq('id', t.id) : await client().from('project_templates').insert(body)
  need(res.error)
  check(res, 'save this template')
}

async function deleteProjectTemplate(id: string): Promise<void> {
  check(await client().from('project_templates').delete().eq('id', id), 'delete this template')
}

async function createFromTemplate(workspaceId: string, project: { name: string; description: string; color: string; start_date: string; client_id: string | null }, payload: TemplatePayload, roles: Record<string, string>): Promise<string> {
  const res = await client().rpc('create_project_from_template', { p_workspace_id: workspaceId, p_project: project, p_payload: payload, p_roles: roles })
  need(res.error)
  return check<string>(res, 'create the project')
}

/** Turns an existing project into a template: dates become "days after the start", people become roles. */
export function payloadFromProject(
  project: Project,
  lists: TaskList[],
  tasks: Task[],
  milestones: Milestone[] | null | undefined,
  fields: CustomField[] | null | undefined,
  rules: AutomationRule[] | null | undefined,
  roleOf: (userId: string) => string,
): TemplatePayload {
  const projectTasks = tasks.filter((t) => t.source === 'assigned')
  const dates = [project.start_date, ...projectTasks.flatMap((t) => [t.start_date, t.due_date]), ...(milestones ?? []).map((m) => m.due_date)].filter((d): d is string => !!d).sort()
  const start = project.start_date ?? dates[0] ?? new Date().toISOString().slice(0, 10)
  const day = (d: string | null) => (d ? Math.round((new Date(`${d}T00:00`).getTime() - new Date(`${start}T00:00`).getTime()) / 86400000) : null)
  const roles = new Set<string>()
  const msKey = new Map((milestones ?? []).map((m, i) => [m.id, `m${i + 1}`]))
  const byList = lists.map((l) => ({
    name: l.name,
    tasks: projectTasks
      .filter((t) => t.list_id === l.id)
      .sort((a, b) => a.position - b.position)
      .map((t) => {
        const role = t.assignee_id ? roleOf(t.assignee_id) : undefined
        if (role) roles.add(role)
        return { title: t.title, description: t.description, priority: t.priority, estimate_minutes: t.estimate_minutes, start_offset: day(t.start_date), due_offset: day(t.due_date), role, milestone: t.milestone_id ? msKey.get(t.milestone_id) : undefined }
      }),
  }))
  const roleOfUser = (v: string) => (/^[0-9a-f-]{36}$/i.test(v) ? `role:${roleOf(v)}` : v)
  return {
    roles: [...roles],
    lists: byList,
    milestones: (milestones ?? []).map((m) => ({ key: msKey.get(m.id)!, title: m.title, description: m.description, due_offset: day(m.due_date) })),
    fields: (fields ?? []).map((f) => ({ name: f.name, kind: f.kind, options: f.options })),
    automations: (rules ?? []).map((r) => ({
      name: r.name,
      trigger_kind: r.trigger_kind,
      trigger_value: r.trigger_value,
      action_kind: r.action_kind,
      action_value: r.action_kind === 'set_milestone' ? `milestone:${msKey.get(r.action_value) ?? ''}` : r.action_kind === 'assign' || r.action_kind === 'notify' ? roleOfUser(r.action_value) : r.action_value,
    })),
  }
}

// ---------------------------------------------------------------------------
// Built-in starter templates
// ---------------------------------------------------------------------------

const t = (title: string, role: string, start: number, due: number, extra: Partial<TemplateTask> = {}): TemplateTask => ({ title, role, start_offset: start, due_offset: due, ...extra })

export const BUILT_IN_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'builtin-website',
    workspace_id: null,
    builtIn: true,
    name: 'Website launch',
    category: 'Web & digital',
    description: 'From kick-off to go-live: content, design, build, testing and launch.',
    color: '#4f46e5',
    payload: {
      roles: ['Project lead', 'Designer', 'Developer', 'Content writer', 'QA'],
      milestones: [
        { key: 'design', title: 'Design approved', due_offset: 14 },
        { key: 'beta', title: 'Beta ready', due_offset: 30 },
        { key: 'live', title: 'Go live', due_offset: 42 },
      ],
      lists: [
        { name: 'Planning', tasks: [t('Kick-off meeting with the client', 'Project lead', 0, 1, { priority: 'high' }), t('Collect brand assets and logins', 'Project lead', 0, 3), t('Agree the sitemap', 'Project lead', 1, 5)] },
        { name: 'Design', tasks: [t('Wireframes for key pages', 'Designer', 3, 8, { milestone: 'design' }), t('Visual design: home page', 'Designer', 6, 12, { milestone: 'design', priority: 'high' }), t('Visual design: inner pages', 'Designer', 9, 14, { milestone: 'design' })] },
        { name: 'Content', tasks: [t('Write home page copy', 'Content writer', 5, 12), t('Write service pages', 'Content writer', 8, 18), t('SEO titles and descriptions', 'Content writer', 18, 24)] },
        { name: 'Development', tasks: [t('Set up hosting and staging', 'Developer', 7, 10), t('Build page templates', 'Developer', 15, 26, { milestone: 'beta', priority: 'high' }), t('Contact forms and analytics', 'Developer', 24, 30, { milestone: 'beta' })] },
        { name: 'Testing & launch', tasks: [t('Test on phones and browsers', 'QA', 30, 35), t('Fix launch blockers', 'Developer', 34, 39, { priority: 'urgent' }), t('Launch and check redirects', 'Developer', 41, 42, { milestone: 'live', priority: 'urgent' }), t('Send launch email to the client', 'Project lead', 42, 43)] },
      ],
      fields: [{ name: 'Page', kind: 'text' }],
      automations: [{ name: 'Tell the project lead when something is done', trigger_kind: 'status_changed', trigger_value: 'done', action_kind: 'notify', action_value: 'role:Project lead' }],
    },
  },
  {
    id: 'builtin-onboarding',
    workspace_id: null,
    builtIn: true,
    name: 'Client onboarding',
    category: 'Client work',
    description: 'Welcome a new client: contract, setup, kick-off and the first 30 days.',
    color: '#059669',
    payload: {
      roles: ['Account manager', 'Operations', 'Finance'],
      milestones: [
        { key: 'signed', title: 'Contract signed', due_offset: 3 },
        { key: 'kickoff', title: 'Kick-off done', due_offset: 10 },
        { key: 'day30', title: '30-day check-in', due_offset: 30 },
      ],
      lists: [
        { name: 'Paperwork', tasks: [t('Send contract and NDA', 'Account manager', 0, 1, { priority: 'high', milestone: 'signed' }), t('Create the client in billing', 'Finance', 1, 3, { milestone: 'signed' }), t('Send first invoice', 'Finance', 3, 5)] },
        { name: 'Setup', tasks: [t('Create shared folder and chat channel', 'Operations', 2, 4), t('Collect logins and access', 'Operations', 3, 7), t('Fill in the client profile', 'Account manager', 3, 6)] },
        { name: 'Kick-off', tasks: [t('Schedule the kick-off call', 'Account manager', 4, 6), t('Prepare kick-off slides', 'Account manager', 5, 9), t('Kick-off call and notes', 'Account manager', 9, 10, { milestone: 'kickoff', priority: 'high' })] },
        { name: 'First 30 days', tasks: [t('Weekly update email #1', 'Account manager', 14, 14), t('Weekly update email #2', 'Account manager', 21, 21), t('30-day review call', 'Account manager', 28, 30, { milestone: 'day30' })] },
      ],
      fields: [{ name: 'Client approval', kind: 'select', options: ['Waiting', 'Approved', 'Changes asked'] }],
    },
  },
  {
    id: 'builtin-campaign',
    workspace_id: null,
    builtIn: true,
    name: 'Marketing campaign',
    category: 'Marketing',
    description: 'Plan, create, launch and report on a campaign across channels.',
    color: '#d97706',
    payload: {
      roles: ['Campaign lead', 'Designer', 'Copywriter', 'Ads specialist'],
      milestones: [
        { key: 'brief', title: 'Brief approved', due_offset: 5 },
        { key: 'launch', title: 'Campaign live', due_offset: 21 },
        { key: 'report', title: 'Results report', due_offset: 45 },
      ],
      lists: [
        { name: 'Plan', tasks: [t('Write the campaign brief', 'Campaign lead', 0, 3, { milestone: 'brief', priority: 'high' }), t('Pick channels and budget', 'Campaign lead', 2, 5, { milestone: 'brief' })] },
        { name: 'Create', tasks: [t('Key visual', 'Designer', 5, 11), t('Social posts (10)', 'Designer', 9, 16), t('Ad copy and headlines', 'Copywriter', 5, 10), t('Landing page copy', 'Copywriter', 7, 13), t('Email sequence', 'Copywriter', 10, 16)] },
        { name: 'Launch', tasks: [t('Set up ads and tracking', 'Ads specialist', 14, 19), t('Schedule social posts', 'Campaign lead', 17, 20), t('Go live', 'Ads specialist', 21, 21, { milestone: 'launch', priority: 'urgent' })] },
        { name: 'Report', tasks: [t('Week 1 check and tweaks', 'Ads specialist', 26, 28), t('Final results report', 'Campaign lead', 40, 45, { milestone: 'report' })] },
      ],
      fields: [
        { name: 'Channel', kind: 'select', options: ['Facebook', 'Instagram', 'LinkedIn', 'Google', 'Email'] },
        { name: 'Budget (USD)', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin-office-move',
    workspace_id: null,
    builtIn: true,
    name: 'Office move',
    category: 'Operations',
    description: 'Move the team to a new office without losing a working day.',
    color: '#0891b2',
    payload: {
      roles: ['Coordinator', 'IT', 'Admin'],
      milestones: [
        { key: 'lease', title: 'New office ready', due_offset: 14 },
        { key: 'move', title: 'Moving day', due_offset: 28 },
      ],
      lists: [
        { name: 'Before', tasks: [t('Floor plan and seating', 'Coordinator', 0, 5), t('Book movers', 'Admin', 2, 7, { priority: 'high' }), t('Order desks and chairs', 'Admin', 3, 12), t('Internet and Wi-Fi at the new office', 'IT', 5, 14, { milestone: 'lease', priority: 'high' })] },
        { name: 'Moving week', tasks: [t('Pack and label IT equipment', 'IT', 24, 27), t('Tell clients the new address', 'Coordinator', 21, 25), t('Move day', 'Coordinator', 28, 28, { milestone: 'move', priority: 'urgent' })] },
        { name: 'After', tasks: [t('Check every desk works', 'IT', 28, 29), t('Update address everywhere (web, invoices)', 'Admin', 28, 32), t('Hand back the old office keys', 'Admin', 30, 35)] },
      ],
    },
  },
  {
    id: 'builtin-salon-liquid-art',
    workspace_id: null,
    builtIn: true,
    name: 'Salon digital growth (Liquid Art)',
    category: 'Beauty & Spa',
    description: 'A liquid-art themed brand for a salon or spa: website and bookings, online shop, a promotion campaign, social media and blogs.',
    color: '#be185d',
    payload: {
      roles: ['Project lead', 'Brand designer', 'Web developer', 'E-commerce manager', 'Content writer', 'Social media manager', 'Ads specialist'],
      milestones: [
        { key: 'brand', title: 'Liquid art brand kit approved', due_offset: 10 },
        { key: 'site', title: 'Website and bookings live', due_offset: 30 },
        { key: 'shop', title: 'Online shop live', due_offset: 40 },
        { key: 'campaign', title: 'Promotion campaign live', due_offset: 45 },
        { key: 'report', title: '30-day growth report', due_offset: 75 },
      ],
      lists: [
        {
          name: 'Brand & liquid art theme',
          tasks: [
            t('Kick-off with the salon: services, prices, audience', 'Project lead', 0, 2, { priority: 'high' }),
            t('Liquid art moodboard: colours, textures, flowing shapes', 'Brand designer', 1, 5, { milestone: 'brand' }),
            t('Brand kit: logo, palette, fonts, liquid art backgrounds', 'Brand designer', 4, 10, { milestone: 'brand', priority: 'high' }),
            t('Photo and video shoot: services, interior, team', 'Brand designer', 6, 12),
            t('Templates for posts, stories, price menu and flyers', 'Brand designer', 9, 14),
          ],
        },
        {
          name: 'Digital presence',
          tasks: [
            t('Google Business Profile: hours, services, photos', 'Project lead', 2, 6, { priority: 'high' }),
            t('Website pages: home, services and prices, gallery, team, contact', 'Web developer', 10, 26, { milestone: 'site', priority: 'high' }),
            t('Online booking and WhatsApp button', 'Web developer', 18, 28, { milestone: 'site' }),
            t('Local SEO: maps, "salon near me" keywords, directories', 'Content writer', 22, 30, { milestone: 'site' }),
            t('Launch the website and check it on phones', 'Web developer', 29, 30, { milestone: 'site', priority: 'urgent' }),
          ],
        },
        {
          name: 'E-commerce',
          tasks: [
            t('Product list: hair care, skin care, tools, gift cards', 'E-commerce manager', 12, 18),
            t('Product photos on liquid art backdrops', 'Brand designer', 16, 24),
            t('Online shop with payments and delivery', 'Web developer', 24, 38, { milestone: 'shop', priority: 'high' }),
            t('Gift vouchers and service packages for sale online', 'E-commerce manager', 30, 38, { milestone: 'shop' }),
            t('Delivery, returns and privacy pages', 'Content writer', 32, 38),
            t('Test orders and open the shop', 'E-commerce manager', 39, 40, { milestone: 'shop', priority: 'urgent' }),
          ],
        },
        {
          name: 'Promotion campaign',
          tasks: [
            t('Campaign brief and offer (opening, bridal, seasonal)', 'Project lead', 25, 28, { priority: 'high' }),
            t('Ad visuals and short videos in the liquid art style', 'Brand designer', 28, 36),
            t('Set up Meta and Google ads with tracking', 'Ads specialist', 34, 42),
            t('Beauty influencer and blogger collaborations', 'Social media manager', 30, 44),
            t('Campaign goes live', 'Ads specialist', 45, 45, { milestone: 'campaign', priority: 'urgent' }),
            t('Week 1 check: pause weak ads, boost strong ones', 'Ads specialist', 50, 52),
          ],
        },
        {
          name: 'Social & blogs',
          tasks: [
            t('30-day content calendar', 'Social media manager', 10, 16),
            t('Reels: before and after transformations', 'Social media manager', 16, 45),
            t('Blog: hair care tips for the season', 'Content writer', 20, 28),
            t('Blog: skin care routine from our experts', 'Content writer', 28, 36),
            t('Blog: liquid art behind the brand', 'Content writer', 36, 44),
            t('Share customer reviews and testimonials', 'Social media manager', 30, 60),
          ],
        },
        {
          name: 'Client experience & other',
          tasks: [
            t('Loyalty points and refer-a-friend offer', 'Project lead', 35, 45),
            t('Ask for a Google review after each visit (WhatsApp/SMS)', 'Project lead', 30, 35),
            t('Train the front desk on online bookings and orders', 'Project lead', 28, 32),
            t('30-day growth report: bookings, sales, followers, reviews', 'Project lead', 70, 75, { milestone: 'report', priority: 'high' }),
          ],
        },
      ],
      fields: [
        { name: 'Channel', kind: 'select', options: ['Website', 'Instagram', 'Facebook', 'TikTok', 'Google', 'WhatsApp', 'Blog'] },
        { name: 'Service', kind: 'select', options: ['Hair', 'Skin', 'Nails', 'Spa & massage', 'Bridal', 'Products'] },
        { name: 'Client approval', kind: 'select', options: ['Waiting', 'Approved', 'Changes asked'] },
      ],
      automations: [{ name: 'Tell the project lead when something is done', trigger_kind: 'status_changed', trigger_value: 'done', action_kind: 'notify', action_value: 'role:Project lead' }],
    },
  },
  {
    // Liquid Art's own line of work: running the salon & spa itself (not marketing it).
    id: 'builtin-liquid-art-salon-spa',
    workspace_id: null,
    builtIn: true,
    name: 'Liquid Art salon & spa: services and operations',
    category: 'Beauty & Spa',
    description: 'Set up and run a Liquid Art salon & spa: the service menu, stylists and therapists, bookings and front desk, hygiene, product stock, bridal and event packages, and client care.',
    color: '#9d174d',
    payload: {
      roles: ['Salon manager', 'Senior stylist', 'Skin & spa therapist', 'Nail technician', 'Makeup artist', 'Front desk', 'Inventory officer'],
      milestones: [
        { key: 'menu', title: 'Service menu and prices approved', due_offset: 7 },
        { key: 'team', title: 'Team trained and certified', due_offset: 18 },
        { key: 'ready', title: 'Salon ready: hygiene and stock checked', due_offset: 24 },
        { key: 'open', title: 'Bookings open / soft launch', due_offset: 28 },
        { key: 'review', title: 'First month service review', due_offset: 60 },
      ],
      lists: [
        {
          name: 'Service menu',
          tasks: [
            t('Hair services: cuts, blow-dry, colour, highlights, keratin and treatments, with time per service', 'Senior stylist', 0, 4, { milestone: 'menu', priority: 'high' }),
            t('Skin services: facials, clean-ups, peels, threading and waxing', 'Skin & spa therapist', 0, 4, { milestone: 'menu' }),
            t('Spa services: massages, body polish, hammam, foot spa', 'Skin & spa therapist', 1, 5, { milestone: 'menu' }),
            t('Nail services: manicure, pedicure, gel, extensions, nail art', 'Nail technician', 1, 5, { milestone: 'menu' }),
            t('Makeup services: party, engagement, bridal trial and bridal day', 'Makeup artist', 1, 5, { milestone: 'menu' }),
            t('Price list and service durations for the menu card', 'Salon manager', 4, 7, { milestone: 'menu', priority: 'high' }),
          ],
        },
        {
          name: 'Team & training',
          tasks: [
            t('Staff roster: shifts, days off, peak-hour cover (weekends, wedding season)', 'Salon manager', 5, 9),
            t('Hair colour and chemical treatment refresher with patch-test rules', 'Senior stylist', 8, 14, { milestone: 'team' }),
            t('Spa and massage technique standards; client comfort and privacy', 'Skin & spa therapist', 8, 14, { milestone: 'team' }),
            t('Nail hygiene and gel-curing training', 'Nail technician', 9, 14, { milestone: 'team' }),
            t('Client consultation script: needs, allergies, skin/hair type, aftercare', 'Salon manager', 10, 16, { milestone: 'team' }),
            t('Sign off each staff member on their services', 'Salon manager', 16, 18, { milestone: 'team', priority: 'high' }),
          ],
        },
        {
          name: 'Bookings & front desk',
          tasks: [
            t('Booking calendar per stylist and therapist, with service durations', 'Front desk', 7, 12, { priority: 'high' }),
            t('WhatsApp booking replies, reminders 24 hours before, and no-show rule', 'Front desk', 10, 15),
            t('Walk-in process and waiting-time board', 'Front desk', 12, 16),
            t('Client record card: history, colour formulas, allergies, preferences', 'Front desk', 12, 18),
            t('Payment, deposits for bridal bookings, and daily cash-up', 'Salon manager', 14, 20),
          ],
        },
        {
          name: 'Hygiene & safety',
          tasks: [
            t('Tool sterilisation routine (scissors, combs, nail tools) and logbook', 'Salon manager', 14, 20, { milestone: 'ready', priority: 'high' }),
            t('Fresh towels, gowns and disposable items per client', 'Inventory officer', 15, 20, { milestone: 'ready' }),
            t('Patch tests for colour and chemical services; record results', 'Senior stylist', 16, 22, { milestone: 'ready' }),
            t('Daily and weekly cleaning checklist: stations, spa rooms, pedicure chairs', 'Salon manager', 16, 22, { milestone: 'ready' }),
            t('First-aid kit and allergy-reaction steps posted for staff', 'Salon manager', 18, 24, { milestone: 'ready' }),
          ],
        },
        {
          name: 'Products & stock',
          tasks: [
            t('Back-bar stock: colours, developers, shampoos, masks, massage oils, nail gels', 'Inventory officer', 6, 14, { priority: 'high' }),
            t('Retail shelf: products clients can buy after their service', 'Inventory officer', 12, 20),
            t('Minimum stock levels and weekly reorder list', 'Inventory officer', 14, 22, { milestone: 'ready' }),
            t('Check expiry dates and store chemicals safely', 'Inventory officer', 20, 24, { milestone: 'ready' }),
          ],
        },
        {
          name: 'Bridal & event packages',
          tasks: [
            t('Bridal packages: trial, mehndi, barat and walima looks', 'Makeup artist', 8, 16),
            t('Pre-bridal skin and hair plan (4-6 weeks before the event)', 'Skin & spa therapist', 10, 18),
            t('Party and group bookings (bridesmaids, family) with on-site option', 'Salon manager', 14, 22),
            t('Bridal booking form with deposit, dates and look references', 'Front desk', 18, 24),
          ],
        },
        {
          name: 'Client experience',
          tasks: [
            t('Welcome routine: greeting, drink, consultation before every service', 'Front desk', 20, 26),
            t('Aftercare cards for colour, keratin, facials and gel nails', 'Senior stylist', 20, 26),
            t('Membership and loyalty: spa packages, every 5th visit offer', 'Salon manager', 24, 30),
            t('Soft launch: bookings open for regulars and friends', 'Salon manager', 27, 28, { milestone: 'open', priority: 'urgent' }),
            t('Feedback after each visit (WhatsApp) and handling complaints', 'Front desk', 28, 45),
            t('First month review: bookings per service, repeat clients, product sales', 'Salon manager', 55, 60, { milestone: 'review', priority: 'high' }),
          ],
        },
      ],
      fields: [
        { name: 'Service area', kind: 'select', options: ['Hair', 'Skin', 'Spa & massage', 'Nails', 'Makeup', 'Bridal', 'Front desk', 'Stock'] },
        { name: 'Station / room', kind: 'select', options: ['Hair station', 'Wash area', 'Facial room', 'Spa room', 'Nail bar', 'Makeup studio', 'Reception'] },
        { name: 'Checked by manager', kind: 'select', options: ['Not yet', 'Checked', 'Needs fixing'] },
      ],
      automations: [{ name: 'Tell the salon manager when something is done', trigger_kind: 'status_changed', trigger_value: 'done', action_kind: 'notify', action_value: 'role:Salon manager' }],
    },
  },
]

/** Starter templates grouped by category, in a stable order. */
export function templatesByCategory(list: ProjectTemplate[]): { category: string; items: ProjectTemplate[] }[] {
  const groups = new Map<string, ProjectTemplate[]>()
  for (const tp of list) {
    const c = tp.category ?? 'Other'
    groups.set(c, [...(groups.get(c) ?? []), tp])
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([category, items]) => ({ category, items }))
}

// ---------------------------------------------------------------------------
// Task templates
// ---------------------------------------------------------------------------

export interface TaskTemplate {
  id: string
  workspace_id: string
  name: string
  title: string
  description: string
  priority: Priority
  estimate_minutes: number | null
  created_by: string | null
}

async function taskTemplates(workspaceId: string | null): Promise<TaskTemplate[] | null> {
  let q = client().from('task_templates').select('*').order('name')
  if (workspaceId) q = q.eq('workspace_id', workspaceId)
  const res = await q
  if (isMissing(res.error)) return null
  return check<TaskTemplate[]>(res, 'load task templates')
}

async function saveTaskTemplate(t: Omit<TaskTemplate, 'id' | 'created_by'> & { id?: string }): Promise<void> {
  const { id, ...body } = t
  const res = id ? await client().from('task_templates').update(body).eq('id', id) : await client().from('task_templates').insert({ ...body, created_by: await me() })
  need(res.error)
  check(res, 'save this task template')
}

async function deleteTaskTemplate(id: string): Promise<void> {
  const rows = check<{ id: string }[]>(await client().from('task_templates').delete().eq('id', id).select('id'), 'delete this task template')
  if (rows.length === 0) throw new ApiError(403, 'Only the person who made it, or a manager, can delete it.')
}

// ---------------------------------------------------------------------------
// Recurring tasks
// ---------------------------------------------------------------------------

export type Frequency = 'daily' | 'weekly' | 'monthly'
export interface RecurringTask {
  id: string
  workspace_id: string | null
  project_id: string | null
  list_id: string | null
  title: string
  description: string
  priority: Priority
  estimate_minutes: number | null
  assignee_id: string | null
  frequency: Frequency
  weekday: number | null
  month_day: number | null
  due_after_days: number
  next_run: string
  last_run: string | null
  active: boolean
  created_by: string
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export function scheduleText(r: Pick<RecurringTask, 'frequency' | 'weekday' | 'month_day'>): string {
  if (r.frequency === 'daily') return 'Every day'
  if (r.frequency === 'weekly') return `Every ${WEEKDAYS[r.weekday ?? 1]}`
  const d = r.month_day ?? 1
  return `Every month on the ${d}${d === 1 || d === 21 ? 'st' : d === 2 || d === 22 ? 'nd' : d === 3 || d === 23 ? 'rd' : 'th'}`
}

async function recurring(): Promise<RecurringTask[] | null> {
  const res = await client().from('recurring_tasks').select('*').order('next_run')
  if (isMissing(res.error)) return null
  return check<RecurringTask[]>(res, 'load recurring tasks')
}

async function saveRecurring(r: Omit<RecurringTask, 'id' | 'created_by' | 'last_run' | 'workspace_id'> & { id?: string }): Promise<void> {
  const { id, ...body } = r
  const res = id ? await client().from('recurring_tasks').update(body).eq('id', id) : await client().from('recurring_tasks').insert({ ...body, created_by: await me() })
  need(res.error)
  check(res, 'save this recurring task')
}

async function deleteRecurring(id: string): Promise<void> {
  check(await client().from('recurring_tasks').delete().eq('id', id), 'delete this recurring task')
}

/** Creates the recurring tasks that are due (called when the app opens). Returns how many were made. */
async function runRecurring(): Promise<number> {
  const res = await client().rpc('run_recurring_tasks')
  if (res.error) return 0 // before migration 018, or offline: try again next time
  return Number(res.data ?? 0)
}

export const templates = {
  projectTemplates, saveProjectTemplate, deleteProjectTemplate, createFromTemplate,
  taskTemplates, saveTaskTemplate, deleteTaskTemplate,
  recurring, saveRecurring, deleteRecurring, runRecurring,
}
