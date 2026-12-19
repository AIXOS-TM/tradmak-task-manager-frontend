/**
 * "Download app": WorkCUE installs as a desktop app (PWA) from Chrome and Edge, using
 * public/manifest.webmanifest. The browser fires `beforeinstallprompt` once, early, so it is
 * caught here at startup (imported by main.tsx) and kept until someone clicks the button.
 */
import { useEffect, useState } from 'react'

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
const CHANGE = 'workcue:install-change'

/** Running as the installed app (its own window), not in a browser tab. */
export const isInstalledApp = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // we show our own button instead of the browser's mini bar
    deferred = e as InstallPromptEvent
    window.dispatchEvent(new Event(CHANGE))
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    window.dispatchEvent(new Event(CHANGE))
  })
}

/**
 * canPrompt: the browser will show its install dialog when install() is called.
 * Otherwise (Firefox, Safari, already installed in this browser) show the manual steps.
 */
export function useInstallApp() {
  const [canPrompt, setCanPrompt] = useState(() => deferred !== null)
  const [installed, setInstalled] = useState(isInstalledApp)
  useEffect(() => {
    const update = () => {
      setCanPrompt(deferred !== null)
      setInstalled(isInstalledApp())
    }
    window.addEventListener(CHANGE, update)
    return () => window.removeEventListener(CHANGE, update)
  }, [])
  const install = async (): Promise<boolean> => {
    if (!deferred) return false
    const e = deferred
    await e.prompt()
    const { outcome } = await e.userChoice
    deferred = null
    setCanPrompt(false)
    return outcome === 'accepted'
  }
  return { canPrompt, installed, install }
}

/** What to do by hand when the browser can't show its own install dialog. */
export function manualInstallSteps(): string {
  const ua = navigator.userAgent
  if (/Edg\//.test(ua)) return 'In Edge, open the menu (…) → Apps → Install WorkCUE.'
  if (/Chrome\//.test(ua)) return 'In Chrome, click the install icon at the right end of the address bar, or open the menu (⋮) → Cast, save and share → Install page as app.'
  if (/Safari\//.test(ua) && /Macintosh/.test(ua)) return 'In Safari, choose File → Add to Dock.'
  return 'Open WorkCUE in Chrome or Edge to install it as a desktop app.'
}
