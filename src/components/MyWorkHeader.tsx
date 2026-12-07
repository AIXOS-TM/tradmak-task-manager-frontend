// The "My work" header, like Teamwork: My tasks, My calendar, My timesheet, My projects, Activity.
import type { ReactNode } from 'react'
import PageHeader from './PageHeader'

export type MyWorkTab = 'tasks' | 'calendar' | 'timesheet' | 'projects' | 'activity'

const TABS: { id: MyWorkTab; label: string; to: string }[] = [
  { id: 'tasks', label: 'My tasks', to: '/dashboard' },
  { id: 'calendar', label: 'My calendar', to: '/calendar' },
  { id: 'timesheet', label: 'My timesheet', to: '/my-work/timesheet' },
  { id: 'projects', label: 'My projects', to: '/dashboard?tab=projects' },
  { id: 'activity', label: 'Activity', to: '/my-work/activity' },
]

/** True for every route that lives under "My work" (keeps the sidebar item lit). */
export function isMyWorkPath(pathname: string) {
  return pathname === '/dashboard' || pathname === '/calendar' || pathname.startsWith('/my-work')
}

export default function MyWorkHeader({ active, right, sub }: { active: MyWorkTab; right?: ReactNode; sub?: ReactNode }) {
  const current = TABS.find((t) => t.id === active)!
  return <PageHeader crumbs={[{ label: 'My work', to: '/dashboard' }, { label: current.label }]} icon="checkCircle" title="My work" tabs={TABS} active={active} right={right} sub={sub} />
}
