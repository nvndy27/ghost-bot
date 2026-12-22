import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { AgentUsage, GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import { formatUsageWindowLabel } from '../state/providerCatalog.ts'
import claude from './runtime/claude.svg'
import codex from './runtime/codex.svg'
import antigravity from './runtime/antigravity.svg'

const accounts = { claude: { name: 'Claude', icon: claude }, antigravity: { name: 'Antigravity', icon: antigravity }, codex: { name: 'ChatGPT', icon: codex } }

/** "resets in 2h 14m" for a timestamp; a CLI's own wording is kept without its time zone. */
export function formatReset(resets: string | null, now = Date.now()): string {
  if (!resets) return ''
  const at = /^\d{4}-\d\d-\d\dT/.test(resets) ? Date.parse(resets) : NaN
  if (Number.isNaN(at)) return `resets ${resets.replace(/\s*\([^)]*\)$/, '')}`
  const minutes = Math.max(0, Math.round((at - now) / 60_000))
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor(minutes / 60)]
  return `resets in ${days ? `${days}d ${hours % 24}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`}`
}

function Bar({ used, label }: { used: number; label: string }) {
  return <span className="wt-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used)}
    data-full={used >= 80 || undefined}><i style={{ width: `${Math.min(100, Math.max(0, used))}%` }} /></span>
}

function useUsage(bridge: GhostBotBridge) {
  const [usage, setUsage] = useState<AgentUsage[]>([])
  const [loading, setLoading] = useState(false)
  const [updated, setUpdated] = useState('')
  const load = useCallback(async () => {
    setLoading(true)
    const [clis, chatgpt] = await Promise.all([
      bridge.getAgentUsage?.().catch(() => []) ?? [],
      bridge.getRuntimeSnapshot?.().then(snapshot => snapshot.usageWindows).catch(() => []) ?? [],
    ])
    const windows = chatgpt.flatMap(item => item.usedPercent === null ? []
      : [{ label: formatUsageWindowLabel(item.label), usedPercent: item.usedPercent, resets: item.resetAt ?? null }])
    setUsage([...clis, ...(windows.length ? [{ agent: 'codex' as const, windows }] : [])])
    setUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
    setLoading(false)
  }, [bridge])
  useEffect(() => {
    void load()
    const timer = setInterval(() => { if (!document.hidden) void load() }, 5 * 60_000)
    return () => clearInterval(timer)
  }, [load])
  return { usage, loading, updated, load }
}

function Accounts({ usage }: { usage: AgentUsage[] }) {
  return <>{usage.map(item => <div key={item.agent} className="wt-usage-provider">
    <div className="wt-usage-name"><img src={accounts[item.agent].icon} alt="" data-agent={item.agent} width={15} height={15} /><strong>{accounts[item.agent].name}</strong></div>
    {item.windows.map(window => <div key={window.label} className="wt-usage-row">
      <div>{window.label}</div>
      <div>{Math.round(window.usedPercent)}% used</div>
      <Bar used={window.usedPercent} label={`${accounts[item.agent].name} ${window.label}`} />
      <small>{formatReset(window.resets)}</small>
    </div>)}
  </div>)}</>
}

/** The plan limits for a narrow side panel: one full-width bar per window. */
export function UsageList({ bridge }: { bridge: GhostBotBridge }) {
  const { usage, loading } = useUsage(bridge)
  if (!usage.length) return <p className="gb-muted">{loading ? 'Checking…' : 'No plan limit reported yet.'}</p>
  return <div className="gb-usage">{usage.map(item => <div key={item.agent} className="gb-usage-account">
    <div className="gb-usage-name"><img src={accounts[item.agent].icon} alt="" data-agent={item.agent} width={14} height={14} />{accounts[item.agent].name}</div>
    {item.windows.map(window => <div key={window.label} className="gb-usage-window">
      <span>{window.label}</span><strong>{Math.round(window.usedPercent)}%</strong>
      <Bar used={window.usedPercent} label={`${accounts[item.agent].name} ${window.label}`} />
      <small>{formatReset(window.resets)}</small>
    </div>)}
  </div>)}</div>
}

/** The same numbers as the status bar, on the Settings page. */
export function UsagePage({ bridge }: { bridge: GhostBotBridge }) {
  const { usage, loading, updated, load } = useUsage(bridge)
  return <div className="gb-settings-pane">
    <div className="gb-settings-pane-head">
      <div>
        <h2 className="gb-settings-heading">Usage</h2>
        <p className="gb-settings-subheading">Plan limits reported by each official tool.</p>
      </div>
      <button type="button" className="wt-action" disabled={loading} onClick={() => void load()}><RefreshCw size={13} aria-hidden="true" /> Refresh</button>
    </div>
    <div className="wt-usage-page">
      <Accounts usage={usage} />
      {!usage.length && <p>{loading ? 'Checking…' : 'No signed-in tool reports a limit yet. Sign in to Claude Code, Codex or Antigravity.'}</p>}
      {updated && <small>Updated {updated}</small>}
    </div>
  </div>
}

/** Quota of each connected account, as its own official tool reports it: a chip per account, details on demand. */
export function UsageMeter({ bridge }: { bridge: GhostBotBridge }) {
  const { usage, loading, updated, load } = useUsage(bridge)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', close, true)
    return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', close, true) }
  }, [open])
  if (!usage.length) return null
  return <div className="wt-usage-root" ref={root}>
    <button type="button" className="wt-usage" aria-expanded={open} aria-haspopup="dialog" aria-label="Account usage" onClick={() => setOpen(value => !value)}>
      {usage.map(item => {
        const tightest = item.windows.reduce((a, b) => b.usedPercent > a.usedPercent ? b : a)
        const { name, icon } = accounts[item.agent]
        return <span key={item.agent} className="wt-usage-chip" title={`${name}: ${Math.round(tightest.usedPercent)}% of ${tightest.label} used`}>
          <img src={icon} alt={name} data-agent={item.agent} width={13} height={13} />
          <Bar used={tightest.usedPercent} label={`${name} ${tightest.label}`} />
          {Math.round(tightest.usedPercent)}% {tightest.label}
        </span>
      })}
    </button>
    {open && <div className="wt-usage-panel" role="dialog" aria-label="Usage">
      <div className="wt-usage-head">
        <strong>Usage</strong><small>{loading ? 'Refreshing…' : `Updated ${updated}`}</small>
        <button type="button" aria-label="Refresh usage" title="Refresh usage" disabled={loading} onClick={() => void load()}><RefreshCw size={13} aria-hidden="true" /></button>
      </div>
      <Accounts usage={usage} />
    </div>}
  </div>
}
