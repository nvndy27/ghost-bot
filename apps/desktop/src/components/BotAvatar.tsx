import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { avatarPresets } from '@ghost-bot/avatar/presets'
import type { AvatarConfig, AvatarEyeStyle } from '@ghost-bot/avatar/presets'
import { blinkDelay, DONE_MS, nearBackground, showSignals, statusSince } from '../state/avatarMotion.ts'
import type { AvatarStatus } from '../types/workspace.ts'

export interface BotAvatarProps {
  config: AvatarConfig
  status?: AvatarStatus
  size?: number
  label?: string
  /** Whose status this is. With it the avatar moves: `full`, or `list`, where thinking, listening and talking are not shown. Without it the avatar is still. */
  motion?: { id: string; as: 'full' | 'list' }
}

const line = (d: string) => <path key={d} d={d} fill="none" strokeWidth="3" strokeLinecap="round" />
const NOT_IN_LIST: readonly AvatarStatus[] = ['thinking', 'listening', 'talking']
const LOOKS_AT_MOUSE: readonly AvatarStatus[] = ['idle', 'listening', 'talking']
const EYES: Record<AvatarEyeStyle | 'sad', ReactNode> = {
  classic: [31, 49].map((x) => <ellipse key={x} cx={x} cy="36" rx="3.2" ry="5" stroke="none" />),
  round: [31, 49].map((x) => <circle key={x} cx={x} cy="36" r="4.2" stroke="none" />),
  happy: [line('M27 37 Q31 31 35 37'), line('M45 37 Q49 31 53 37')],
  sleepy: [line('M27 36 H35'), line('M45 36 H53')],
  sad: [line('M27 40L35 35'), line('M45 35L53 40')],
}

/** The motions are in styles/avatar.css; what each one says is in docs/DESIGN_SYSTEM.md, Avatar system. */
export function BotAvatar({ config, status = 'idle', size = 32, label, motion }: BotAvatarProps) {
  const root = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(true)
  const [, setSmiled] = useState(0)
  const custom = config.kind === 'custom'
  const id = motion?.id
  const at = id ? statusSince(id, status) : 0
  const smiled = status === 'completed' && Date.now() - at >= DONE_MS
  const shown = smiled || (motion?.as === 'list' && NOT_IN_LIST.includes(status)) ? 'idle' : status
  const moves = Boolean(motion) && size >= 20 && (custom || config.animation)

  useEffect(() => {
    if (shown !== 'completed') return
    const timer = setTimeout(() => setSmiled(at), Math.max(0, at + DONE_MS - Date.now()) + 20)
    return () => clearTimeout(timer)
  }, [shown, at])
  useEffect(() => {
    if (!moves || !root.current) return
    const observer = new IntersectionObserver((entries) => setSeen(entries.at(-1)!.isIntersecting))
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [moves, id])
  useEffect(() => {
    if (id && moves && root.current && (shown === 'computer' || shown === 'talking')) return showSignals(id, root.current)
  }, [id, moves, shown])
  // Fixed when a motion begins: a delay changed halfway would make it jump.
  const delays = useMemo(() => id && moves && seen
    ? { '--gb-bot-delay': `${blinkDelay(id).toFixed(2)}s`, '--gb-bot-once': `${at - Date.now()}ms` } : undefined, [id, moves, seen, shown, at])

  const eyes = shown === 'sleeping' ? 'sleepy' : shown === 'completed' ? 'happy' : shown === 'error' ? 'sad' : custom ? 'classic' : config.eyes
  return (
    <span key={id} ref={root}
      className={`gb-avatar gb-avatar--${shown}${custom ? ' gb-avatar--custom' : ''}${moves && seen ? ' gb-avatar--animated' : ''}`}
      data-gaze={(moves && !custom && LOOKS_AT_MOUSE.includes(shown)) || undefined}
      style={{ width: size, height: size, ...delays } as CSSProperties}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label || custom ? undefined : true}>
      {custom
        ? <span className="gb-avatar-move"><img src={config.svgDataUrl} alt={label ?? config.label ?? 'Custom bot avatar'} width={size} height={size} /></span>
        : <svg viewBox="0 0 80 80" width={size} height={size}>
          {/* The tilt has a group of its own: a CSS motion replaces the transform of the element it runs on. */}
          <g className="gb-avatar-move">
            <g className="gb-avatar-body" transform={`rotate(${config.rotation} 40 40)`}>
              <path d={(avatarPresets.find((preset) => preset.id === config.shape) ?? avatarPresets[0]).path} fill={config.color} data-near={nearBackground(config.color)} />
              <g className="gb-avatar-look"><g className="gb-avatar-lid gb-avatar-eyes">{EYES[eyes]}</g></g>
            </g>
          </g>
        </svg>}
      {status === 'error' && <span className="gb-avatar-error-dot" title="Error" aria-label="Error status" />}
    </span>
  )
}
