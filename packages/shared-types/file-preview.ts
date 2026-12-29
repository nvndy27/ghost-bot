// Files a bot links to that the chat shows in place, and what may be read for it.

/** `document`: only its name and size are shown; it opens in the app the person uses for it. */
export type PreviewKind = 'audio' | 'video' | 'notebook' | 'csv' | 'image' | 'markdown' | 'text' | 'document'
const KINDS: Record<string, [PreviewKind, string]> = {
  mp3: ['audio', 'audio/mpeg'], wav: ['audio', 'audio/wav'], mp4: ['video', 'video/mp4'], webm: ['video', 'video/webm'],
  ipynb: ['notebook', 'application/json'], csv: ['csv', 'text/csv'],
  png: ['image', 'image/png'], jpg: ['image', 'image/jpeg'], jpeg: ['image', 'image/jpeg'], gif: ['image', 'image/gif'], webp: ['image', 'image/webp'], svg: ['image', 'image/svg+xml'],
  md: ['markdown', 'text/markdown'], txt: ['text', 'text/plain'],
  ...Object.fromEntries(['pdf', 'docx', 'xlsx', 'pptx', 'doc', 'xls', 'ppt', 'zip'].map(end => [end, ['document', '']])),
}
const typeOf = (path: string) => KINDS[/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? '']
export const previewKind = (path: string): PreviewKind | null => typeOf(path)?.[0] ?? null
export const previewMime = (path: string): string => typeOf(path)?.[1] ?? ''

/** Media, pictures and notebooks over the limit are refused; text is cut there, and nothing of a document is read. */
// shortcut: media travels to the window in one piece, stream it with ranges if files over 64 MB are needed.
export const PREVIEW_BYTES: Record<PreviewKind, number> = {
  audio: 64 * 1024 * 1024, video: 64 * 1024 * 1024, notebook: 10 * 1024 * 1024, csv: 1024 * 1024,
  image: 10 * 1024 * 1024, markdown: 512 * 1024, text: 512 * 1024, document: 0,
}

export const isCut = (kind: PreviewKind) => kind === 'csv' || kind === 'markdown' || kind === 'text' || kind === 'document'

/** `path` is the file's place in the project, with `/` between folders. */
export type FilePreview = { bytes: Uint8Array; size: number; truncated: boolean; path: string }
  | { error: string; why?: 'missing' | 'outside' | 'large'; path?: string }

/** The file a markdown link points at, or null for a web address. A relative path counts only for a kind the chat can show. */
export function linkedFile(url: string): string | null {
  let path = url.replace(/^<(.*)>$/, '$1')
  const absolute = /^(file:\/\/|\/|[a-z]:[\\/])/i.test(path)
  if (!absolute && (/^[a-z][a-z0-9+.-]*:/i.test(path) || !previewKind(path))) return null
  path = path.replace(/^file:\/\/(localhost(?=\/))?/i, '')
  try { return decodeURIComponent(path) } catch { return path }
}
