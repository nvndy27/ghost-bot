import { useRef, useState } from 'react'
import { errorText } from '../state/userText.ts'
import { AVATAR_COLOR_PALETTE } from '@ghost-bot/avatar/presets'
import type { PresetAvatarConfig } from '@ghost-bot/avatar/presets'
import type { TeamAppearance } from '@ghost-bot/shared-types/ipc'
import { Diamond, Image as Picture, Users } from 'lucide-react'
import { FacePicker } from './EditorParts.tsx'
import { ICON_SIZE, ICON_STROKE } from './IconButton.tsx'

const icon = { size: ICON_SIZE.xs, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const

// The palette's fourth entry is the default teal.
const DEFAULT_LOOK: PresetAvatarConfig = { kind: 'preset', shape: 'ghost', color: AVATAR_COLOR_PALETTE[3], eyes: 'classic', rotation: 0, animation: false }

function crop(image: HTMLImageElement, position: number): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image crop unavailable')
  const side = Math.min(image.naturalWidth, image.naturalHeight)
  context.drawImage(image, (image.naturalWidth - side) * position / 100,
    (image.naturalHeight - side) * position / 100, side, side, 0, 0, 128, 128)
  return canvas.toDataURL('image/png')
}

export function TeamAvatarEditor({ appearance, onChange, onBusyChange }: {
  appearance: TeamAppearance
  onChange: (appearance: TeamAppearance) => void
  onBusyChange: (busy: boolean) => void
}) {
  const [source, setSource] = useState<HTMLImageElement | null>(null)
  const [position, setPosition] = useState(50)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const operation = useRef(0)
  const preset = appearance.mode === 'bot' && appearance.avatar.kind === 'preset' ? appearance.avatar : null

  const pick = (patch: Partial<PresetAvatarConfig>) => {
    setSource(null)
    setError(null)
    onChange({ mode: 'bot', avatar: { ...(preset ?? DEFAULT_LOOK), ...patch } })
  }

  async function chooseImage() {
    const bridge = window.ghostBot
    if (!bridge || busy) return
    const id = ++operation.current
    setBusy(true)
    onBusyChange(true)
    setError(null)
    try {
      const dataUrl = await bridge.pickTeamAvatar()
      if (!dataUrl) return
      const image = new Image()
      image.src = dataUrl
      await image.decode()
      if (id !== operation.current) return
      if (!image.naturalWidth || !image.naturalHeight ||
          image.naturalWidth > 3072 || image.naturalHeight > 3072 ||
          image.naturalWidth * image.naturalHeight > 4000000) throw new Error('This image is too large')
      const normalized = crop(image, 50)
      setPosition(50)
      setSource(image)
      onChange({ mode: 'upload', dataUrl: normalized })
    } catch (err) {
      if (id === operation.current) setError(errorText(err, 'Image unavailable'))
    } finally {
      if (id === operation.current) {
        setBusy(false)
        onBusyChange(false)
      }
    }
  }

  return <>
    <div className="gb-seg" role="group" aria-label="Group look">
      <button type="button" aria-pressed={appearance.mode === 'auto'} onClick={() => { setSource(null); setError(null); onChange({ mode: 'auto' }) }}><Users {...icon} />Members</button>
      <button type="button" aria-pressed={appearance.mode === 'bot'} onClick={() => { if (appearance.mode !== 'bot') pick({}) }}><Diamond {...icon} />Shape</button>
      <button type="button" aria-pressed={appearance.mode === 'upload'} disabled={busy || !window.ghostBot} title="Choose an image" onClick={() => void chooseImage()}><Picture {...icon} />Image</button>
    </div>
    {appearance.mode === 'auto' && <p className="gb-editor-hint gb-editor-look-note">Follows who is in the group</p>}
    {appearance.mode === 'bot' && <FacePicker base={preset ?? DEFAULT_LOOK} picked={preset} onPick={pick} />}
    {appearance.mode === 'upload' && <p className="gb-editor-hint gb-editor-look-note">Press Image to choose another one</p>}
    {source && <label className="gb-editor-tilt">Crop<input type="range" min="0" max="100" value={position} aria-label="Crop position"
      onChange={(event) => {
        const next = Number(event.target.value)
        setPosition(next)
        onChange({ mode: 'upload', dataUrl: crop(source, next) })
      }} /></label>}
    {error && <p role="alert" className="gb-editor-error">{error}</p>}
  </>
}
