import { useRef, useState } from 'react'

/**
 * A name that turns into a text field in place (double-click to start).
 * Enter or clicking away saves, Escape cancels; an empty name restores the default.
 */
export function InlineEdit({ value, onDone, className = '' }: { value: string; onDone: (v: string | null) => void; className?: string }) {
  const [v, setV] = useState(value)
  const opened = useRef(Date.now())
  let done = false
  const finish = (save: boolean) => {
    if (done) return
    done = true
    onDone(save ? v.trim() : null)
  }
  return (
    <input
      className={`inline-edit ${className}`}
      autoFocus
      value={v}
      draggable={false}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDragStart={(e) => e.preventDefault()}
      onBlur={(e) => {
        // Focus taken by code (a terminal) right after opening, not by the user: take it back.
        const to = e.relatedTarget as HTMLElement | null
        if (Date.now() - opened.current < 600 && (!to || to.classList.contains('xterm-helper-textarea'))) {
          const el = e.currentTarget
          requestAnimationFrame(() => el.isConnected && el.focus())
          return
        }
        finish(true)
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
    />
  )
}
