import { useEffect, useRef, useState } from 'react'
import { manualInstallSteps, useInstallApp } from '../lib/install'
import Icon from './Icon'

/**
 * "Download app" on the front page. Opens the browser's install dialog when it can; otherwise
 * shows the steps for this browser. Hidden inside the installed app itself.
 */
export default function InstallAppButton({ className }: { className: string }) {
  const { canPrompt, installed, install } = useInstallApp()
  const [help, setHelp] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!help) return
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setHelp(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [help])
  if (installed) return null

  const onClick = async () => {
    if (canPrompt) await install()
    else setHelp((h) => !h)
  }
  return (
    <div className="install-app" ref={ref}>
      <button type="button" className={className} onClick={() => void onClick()} aria-expanded={canPrompt ? undefined : help}>
        <Icon name="download" size={16} /> Download app
      </button>
      {help && (
        <div className="install-app-help" role="note">
          <strong>Install WorkCUE on your computer</strong>
          <p>{manualInstallSteps()}</p>
          <p className="install-app-note">It opens in its own window, with an icon on your desktop and taskbar.</p>
        </div>
      )}
    </div>
  )
}
