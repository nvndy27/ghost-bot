import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { installAgent, openAgentSetup, useAgentSetup } from '../state/agentSetup.ts'
import { pasteIntoTerminal } from '../workspace/terminalLink.ts'
import { Check, ChevronDown, Key, Zap } from 'lucide-react'
import { ICON_STROKE } from './IconButton.tsx'
import claude from '../workspace/runtime/claude.svg'
import codex from '../workspace/runtime/codex.svg'
import antigravity from '../workspace/runtime/antigravity.svg'

export interface ComposerMenuOption {
  value: string
  label: string
  detail?: string
  badge?: string
  dotState?: 'ready' | 'pending' | 'off'
  disabled?: boolean
}

// With more than five levels the longest labels get their short form; titles keep the full word.
const shortEffort = (label: string) => label === 'Medium' ? 'Med' : label === 'Minimal' ? 'Min' : label === 'Persistent' ? 'Persist' : label

const ICONS: Record<string, string> = { 'claude-plan': claude, codex, 'antigravity-acp': antigravity }

export function ProviderMark({ runtimeId }: { runtimeId: string }) {
  const icon = ICONS[runtimeId]
  return icon
    ? <img className="gb-model-mark" src={icon} alt="" width={14} height={14} data-agent={runtimeId} />
    : <span className="gb-model-mark gb-model-mark--dot" aria-hidden="true" />
}

/**
 * One trigger for provider, model and effort. Every list comes from the provider's discovered
 * capabilities (the same options the composer had as three menus); nothing here is invented.
 */
/** A provider that is not ready: why, and the buttons that fix it. */
export interface ProviderSetup { message: string; install?: string; onSignIn?: () => void; onCheck?: () => Promise<void> | void; onVerify?: () => Promise<string> }

