import { useEffect, useRef, useState, type FormEvent } from 'react'
import { errorText } from '../../state/userText.ts'
import { ArrowLeft, ArrowRight, Camera, ExternalLink, Globe, Monitor, Plus, RotateCw, Smartphone, TerminalSquare, X } from 'lucide-react'
import type { WorkspaceBrowserState } from '@ghost-bot/shared-types/ipc'
import { browserAddress } from './browserAddress.ts'
import { attachFilesEvent, type AttachRequest } from '../Attachments.tsx'
import { shotFile } from './browserShot.ts'
import { useBrowserViewport } from './workspaceBrowserViewport.ts'
import './workspace-browser.css'

export interface WorkspaceBrowserTabProps {
  visible: boolean
  isMockMode: boolean
}

function saveShot(dataUrl: string, title?: string) {
  const link = Object.assign(document.createElement('a'), { href: dataUrl, download: shotFile(dataUrl, title).name })
  link.click()
}
async function copyShot(dataUrl: string): Promise<string> {
  try {
    // The clipboard takes only PNG.
    const picture = await createImageBitmap(shotFile(dataUrl))
    const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height })
    canvas.getContext('2d')!.drawImage(picture, 0, 0)
    const png = await new Promise<Blob>((done, fail) => canvas.toBlob(blob => blob ? done(blob) : fail(new Error('No picture')), 'image/png'))
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    return 'Copied.'
  } catch {
    return 'Could not copy the image.'
  }
}
/** Hands the picture to the chat box as an attachment (App listens and says when it is there). */
function attachToChat(dataUrl: string, title: string | undefined, tell: (note: string) => void) {
  let answered = false
  const done = (refused?: string) => { answered = true; tell(refused ?? 'Attached to the chat.') }
  window.dispatchEvent(new CustomEvent<AttachRequest>(attachFilesEvent, { detail: { files: [shotFile(dataUrl, title)], done } }))
  if (!answered) tell('Attaching…')
}

