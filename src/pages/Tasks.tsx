import { useState } from 'react'
import { ErrorState, LoadingState } from '../components/States'
import TaskTable from '../components/TaskTable'
import { useApi } from '../lib/useApi'
import { workItems } from '../lib/workItems'
import '../styles/work-items.css'

/** /tasks — every project task you can see, in one table (like Teamwork's "All tasks"). */
export default function Tasks() {
  const [withDone, setWithDone] = useState(false)
  const tasks = useApi(() => workItems.allTasks(withDone), [withDone], true, { cache: 'all-tasks' })
  const projectCount = new Set((tasks.data ?? []).map((t) => t.project_id)).size

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>All tasks</h1>
          <p className="muted">
            {tasks.data ? `${tasks.data.length} tasks across ${projectCount} project${projectCount === 1 ? '' : 's'} you can see.` : 'Every project task you can see, in one place.'}
          </p>
        </div>
        <div className="page-header-actions">
          <label className="check-inline">
            <input type="checkbox" checked={withDone} onChange={(e) => setWithDone(e.target.checked)} /> Include completed
          </label>
        </div>
      </div>
      {tasks.error && !tasks.data ? (
        <div className="card">
          <ErrorState message={tasks.error} onRetry={tasks.reload} />
        </div>
      ) : !tasks.data ? (
        <div className="card">
          <LoadingState label="Loading tasks…" />
        </div>
      ) : (
        <TaskTable tasks={tasks.data} storageKey="all-tasks" emptyText="No tasks match these filters." />
      )}
    </div>
  )
}
