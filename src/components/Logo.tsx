/**
 * The WorkCUE logo mark: an open "C" (the cue, the conversation) with a
 * highlighter-yellow tick leaving through its gap (the task it becomes).
 * The same drawing is used for public/icon.svg and the app icons.
 */
export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className ? `logo-mark ${className}` : 'logo-mark'}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="15" fill="#4461d7" />
      <path d="M39.6 44.5A15 15 0 1 1 39.6 21.5" fill="none" stroke="#fff" strokeWidth="6.5" strokeLinecap="round" />
      <polyline points="22 33 28 39 47 24" fill="none" stroke="#ffd95a" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