export function WorkspaceBrowserTab({ visible, isMockMode }: WorkspaceBrowserTabProps) {
  const bridge = typeof window !== 'undefined' ? window.ghostBot : undefined
  const supported = Boolean(
    bridge &&
      typeof bridge.workspaceBrowserCommand === 'function' &&
      typeof bridge.setWorkspaceBrowserBounds === 'function' &&
      typeof bridge.captureWorkspaceBrowser === 'function' &&
      typeof bridge.onWorkspaceBrowserState === 'function',
  )

  const [browserState, setBrowserState] = useState<WorkspaceBrowserState>({
    active: null,
    tabs: [],
  })
  const [urlInput, setUrlInput] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null)
  const [showConsole, setShowConsole] = useState(false)
  const [shotNote, setShotNote] = useState('')
  const addressRef = useRef<HTMLInputElement>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const navigationPending = useRef(false)
  const [opening, setOpening] = useState(false)

  const activeTab =
    browserState.tabs.find((t) => t.id === browserState.active) ?? browserState.tabs[0] ?? null

  useEffect(() => {
    if (!visible || !supported || !bridge) return
    let current = true
    let receivedUpdate = false
    const unsub = bridge.onWorkspaceBrowserState((next) => {
      receivedUpdate = true
      setBrowserState(next)
      if (next.focusAddress) {
        addressRef.current?.focus()
        addressRef.current?.select()
      }
    })
    void bridge.workspaceBrowserCommand({ kind: 'state' }).then(initial => {
      if (current && !receivedUpdate) setBrowserState(initial)
    }).catch((err: unknown) => {
      if (current) setLocalError(errorText(err, 'Browser state unavailable.'))
    })
    return () => { current = false; unsub() }
  }, [bridge, supported, visible])

  useEffect(() => {
    if (!visible) return
    setUrlInput(activeTab?.url ?? '')
    setScreenshotUrl(null)
  }, [activeTab?.id, activeTab?.url, visible])

  useBrowserViewport(bridge, viewportRef, supported && visible && Boolean(activeTab?.url))

  if (!supported || !bridge) {
    return (
      <section className="gb-workspace-placeholder" data-testid="workspace-browser-unavailable">
        <div className="gb-workspace-placeholder-head">
          <strong style={{ fontSize: '13px' }}>Browser</strong>
          <span className="gb-badge">Unavailable</span>
        </div>
        <p className="gb-muted" style={{ margin: 0, fontSize: '12.5px' }}>
          Isolated Electron WebContentsView browser bridge is not available in this environment.
          {isMockMode ? ' (Mock browser preview is disabled.)' : ''}
        </p>
      </section>
    )
  }

  const runCommand = async (cmd: Parameters<typeof bridge.workspaceBrowserCommand>[0]) => {
    setLocalError(null)
    try {
      await bridge.workspaceBrowserCommand(cmd)
    } catch (err) {
      setLocalError(errorText(err, 'Browser command failed.'))
    }
  }

  const goTo = async (value: string) => {
    const url = browserAddress(value)
    if (!url || navigationPending.current) return
    navigationPending.current = true
    setOpening(true)
    setLocalError(null)
    setScreenshotUrl(null)
    try {
      const targetId = activeTab?.id ?? (await bridge.workspaceBrowserCommand({ kind: 'new' })).active
      if (!targetId) throw new Error('Could not open a browser tab.')
      await bridge.workspaceBrowserCommand({ kind: 'navigate', tabId: targetId, url })
    } catch (err) {
      setLocalError(errorText(err, 'Browser navigation failed.'))
    } finally {
      navigationPending.current = false
      setOpening(false)
    }
  }

  const handleNavigate = async (event: FormEvent) => {
    event.preventDefault()
    await goTo(urlInput)
  }

  const handleScreenshot = async () => {
    if (!activeTab) return
    setLocalError(null)
    try {
      const dataUrl = await bridge.captureWorkspaceBrowser(activeTab.id)
      setScreenshotUrl(dataUrl)
      setShotNote('')
    } catch (err) {
      setLocalError(errorText(err, 'Screenshot failed.'))
    }
  }

  return (
    <div className="gb-browser-tab" data-testid="workspace-browser-tab" onKeyDown={event => {
      const key = event.key.toLowerCase()
      if (event.defaultPrevented || event.repeat || event.altKey || event.shiftKey) return
      if (key !== 'f5' && (!(event.ctrlKey || event.metaKey) || !['l', 't', 'w', 'r'].includes(key))) return
      event.preventDefault()
      if (key === 'l') { addressRef.current?.focus(); addressRef.current?.select() }
      else if (key === 't') void runCommand({ kind: 'new' }).then(() => addressRef.current?.focus())
      else if (activeTab) void runCommand({ kind: key === 'w' ? 'close' : 'reload', tabId: activeTab.id })
    }}>
      <div className="gb-browser-tabs-bar" role="tablist" aria-label="Browser tabs">
        {browserState.tabs.map((tab, idx) => {
          const isActive = tab.id === activeTab?.id
          return (
            <div
              key={tab.id}
              className={`gb-browser-tab-pill${isActive ? ' active' : ''}`}
              data-testid={`browser-tab-${idx}`}
            >
              <Globe size={11} aria-hidden="true" style={{ flexShrink: 0, opacity: 0.7 }} />
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                className="gb-browser-tab-title"
                style={{ padding: 0, border: 0, background: 'transparent', fontSize: 'inherit' }}
                onClick={() => void runCommand({ kind: 'select', tabId: tab.id })}
                title={tab.url || 'New tab'}
              >
                {tab.title || tab.url || `New Tab ${idx + 1}`}
              </button>
              <button
                type="button"
                aria-label={`Close browser tab ${idx + 1}`}
                className="gb-browser-tab-close"
                onClick={() => void runCommand({ kind: 'close', tabId: tab.id })}
              >
                ×
              </button>
            </div>
          )
        })}
        <button
          type="button"
          className="gb-browser-icon-btn"
          style={browserState.tabs.length === 0 ? { width: 'auto', padding: '0 8px', gap: 4, fontSize: 11.5 } : undefined}
          onClick={() => void runCommand({ kind: 'new' })}
          disabled={browserState.tabs.length >= 4}
          aria-label="New browser tab"
          title={browserState.tabs.length >= 4 ? 'Four tabs is the most. Close one to open another.' : 'New tab'}
          data-testid="browser-new-tab-btn"
        >
          <Plus size={13} aria-hidden="true" />
          {browserState.tabs.length === 0 && <span>New tab</span>}
        </button>
      </div>

      <div className="gb-browser-toolbar">
        <form className="gb-browser-url-form" onSubmit={(e) => void handleNavigate(e)}>
          <input
            type="text"
            ref={addressRef}
            inputMode="search"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            maxLength={2048}
            className="gb-browser-url-input"
            aria-label="Search or enter a URL"
            data-testid="browser-url-input"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Search Google or enter a URL"
          />
          <button
            type="submit"
            className="gb-browser-go-btn"
            aria-label="Go"
            disabled={!urlInput.trim() || opening}
            data-testid="browser-go-btn"
          >
            Go
          </button>
        </form>
        <div className="gb-browser-tools" role="group" aria-label="Browser controls">
          <button
            type="button"
            className="gb-browser-icon-btn"
            disabled={!activeTab?.back}
            onClick={() => activeTab && void runCommand({ kind: 'back', tabId: activeTab.id })}
            aria-label="Browser back"
            title="Back"
            data-testid="browser-back-btn"
          >
            <ArrowLeft size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="gb-browser-icon-btn"
            disabled={!activeTab?.forward}
            onClick={() => activeTab && void runCommand({ kind: 'forward', tabId: activeTab.id })}
            aria-label="Browser forward"
            title="Forward"
            data-testid="browser-forward-btn"
          >
            <ArrowRight size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="gb-browser-icon-btn"
            disabled={!activeTab}
            onClick={() =>
              activeTab &&
              void runCommand({
                kind: activeTab.loading ? 'stop' : 'reload',
                tabId: activeTab.id,
              })
            }
            aria-label={activeTab?.loading ? 'Stop loading' : 'Reload page'}
            title={activeTab?.loading ? 'Stop' : 'Reload'}
            data-testid="browser-reload-btn"
          >
            {activeTab?.loading ? <X size={14} aria-hidden="true" /> : <RotateCw size={13} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="gb-browser-icon-btn"
            disabled={!activeTab}
            aria-pressed={activeTab?.preset === 'mobile'}
            onClick={() =>
              activeTab &&
              void runCommand({
                kind: 'viewport',
                tabId: activeTab.id,
                preset: activeTab.preset === 'desktop' ? 'mobile' : 'desktop',
              })
            }
            aria-label="Toggle desktop or mobile viewport"
            title={activeTab?.preset === 'mobile' ? 'Mobile viewport (switch to Desktop)' : 'Desktop viewport (switch to Mobile)'}
            data-testid="browser-viewport-btn"
          >
            {activeTab?.preset === 'mobile' ? <Smartphone size={14} aria-hidden="true" /> : <Monitor size={14} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="gb-browser-icon-btn"
            disabled={!activeTab?.url || activeTab.loading || Boolean(activeTab.error) || /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(activeTab.url)}
            onClick={() => activeTab && void runCommand({ kind: 'open-system', tabId: activeTab.id })}
            aria-label="Open current page in system browser"
            title="Open public page in your system browser (separate session)"
            data-testid="browser-open-system-btn"
          >
            <ExternalLink size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="gb-browser-icon-btn"
            disabled={!activeTab?.url}
            onClick={() => void handleScreenshot()}
            aria-label="Capture browser screenshot"
            title="Capture screenshot"
            data-testid="browser-screenshot-btn"
          >
            <Camera size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="gb-browser-icon-btn gb-browser-console-toggle"
            aria-pressed={showConsole}
            onClick={() => setShowConsole((prev) => !prev)}
            aria-label="Toggle browser console"
            title={`Console (${activeTab?.console.length ?? 0})`}
            data-testid="browser-console-btn"
          >
            <TerminalSquare size={14} aria-hidden="true" />
            {(activeTab?.console.length ?? 0) > 0 && <span>{activeTab?.console.length}</span>}
          </button>
        </div>
      </div>

      {(localError || activeTab?.error) && (
        <div className="gb-browser-error" role="alert" data-testid="browser-error-banner">
          {localError ?? activeTab?.error}
        </div>
      )}

      {activeTab?.loading && (
        <div className="gb-muted" style={{ fontSize: 11.5 }} data-testid="browser-loading-status">
          Loading {activeTab.url}...
        </div>
      )}

      <div ref={viewportRef} className="gb-browser-viewport" data-testid="browser-viewport">
        {!activeTab?.url && (
          <div className="gb-browser-empty-home">
            <Globe size={20} strokeWidth={1.6} aria-hidden="true" />
            <p className="gb-muted">
              Search by keyword or open an HTTP/HTTPS address. For a local preview, enter its localhost URL.
            </p>
            <div className="gb-browser-quick-links">
              {['http://127.0.0.1:3000', 'http://127.0.0.1:5173', 'http://localhost:8080'].map((quickUrl) => (
                <button
                  key={quickUrl}
                  type="button"
                  className="gb-btn-outline"
                  style={{ fontSize: 11, padding: '3px 8px', borderRadius: 999 }}
                  disabled={opening}
                  onClick={() => { setUrlInput(quickUrl); void goTo(quickUrl) }}
                >
                  {quickUrl.replace(/^https?:\/\//, '')}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {screenshotUrl && (
        <div className="gb-browser-shot" data-testid="browser-screenshot-preview">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="gb-section-label" style={{ margin: 0 }}>
              Screenshot
            </span>
            <div className="gb-browser-shot-actions">
              <button type="button" className="gb-workspace-icon-btn" onClick={() => saveShot(screenshotUrl, activeTab?.title)}>Save</button>
              <button type="button" className="gb-workspace-icon-btn" onClick={() => void copyShot(screenshotUrl).then(setShotNote)}>Copy</button>
              <button type="button" className="gb-workspace-icon-btn" onClick={() => attachToChat(screenshotUrl, activeTab?.title, setShotNote)}>Attach to chat</button>
              <button type="button" className="gb-workspace-icon-btn" onClick={() => setScreenshotUrl(null)}>Dismiss</button>
            </div>
          </div>
          {shotNote && <span role="status" className="gb-muted">{shotNote}</span>}
          <img src={screenshotUrl} alt="Captured browser preview" />
        </div>
      )}

      {showConsole && (
        <div className="gb-browser-console" data-testid="browser-console-panel">
          {!activeTab || activeTab.console.length === 0 ? (
            <span className="gb-muted">No console events recorded.</span>
          ) : (
            activeTab.console.map((entry, idx) => (
              <div key={`${entry.time}-${idx}`} className="gb-browser-console-line" data-level={entry.level}>
                <span className="gb-muted">{new Date(entry.time).toLocaleTimeString()} {entry.level}</span> {entry.text || '(no text)'}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
