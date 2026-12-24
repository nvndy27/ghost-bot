import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Zap } from 'lucide-react'
import { ICON_STROKE } from './IconButton.tsx'
import type { ComposerMenuOption } from './ComposerMenuSelect.tsx'
import claude from '../workspace/runtime/claude.svg'
import codex from '../workspace/runtime/codex.svg'
import antigravity from '../workspace/runtime/antigravity.svg'

// The gauge is narrow: the longest common labels get their short form there; titles keep the full word.
const shortEffort = (label: string) => label === 'Medium' ? 'Med' : label === 'Minimal' ? 'Min' : label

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
export function ModelPicker(props: {
  provider: { value: string; label: string; options: readonly ComposerMenuOption[]; onChange?: (value: string) => void }
  model: { value: string; label: string; options: readonly ComposerMenuOption[]; emptyMessage: string; onChange?: (value: string) => void }
  effort: { value: string; label: string; options: readonly ComposerMenuOption[]; defaultValue?: string; onChange?: (value: string) => void }
  fast?: { on: boolean; onToggle: () => void }
  disabled?: boolean
  onOpenAccounts?: () => void
}) {
  const { provider, model, effort, fast, disabled, onOpenAccounts } = props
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

  const effortLabel = effort.options.length > 0 ? effort.label : ''
  return <div ref={wrap} className="gb-model-picker">
    <button ref={trigger} type="button" className={`gb-model-trigger${open ? ' open' : ''}`} disabled={disabled}
      aria-label="Model and effort" aria-haspopup="dialog" aria-expanded={open}
      title={`${provider.label} · ${model.label || 'No model'}${effortLabel ? ` · ${effortLabel}` : ''}`}
      onClick={() => setOpen(value => !value)}>
      <ProviderMark runtimeId={provider.value} />
      <span className="gb-model-trigger-name">{model.label || provider.label}</span>
      {effortLabel && <span className="gb-model-trigger-effort">{effortLabel}</span>}
      {fast?.on && <Zap size={11} strokeWidth={2.2} className="gb-model-trigger-fast" aria-label="Fast" />}
      <ChevronDown size={11} strokeWidth={ICON_STROKE} className="gb-model-trigger-chevron" aria-hidden="true" />
    </button>
    {open && <div className="gb-model-popover" role="dialog" aria-label="Model and effort">
      {provider.onChange && <div className="gb-model-col gb-model-col--providers">
        <div className="gb-model-head"><span>Provider</span>
          {onOpenAccounts && <button type="button" onClick={() => { setOpen(false); onOpenAccounts() }}>Accounts</button>}</div>
        <div role="listbox" aria-label="Provider">
          {provider.options.map(option => {
            const selected = option.value === provider.value
            return <button key={option.value} type="button" role="option" aria-selected={selected} disabled={option.disabled}
              className={`gb-model-provider${selected ? ' selected' : ''}`} onClick={() => provider.onChange?.(option.value)}>
              <ProviderMark runtimeId={option.value} />
              <span className="gb-model-provider-text"><strong>{option.label}</strong>{option.detail && <small>{option.detail}</small>}</span>
              {option.badge && <span className={`gb-model-badge gb-model-badge--${option.dotState ?? 'off'}`}>{option.badge}</span>}
            </button>
          })}
        </div>
      </div>}
      <div className="gb-model-col">
        <div className="gb-model-head"><span>{provider.label} models</span></div>
        {model.options.length === 0
          ? <p className="gb-model-empty">{model.emptyMessage}</p>
          : <div role="listbox" aria-label="Model" className="gb-model-list">
            {model.options.map(option => {
              const selected = option.value === model.value
              return <button key={option.value} type="button" role="option" aria-selected={selected}
                className={`gb-model-option${selected ? ' selected' : ''}`} disabled={!model.onChange}
                onClick={() => model.onChange?.(option.value)}>
                <span>{option.label}</span>
                {option.badge && <span className="gb-model-badge gb-model-badge--ready">{option.badge}</span>}
                <Check size={13} strokeWidth={2.2} className="gb-model-check" aria-hidden="true" />
              </button>
            })}
          </div>}
        {effort.options.length > 0 && effort.onChange && <>
          <div className="gb-model-head gb-model-head--effort"><span>Effort</span><small>{effort.options.length} {effort.options.length === 1 ? 'level' : 'levels'}</small></div>
          <div className="gb-effort-gauge" role="radiogroup" aria-label="Reasoning effort"
            style={{ gridTemplateColumns: `repeat(${effort.options.length}, minmax(0, 1fr))` }}
            onKeyDown={event => {
              const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
              if (!step) return
              event.preventDefault()
              const index = effort.options.findIndex(option => option.value === effort.value)
              const next = effort.options[Math.min(effort.options.length - 1, Math.max(0, index + step))]
              if (next) effort.onChange?.(next.value)
              window.requestAnimationFrame(() => wrap.current?.querySelector<HTMLButtonElement>('.gb-effort-step[aria-checked="true"]')?.focus())
            }}>
            {effort.options.map(option => {
              const checked = option.value === effort.value
              return <button key={option.value} type="button" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1}
                className="gb-effort-step" onClick={() => effort.onChange?.(option.value)}
                title={option.value === effort.defaultValue ? `${option.label} (provider default)` : option.label}>
                {shortEffort(option.label)}{option.value === effort.defaultValue && <i className="gb-effort-default" aria-hidden="true" />}
              </button>
            })}
          </div>
          {effort.defaultValue && <p className="gb-model-note">
            Default for {model.label}: {effort.options.find(option => option.value === effort.defaultValue)?.label ?? effort.defaultValue}.</p>}
        </>}
        {fast && <label className="gb-model-toggle">
          <span><strong>Fast</strong><small>Faster tier where the plan allows it</small></span>
          <input type="checkbox" role="switch" checked={fast.on} onChange={fast.onToggle} />
        </label>}
      </div>
    </div>}
  </div>
}
