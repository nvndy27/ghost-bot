import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useFloating } from '../components/Menu.tsx'
import type { AgentUsage, GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import { formatUsageWindowLabel } from '../state/providerCatalog.ts'
import claude from './runtime/claude.svg'
import codex from './runtime/codex.svg'
import antigravity from './runtime/antigravity.svg'

export const accounts = { claude: { name: 'Claude', icon: claude }, antigravity: { name: 'Google AI', icon: antigravity }, codex: { name: 'ChatGPT', icon: codex } }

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

/** The same meter as a ring, for the title bar. The number beside it says the value; near the end both turn red. */
function Ring({ used, label }: { used: number; label: string }) {
  return <svg className="wt-ring" width={16} height={16} viewBox="0 0 16 16" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used)}>
    <circle cx={8} cy={8} r={6} /><circle cx={8} cy={8} r={6} pathLength={100} strokeDasharray={`${Math.min(100, Math.max(0, used))} 100`} transform="rotate(-90 8 8)" /></svg>
}

export function useUsage(bridge: GhostBotBridge | undefined) {
  const [usage, setUsage] = useState<AgentUsage[]>([])
  const [loading, setLoading] = useState(false)
  const [updated, setUpdated] = useState('')
  const load = useCallback(async () => {
    if (!bridge) return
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

export const tightest = (usage: AgentUsage) => usage.windows.reduce((a, b) => b.usedPercent > a.usedPercent ? b : a)

/** Every limit of one account: what it is and when it resets, how much is used, a bar. */
export function UsageWindows({ usage }: { usage: AgentUsage }) {
  return <>{usage.windows.map(window => <div key={window.label} className="gb-usage-window">
    <small><span>{[window.label, formatReset(window.resets)].filter(Boolean).join(' · ')}</span>{Math.round(window.usedPercent)}%</small>
    <Bar used={window.usedPercent} label={`${accounts[usage.agent].name} ${window.label}`} />
  </div>)}</>
}

/** One line for a closed row: the limit that is nearest its end. */
export function UsageShort({ usage }: { usage: AgentUsage }) {
  const window = tightest(usage)
  return <span className="gb-usage-window"><small>{Math.round(window.usedPercent)}% · {window.label}</small><Bar used={window.usedPercent} label={`${accounts[usage.agent].name} ${window.label}`} /></span>
}

/** Quota of each connected account, as its own official tool reports it: a chip per account, details on demand. */
export function UsageMeter({ bridge }: { bridge: GhostBotBridge }) {
  const { usage, loading, updated, load } = useUsage(bridge)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // In the top layer: the bot's browser is a native view and gives way only to a box there.
  useFloating(open, button, panel, true)
  useEffect(() => {
    if (!open) return
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) {
        setOpen(false)
        if (event instanceof KeyboardEvent) button.current?.focus()
      }
    }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', close, true)
    return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', close, true) }
  }, [open])
  if (!usage.length) return null
  return <div className="wt-usage-root" ref={root}>
    <button ref={button} type="button" className="wt-usage" aria-expanded={open} aria-haspopup="dialog" aria-label="Account usage" onClick={() => setOpen(value => !value)}>
      {usage.map(item => {
        const near = tightest(item)
        const { name, icon } = accounts[item.agent]
        return <span key={item.agent} className="wt-usage-chip" data-full={near.usedPercent >= 80 || undefined} title={`${name}: ${Math.round(near.usedPercent)}% of ${near.label} used`}>
          <img src={icon} alt={name} data-agent={item.agent} width={13} height={13} />
          <Ring used={near.usedPercent} label={`${name} ${near.label}`} />
          {Math.round(near.usedPercent)}%
        </span>
      })}
    </button>
    {open && <div ref={panel} popover="manual" className="wt-usage-panel" role="dialog" aria-label="Usage">
      <div className="wt-usage-head">
        <strong>Usage</strong><small>{loading ? 'Refreshing…' : updated}</small>
        <button type="button" className="gb-icon-btn" aria-label="Refresh usage" title="Refresh usage" disabled={loading} onClick={() => void load()}><RefreshCw size={16} aria-hidden="true" /></button>
      </div>
      {usage.map(item => <section key={item.agent} className="wt-usage-provider" aria-label={accounts[item.agent].name}>
        <span className="gb-usage-mark"><img src={accounts[item.agent].icon} alt="" data-agent={item.agent} width={16} height={16} /></span>
        <div><strong>{accounts[item.agent].name}</strong><UsageWindows usage={item} /></div>
      </section>)}
    </div>}
  </div>
}
