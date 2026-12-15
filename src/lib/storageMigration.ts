/**
 * One-time move of saved settings from the old "tradmak." localStorage keys to "workcue.",
 * so the rename keeps each person's theme and desktop-notification choice.
 * Old page-cache entries are dropped; they refill from the server.
 */
const MOVES: [string, string][] = [
  ['tradmak.theme', 'workcue.theme'],
  ['tradmak.desktopNotifications', 'workcue.desktopNotifications'],
]

export function migrateStorage() {
  try {
    for (const [from, to] of MOVES) {
      const v = localStorage.getItem(from)
      if (v === null) continue
      if (localStorage.getItem(to) === null) localStorage.setItem(to, v)
      localStorage.removeItem(from)
    }
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k?.startsWith('tradmak.cache.')) localStorage.removeItem(k)
    }
  } catch {
    // storage unavailable: nothing to move
  }
}
