import { useState, type InputHTMLAttributes } from 'react'
import Icon from './Icon'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /** Controlled from outside, so two fields (password + confirm) show and hide together. */
  shown?: boolean
  onToggle?: () => void
}

/** A password field with an eye button to show or hide what was typed. */
export default function PasswordInput({ shown, onToggle, className, ...props }: Props) {
  const [ownShown, setOwnShown] = useState(false)
  const visible = shown ?? ownShown
  const toggle = onToggle ?? (() => setOwnShown((v) => !v))
  const label = visible ? 'Hide password' : 'Show password'
  return (
    <div className="password-field">
      <input {...props} className={className ?? 'input'} type={visible ? 'text' : 'password'} />
      <button type="button" className="password-toggle" onClick={toggle} aria-label={label} title={label}>
        <Icon name={visible ? 'eyeOff' : 'eye'} size={16} />
      </button>
    </div>
  )
}
