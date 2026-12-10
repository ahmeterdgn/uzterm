import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/app.css'
import { App } from './App'
import './lib/agentTools'
import { uz } from './api'

// Anything that holds the page up for a second or more goes in app.log, with
// whatever was dropped just before, so a freeze can be traced afterwards.
try {
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (e.duration >= 1000) void uz.app.log('long task', { ms: Math.round(e.duration) })
  }).observe({ type: 'longtask', buffered: true })
} catch {
  // not available
}

/** A render error must never leave a blank window: show it and offer a reload. Sessions live on in the background service. */
class Guard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    console.error('UzTerm render error', error)
    void uz.app.log('render error', { message: String(error.message || error).slice(0, 300) })
  }
  render() {
    const e = this.state.error
    if (!e) return this.props.children
    const tr = navigator.language.toLowerCase().startsWith('tr')
    return (
      <div className="boot-screen crash">
        <h2>{tr ? 'Arayüzde bir hata oldu' : 'The interface hit an error'}</h2>
        <p>{tr ? 'Oturumların arka planda çalışmaya devam ediyor, hiçbiri kapanmadı.' : 'Your sessions keep running in the background; none were closed.'}</p>
        <code>{String(e.message || e)}</code>
        <button className="btn primary" onClick={() => location.reload()}>
          {tr ? 'Yeniden yükle' : 'Reload'}
        </button>
      </div>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <Guard>
    <App />
  </Guard>
)
