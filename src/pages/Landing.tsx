import { LogoMark } from '../components/Logo'
import { Link, Navigate } from 'react-router-dom'
import Icon from '../components/Icon'
import InstallAppButton from '../components/InstallAppButton'
import { FullPageLoader } from '../components/States'
import { useAuth } from '../store/useApp'
import '../styles/landing.css'

const YEAR = new Date().getFullYear()

type IconName = Parameters<typeof Icon>[0]['name']

/**
 * The hero demo: a meeting transcript. Lines with a commitment are highlighted and sit next to
 * the task WorkCUE made from them; small talk gets no task.
 */
const TRANSCRIPT: {
  time: string
  who: string
  before?: string
  said: string
  after?: string
  task?: { title: string; due: string; initials: string; color: string }
}[] = [
  { time: '04:12', who: 'Sara', said: 'Numbers look good this month. Nice work, everyone.' },
  {
    time: '06:35',
    who: 'Omar',
    before: 'I’ll ',
    said: 'send the revised proposal to the client by Wednesday',
    after: '.',
    task: { title: 'Send the revised proposal to the client', due: 'Wed', initials: 'OK', color: '#d64575' },
  },
  {
    time: '09:02',
    who: 'Hina',
    before: 'I can ',
    said: 'share the onboarding checklist with the new hires on Thursday',
    after: '.',
    task: { title: 'Share the onboarding checklist', due: 'Thu', initials: 'HR', color: '#d98324' },
  },
  {
    time: '12:48',
    who: 'Bilal',
    before: 'Let’s ',
    said: 'book the launch review for Monday',
    after: ', I’ll send the invite.',
    task: { title: 'Book the launch review', due: 'Mon', initials: 'BA', color: '#4461d7' },
  },
  { time: '14:20', who: 'Sara', said: 'Great, that’s everything for today.' },
]

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'sparkles', title: 'Action items from every meeting', text: 'Paste a transcript or connect your recorder. AI lists who promised what and by when, and you approve the tasks.' },
  { icon: 'board', title: 'List, board and timeline', text: 'Plan each project as a simple list, a Kanban board or a timeline with milestones.' },
  { icon: 'clock', title: 'Time and timesheets', text: 'Track time on any task and send your week to your manager for approval.' },
  { icon: 'message', title: 'Chat next to the work', text: 'Channels and direct messages, with @mentions that open the task you are talking about.' },
  { icon: 'layers', title: 'Templates and repeating tasks', text: 'Start projects from templates, and let daily, weekly or monthly tasks create themselves.' },
  { icon: 'table', title: 'Reports and workload', text: 'See overdue work, budgets and who has too much on their plate, across every project.' },
]

const STEPS: { title: string; text: string }[] = [
  { title: 'Bring in the meeting', text: 'Paste the transcript, or let your meeting recorder send it.' },
  { title: 'Check what AI found', text: 'Each commitment comes back with an owner and a due date. Keep the ones you want.' },
  { title: 'Track it to done', text: 'The tasks land in the right project, and everyone sees what is late.' },
]

/** The public front page: what WorkCUE does, and the way in (log in or request access). */
export default function Landing() {
  const { status, session } = useAuth()
  // Already signed in: the app is what they came for.
  if (status === 'ready' || status === 'needs_access') return <Navigate to="/dashboard" replace />
  // Signed in and still loading the account: don't flash the front page before the redirect.
  if (session && status === 'loading') return <FullPageLoader label="Opening WorkCUE…" />

  const found = TRANSCRIPT.filter((l) => l.task).length

  return (
    <div className="landing">
      <header className="ln-nav">
        <div className="ln-wrap ln-nav-inner">
          <Link to="/" className="ln-brand" aria-label="WorkCUE home">
            <LogoMark size={30} />
            WorkCUE
          </Link>
          <nav className="ln-links" aria-label="Sections">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
          </nav>
          <div className="ln-nav-actions">
            <InstallAppButton className="ln-btn ln-btn-quiet ln-install" />
            <Link to="/login" className="ln-btn ln-btn-quiet">
              Log in
            </Link>
            <Link to="/login?mode=signup" className="ln-btn ln-btn-primary">
              Request access
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="ln-hero">
          <div className="ln-wrap">
            <div className="ln-hero-copy">
              <h1>Turn meetings into work that gets done</h1>
              <p>
                WorkCUE picks out the commitments people make in your meetings and turns them into tasks with an owner and a due date. The rest of
                your projects live in the same place.
              </p>
              <div className="ln-actions">
                <Link to="/login?mode=signup" className="ln-btn ln-btn-primary ln-btn-lg">
                  Request access
                </Link>
                <Link to="/login" className="ln-btn ln-btn-outline ln-btn-lg">
                  Log in
                </Link>
              </div>
            </div>

            <figure className="ln-demo" aria-label="Example: a meeting transcript where each promise became a task">
              <figcaption className="ln-demo-head">
                <span>
                  <Icon name="mic" size={15} /> Weekly sync, 23 min
                </span>
                <span className="ln-demo-found">
                  <Icon name="sparkles" size={15} /> {found} tasks found
                </span>
              </figcaption>
              <ol className="ln-transcript">
                {TRANSCRIPT.map((l, i) => (
                  <li key={l.time} className={l.task ? 'ln-line has-task' : 'ln-line'} style={{ ['--i' as string]: i }}>
                    <div className="ln-said">
                      <span className="ln-time">{l.time}</span>
                      <p>
                        <strong>{l.who}</strong>
                        {l.before ?? ''}
                        {l.task ? <mark>{l.said}</mark> : l.said}
                        {l.after ?? ''}
                      </p>
                    </div>
                    {l.task && (
                      <div className="ln-task">
                        <span className="ln-task-check" aria-hidden="true" />
                        <span className="ln-task-title">{l.task.title}</span>
                        <span className="ln-task-due">{l.task.due}</span>
                        <span className="ln-task-owner" style={{ background: l.task.color }}>
                          {l.task.initials}
                        </span>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </figure>
          </div>
        </section>

        <section className="ln-features" id="features">
          <div className="ln-wrap">
            <div className="ln-section-head">
              <h2>One place for everything after the meeting</h2>
              <p>Projects, tasks, time and team chat, so the work doesn’t get split across five tools.</p>
            </div>
            <ul className="ln-feature-list">
              {FEATURES.map((f) => (
                <li key={f.title}>
                  <Icon name={f.icon} size={20} />
                  <div>
                    <h3>{f.title}</h3>
                    <p>{f.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="ln-how" id="how">
          <div className="ln-wrap">
            <div className="ln-section-head">
              <h2>From conversation to done</h2>
              <p>The decisions are already made in your meetings. WorkCUE makes sure they happen.</p>
            </div>
            <ol className="ln-steps">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="ln-step-num">{i + 1}</span>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="ln-cta">
          <div className="ln-wrap ln-cta-inner">
            <div>
              <h2>Your next meeting is already full of tasks</h2>
              <p>Ask for access and your admin will add you to your team.</p>
            </div>
            <div className="ln-actions">
              <Link to="/login?mode=signup" className="ln-btn ln-btn-primary ln-btn-lg">
                Request access
              </Link>
              <Link to="/login" className="ln-btn ln-btn-outline ln-btn-lg">
                Log in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="ln-footer">
        <div className="ln-wrap ln-footer-inner">
          <span className="ln-brand">
            <LogoMark size={24} />
            WorkCUE
          </span>
          <span>© {YEAR} WorkCUE</span>
          <Link to="/login">Log in</Link>
        </div>
      </footer>
    </div>
  )
}