export function ModelPicker(props: {
  provider: { value: string; label: string; options: readonly ComposerMenuOption[]; onChange?: (value: string) => void }
  model: { value: string; label: string; options: readonly ComposerMenuOption[]; emptyMessage: string; onChange?: (value: string) => void }
  effort: { value: string; label: string; options: readonly ComposerMenuOption[]; defaultValue?: string; onChange?: (value: string) => void }
  fast?: { on: boolean; onToggle: () => void }
  disabled?: boolean
  onOpenAccounts?: () => void
  setup?: ProviderSetup
}) {
  const { provider, model, effort, fast, disabled, onOpenAccounts, setup } = props
  const [setupNote, setSetupNote] = useState('')
  const [checking, setChecking] = useState(false)
  // Installed in the background from the panel; where the app cannot, the command goes to a terminal.
  const canInstall = useAgentSetup().agents.length > 0
  const install = async (command: string) => {
    const note = await pasteIntoTerminal(command)
    if (!note.startsWith('Pasted')) {
      await navigator.clipboard.writeText(command).then(
        () => setSetupNote(`Copied. Paste it in a terminal and press Enter: ${command}`),
        () => setSetupNote(`Run this in a terminal: ${command}`))
    } else setSetupNote(note)
  }
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const down = (event: MouseEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false) }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      trigger.current?.focus()
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key) }
  }, [open])

  // Shown in the browser's top layer: inside the chat column a narrow Split cut its right side off.
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = panel.current
    if (!open || !box) return
    const place = () => {
      const from = trigger.current?.getBoundingClientRect()
      if (!from) return
      box.style.left = `${Math.max(8, Math.min(from.left, window.innerWidth - box.offsetWidth - 8))}px`
      // Above, as in the composer; below when a card near the top of the chat leaves little room there.
      const over = from.top - 18, under = window.innerHeight - from.bottom - 18
      const below = over < 360 && under > over
      box.style.top = below ? `${from.bottom + 10}px` : 'auto'
      box.style.bottom = below ? 'auto' : `${window.innerHeight - from.top + 10}px`
      box.style.maxHeight = `${Math.max(160, below ? under : over)}px`
    }
    box.showPopover()
    place()
    const observer = new ResizeObserver(place)
    observer.observe(box)
    if (trigger.current) observer.observe(trigger.current)
    window.addEventListener('resize', place)
    return () => { observer.disconnect(); window.removeEventListener('resize', place) }
  }, [open])

  const effortLabel = effort.options.length > 0 ? effort.label : ''
  return <div ref={wrap} className="gb-model-picker">
    <button ref={trigger} type="button" className={`gb-model-trigger${open ? ' open' : ''}`} disabled={disabled}
      aria-label="Model and effort" aria-haspopup="dialog" aria-expanded={open}
      title={`${provider.label} · ${model.label || 'No model'}${effortLabel ? ` · ${effortLabel}` : ''}`}
      onClick={() => setOpen(value => !value)}>
      <ProviderMark runtimeId={provider.value} />
      <span className="gb-model-trigger-name">{model.label || provider.label}</span>
      {effortLabel && <span className="gb-model-trigger-effort" data-effort={effort.value}>{effortLabel}</span>}
      {fast?.on && <Zap size={11} strokeWidth={2.2} className="gb-model-trigger-fast" aria-label="Fast" />}
      <ChevronDown size={11} strokeWidth={ICON_STROKE} className="gb-model-trigger-chevron" aria-hidden="true" />
    </button>
    {open && <div ref={panel} popover="manual" className="gb-model-popover" role="dialog" aria-label="Model and effort">
      {provider.onChange && <div className="gb-model-col gb-model-col--providers">
        <div role="listbox" aria-label="Provider">
          {provider.options.map(option => <button key={option.value} type="button" role="option" aria-selected={option.value === provider.value} disabled={option.disabled}
            className="gb-list-row gb-model-provider" onClick={() => provider.onChange?.(option.value)}>
            <span className="gb-model-tile"><ProviderMark runtimeId={option.value} /></span>
            <span className="gb-grow"><span>{option.label}</span>{option.detail && <small>{option.detail}</small>}</span>
            {option.badge && <small>{option.badge}</small>}
          </button>)}
        </div>
        {onOpenAccounts && <button type="button" className="gb-list-row" onClick={() => { setOpen(false); onOpenAccounts() }}>
          <Key size={16} strokeWidth={ICON_STROKE} aria-hidden="true" /><span className="gb-grow">Accounts</span></button>}
      </div>}
      <div className="gb-model-col">
        {setup && <div className="gb-model-setup" role="status">
          <p>{setup.message}</p>
          {setup.install && !canInstall && <code>{setup.install}</code>}
          <div className="gb-model-setup-actions">
            {setup.install && <button type="button" className="gb-btn gb-btn-sm" onClick={() => { if (!canInstall) return void install(setup.install!); setOpen(false); void installAgent('codex'); openAgentSetup() }}>Install</button>}
            {setup.onVerify && <button type="button" className="gb-btn gb-btn-sm" disabled={checking}
              onClick={() => { setChecking(true); setSetupNote(''); void setup.onVerify!().then(async note => { setSetupNote(note); await setup.onCheck?.() }).finally(() => setChecking(false)) }}>
              {checking ? 'Checking Codex…' : 'Check Codex'}</button>}
            {setup.onSignIn && <button type="button" className="gb-btn gb-btn-sm" onClick={() => { setOpen(false); setup.onSignIn!() }}>Sign in</button>}
            {setup.onCheck && !setup.onVerify && <button type="button" className="gb-btn-outline gb-btn-sm" disabled={checking}
              onClick={() => { setChecking(true); setSetupNote(''); void Promise.resolve(setup.onCheck!()).finally(() => setChecking(false)) }}>
              {checking ? 'Checking…' : 'Check again'}</button>}
          </div>
          {setupNote && <small className="gb-muted">{setupNote}</small>}
        </div>}
        {model.options.length === 0
          ? !setup && <p className="gb-model-empty">{model.emptyMessage}</p>
          : <div role="listbox" aria-label="Model" className="gb-model-list">
            {model.options.map(option => <button key={option.value} type="button" role="option" aria-selected={option.value === model.value}
              className="gb-list-row" disabled={!model.onChange} onClick={() => model.onChange?.(option.value)}>
              <span className="gb-grow">{option.label}</span>{option.badge && <small>{option.badge}</small>}
              {option.value === model.value && <Check size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />}
            </button>)}
          </div>}
        {effort.options.length > 0 && effort.onChange && <>
          <small className="gb-model-caption">Effort</small>
          <div className="gb-seg gb-effort" role="radiogroup" aria-label="Reasoning effort"
            onKeyDown={event => {
              const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
              if (!step) return
              event.preventDefault()
              const index = effort.options.findIndex(option => option.value === effort.value)
              const next = effort.options[Math.min(effort.options.length - 1, Math.max(0, index + step))]
              if (next) effort.onChange?.(next.value)
              window.requestAnimationFrame(() => wrap.current?.querySelector<HTMLButtonElement>('.gb-effort [aria-checked="true"]')?.focus())
            }}>
            {effort.options.map(option => {
              const checked = option.value === effort.value
              return <button key={option.value} type="button" role="radio" aria-checked={checked} data-effort={option.value} tabIndex={checked ? 0 : -1}
                onClick={() => effort.onChange?.(option.value)}
                title={option.value === effort.defaultValue ? `${option.label} (provider default)` : option.label}>
                {effort.options.length > 5 ? shortEffort(option.label) : option.label}
              </button>
            })}
          </div>
        </>}
        {fast && <label className="gb-model-toggle">
          <span>Fast<small>Where the plan allows it</small></span>
          <input type="checkbox" role="switch" checked={fast.on} onChange={fast.onToggle} />
        </label>}
      </div>
    </div>}
  </div>
}
