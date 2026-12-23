import { attachmentKind, attachmentProblem } from '@ghost-bot/shared-types/attachments'
import { DaemonError, redactSecrets } from '../errors.ts'

export interface IncomingAttachment { name: string; mime: string; data: string; thumbnail?: string }

const invalid = (message: string) => new DaemonError('ATTACHMENT_REJECTED', message, { statusCode: 400 })
const IMAGE_MAGIC: Record<string, RegExp> = {
  'image/png': /^\x89PNG/, 'image/jpeg': /^\xff\xd8\xff/, 'image/gif': /^GIF8/, 'image/webp': /^RIFF....WEBP/s,
}

/** Checks the files and splits them: text joins the message the provider reads, images travel beside it. */
export function prepareAttachments(runtimeId: string, permission: string, attachments: IncomingAttachment[]) {
  const files = attachments.map(file => ({ ...file, name: file.name.replace(/[\r\n\]`]/g, '_'), bytes: Buffer.from(file.data, 'base64') }))
  const problem = attachmentProblem(runtimeId, permission, files.map(f => ({ name: f.name, mime: f.mime, size: f.bytes.length })))
  if (problem) throw invalid(problem)
  let text = ''
  const images: { mime: string; data: string }[] = []
  for (const file of files) {
    if (attachmentKind(file.name, file.mime) === 'image') {
      if (!IMAGE_MAGIC[file.mime]!.test(file.bytes.subarray(0, 12).toString('latin1'))) throw invalid(`${file.name} is not a valid image.`)
      images.push({ mime: file.mime, data: file.data })
      continue
    }
    let content: string
    try { content = new TextDecoder('utf-8', { fatal: true }).decode(file.bytes) } catch { throw invalid(`${file.name} is not UTF-8 text.`) }
    if (content.includes('\0')) throw invalid(`${file.name} is not a text file.`)
    text += `\n\n[Attached file: ${file.name}]\n\`\`\`\n${redactSecrets(content).replace(/```/g, "'''")}\n\`\`\``
  }
  return { text, images, shown: files.map(f => ({ name: f.name, mime: f.mime, size: f.bytes.length, ...(f.thumbnail ? { thumbnail: f.thumbnail } : {}) })) }
}
