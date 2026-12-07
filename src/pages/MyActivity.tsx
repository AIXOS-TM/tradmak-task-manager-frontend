import { useState } from 'react'
import MyWorkHeader from '../components/MyWorkHeader'
import { ActivityFeed } from './AdminActivity'
import { useCurrentUser } from '../store/useApp'
import '../styles/admin.css'
import '../styles/work-items.css'

/** My work → Activity: what happened in your projects, or only what you did. */
export default function MyActivity() {
  const me = useCurrentUser()
  const [mine, setMine] = useState(false)
  return (
    <div className="page">
      <MyWorkHeader
        active="activity"
        right={
          <div className="segmented" role="group" aria-label="Whose activity">
            <button type="button" className={!mine ? 'active' : ''} aria-pressed={!mine} onClick={() => setMine(false)}>
              My projects
            </button>
            <button type="button" className={mine ? 'active' : ''} aria-pressed={mine} onClick={() => setMine(true)}>
              Only me
            </button>
          </div>
        }
      />
      <div className="card mw-card">
        <ActivityFeed key={String(mine)} workspaceId={null} actorId={mine ? me.id : null} />
      </div>
    </div>
  )
}
