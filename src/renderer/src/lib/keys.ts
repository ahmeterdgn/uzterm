// Shortcuts handled by the app itself rather than sent to the terminal.
// Most live in the native menu; these are the ones a menu can't express twice.

import { cycleTab, openOverlay, selectTab, useApp } from '../store/app'

const MAC = navigator.platform.indexOf('Mac') !== -1

/** ⌘ on the Mac, Ctrl elsewhere. */
const modOf = (e: KeyboardEvent): boolean => e.metaKey || (e.ctrlKey && !MAC)

export function isAppShortcut(e: KeyboardEvent): boolean {
  const mod = modOf(e)
  if (mod && e.shiftKey && (e.key === 'p' || e.key === 'P')) return true
  if (mod && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) return true
  if (e.ctrlKey && e.key === 'Tab') return true
  return false
}

/** Global keydown handler (capture phase) for the shortcuts above. */
export function handleAppKey(e: KeyboardEvent): void {
  if (e.type !== 'keydown' || !isAppShortcut(e)) return
  const mod = modOf(e)
  e.preventDefault()
  e.stopPropagation()
  if (mod && e.shiftKey && (e.key === 'p' || e.key === 'P')) openOverlay({ type: 'palette' })
  else if (mod && /^[1-9]$/.test(e.key)) {
    const tabs = useApp.getState().tabs
    const n = +e.key
    const tab = n === 9 ? tabs[tabs.length - 1] : tabs[n - 1]
    if (tab) selectTab(tab.id)
  } else if (e.key === 'Tab') cycleTab(e.shiftKey ? -1 : 1)
}
