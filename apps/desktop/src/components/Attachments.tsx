import { FileText, X } from 'lucide-react'
import { ATTACHMENT_LIMITS, attachmentKind } from '@ghost-bot/shared-types/attachments'
import { ICON_STROKE } from './IconButton.tsx'

export interface ChatFile { id: string; name: string; mime: string; size: number; data: string; thumbnail?: string }

async function thumbnail(file: File): Promise<string | undefined> {
  try {
    const image = await createImageBitmap(file)
    const scale = Math.min(1, 160 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    const url = canvas.toDataURL('image/jpeg', 0.7)
    return url.length <= 40_000 ? url : undefined
  } catch { return undefined }
}

/** Other parts of the app (a browser screenshot) add files to the open bot chat's message box with this event. */
export const attachFilesEvent = 'ghost-attach-files'
/** done gets why they could not be added, or nothing once they are in the box. */
export type AttachRequest = { files: File[]; done: (refused?: string) => void }

/** Reads only the files the person picked, dropped or pasted. Oversized ones are listed but not read. */

export async function readChatFiles(files: File[]): Promise<ChatFile[]> {
  return Promise.all(files.slice(0, ATTACHMENT_LIMITS.files + 1).map(async file => {
    const kind = attachmentKind(file.name, file.type)
    const readable = kind && file.size <= (kind === 'image' ? ATTACHMENT_LIMITS.imageBytes : ATTACHMENT_LIMITS.textBytes)
    const data = readable ? await new Promise<string>((done, fail) => {
      const reader = new FileReader()
      reader.onload = () => done(String(reader.result).split(',')[1] ?? '')
      reader.onerror = () => fail(reader.error)
      reader.readAsDataURL(file)
    }) : ''
    return { id: crypto.randomUUID(), name: file.name, mime: file.type, size: file.size, data,
      ...(kind === 'image' && readable ? { thumbnail: await thumbnail(file) } : {}) }
  }))
}

const sizeLabel = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

export function AttachmentList({ files, onRemove }: { files: { name: string; size: number; thumbnail?: string; id?: string }[]; onRemove?: (id: string) => void }) {
  return <ul className="gb-attachments" aria-label="Attached files">
    {files.map((file, index) => <li key={file.id ?? index}>
      {file.thumbnail ? <img src={file.thumbnail} alt="" /> : <FileText size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />}
      <span title={file.name}>{file.name}</span><small>{sizeLabel(file.size)}</small>
      {onRemove && <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onRemove(file.id!)}><X size={12} strokeWidth={ICON_STROKE} aria-hidden="true" /></button>}
    </li>)}
  </ul>
}
