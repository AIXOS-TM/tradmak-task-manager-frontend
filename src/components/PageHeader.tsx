// Teamwork-style page header: breadcrumb, icon + title, underline tabs, controls on the right,
// and a 1px divider. Tabs are links (to) or buttons (onClick).
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Icon, { type IconName } from './Icon'

export interface Crumb {
  label: string
  to?: string
}
export interface HeaderTab {
  id: string
  label: ReactNode
  to?: string
  onClick?: () => void
  count?: number
  hidden?: boolean
}

export default function PageHeader({
  crumbs,
  icon,
  title,
  titleExtra,
  tabs,
  active,
  right,
  sub,
  eyebrow,
  noDivider = false,
}: {
  /** After "Home". */
  crumbs?: Crumb[] | null
  icon?: IconName | ReactNode
  title: ReactNode
  /** Star, menu… next to the title. */
  titleExtra?: ReactNode
  tabs?: HeaderTab[]
  active?: string
  right?: ReactNode
  sub?: ReactNode
  /** Small line above the title (Home's date). Pass crumbs={null} to hide the breadcrumb. */
  eyebrow?: ReactNode
  noDivider?: boolean
}) {
  return (
    <div className="ph">
      {eyebrow && <p className="ph-eyebrow">{eyebrow}</p>}
      {crumbs !== null && (
      <nav className="crumbs small" aria-label="Breadcrumb">
        <Link to="/home">
          <Icon name="home" size={13} /> Home
        </Link>
        {(crumbs ?? []).map((c, i) => (
          <span key={i} className="crumb">
            <Icon name="chevronRight" size={12} />
            {c.to && i < (crumbs?.length ?? 0) - 1 ? <Link to={c.to}>{c.label}</Link> : <span aria-current={i === (crumbs?.length ?? 0) - 1 ? 'page' : undefined}>{c.label}</span>}
          </span>
        ))}
      </nav>
      )}
      <div className={`ph-bar ${noDivider ? 'no-divider' : ''} ${crumbs === null ? 'ph-hero' : ''}`}>
        <h1 className="ph-title">
          {icon && (typeof icon === 'string' ? <Icon name={icon as IconName} size={20} /> : icon)}
          <span className="ph-title-text">{title}</span>
          {titleExtra}
        </h1>
        {tabs && tabs.some((t) => !t.hidden) && (
          <div className="ph-tabs" role="tablist">
            {tabs
              .filter((t) => !t.hidden)
              .map((t) =>
                t.to ? (
                  <Link key={t.id} to={t.to} role="tab" aria-selected={t.id === active} className={`ph-tab ${t.id === active ? 'active' : ''}`}>
                    {t.label}
                    {!!t.count && <span className="ph-count">{t.count}</span>}
                  </Link>
                ) : (
                  <button key={t.id} type="button" role="tab" aria-selected={t.id === active} className={`ph-tab ${t.id === active ? 'active' : ''}`} onClick={t.onClick}>
                    {t.label}
                    {!!t.count && <span className="ph-count">{t.count}</span>}
                  </button>
                ),
              )}
          </div>
        )}
        {right && <div className="ph-right">{right}</div>}
      </div>
      {sub && <div className="ph-sub">{sub}</div>}
    </div>
  )
}
