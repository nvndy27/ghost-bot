// What a chat message may carry, checked by the composer before sending and again by the daemon.
export const ATTACHMENT_LIMITS = { files: 5, imageBytes: 5 * 1024 * 1024, textBytes: 30_000, totalBytes: 10 * 1024 * 1024 } as const

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const TEXT_NAME = /\.(txt|md|markdown|json|jsonl|csv|tsv|log|xml|ya?ml|toml|ini|conf|html?|css|scss|[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sh|ps1|bat|sql|diff|patch|vue|svelte)$/i
export const ATTACHMENT_RUNTIMES = ['codex', 'claude-plan', 'antigravity-acp']

export function attachmentKind(name: string, mime: string): 'image' | 'text' | null {
  if (IMAGE_TYPES.includes(mime)) return 'image'
  return mime.startsWith('text/') || mime === 'application/json' || TEXT_NAME.test(name) ? 'text' : null
}

/** Why these files cannot be sent to this bot, or null. */
export function attachmentProblem(runtimeId: string, permission: string, files: { name: string; mime: string; size: number }[]): string | null {
  if (!files.length) return null
  if (!ATTACHMENT_RUNTIMES.includes(runtimeId)) return 'This provider cannot receive files yet. Use a Codex, Claude or Antigravity bot.'
  if (files.length > ATTACHMENT_LIMITS.files) return `Send at most ${ATTACHMENT_LIMITS.files} files at a time.`
  let text = 0
  let total = 0
  for (const file of files) {
    const kind = attachmentKind(file.name, file.mime)
    if (!kind) return `${file.name} cannot be sent. Images (PNG, JPEG, GIF, WebP) and text or code files can.`
    if (kind === 'image' && runtimeId === 'antigravity-acp' && (permission === 'auto' || permission === 'full-access')) {
      return 'Antigravity cannot receive images in Auto or Skip permissions. Switch to Read only or Accept edits.'
    }
    if (!file.size) return `${file.name} is empty.`
    if (kind === 'image' && file.size > ATTACHMENT_LIMITS.imageBytes) return `${file.name} is over 5 MB.`
    if (kind === 'text') text += file.size
    total += file.size
  }
  if (text > ATTACHMENT_LIMITS.textBytes) return 'Text files are over 30 KB together. Put them in the project and name them in your message.'
  return total > ATTACHMENT_LIMITS.totalBytes ? 'These files are over 10 MB together.' : null
}
