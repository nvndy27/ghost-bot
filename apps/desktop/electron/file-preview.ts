import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { isCut, PREVIEW_BYTES, previewKind, type FilePreview } from '@ghost-bot/shared-types/file-preview'

const OUTSIDE = { error: 'This file is outside the project folder.', why: 'outside' } as const
const inside = (root: string, path: string) => {
  const from = relative(root, path)
  return from !== '' && from !== '..' && !from.startsWith('..' + sep) && !isAbsolute(from) &&
    // On Windows a colon here names a hidden stream of a file.
    !(process.platform === 'win32' && from.includes(':'))
}

/** The real place of a document inside the project, to hand to the app the person uses for it; null for anything else. */
export async function documentPlace(root: string, link: string): Promise<string | null> {
  const path = resolve(root, link)
  if (previewKind(path) !== 'document' || !inside(resolve(root), path)) return null
  try {
    const real = await realpath(path)
    return inside(await realpath(root), real) && previewKind(real) === 'document' && (await lstat(real)).isFile() ? real : null
  } catch { return null }
}

/** Reads a file a bot linked to, only if it really is inside the project folder. Nothing outside it is touched. */
export async function readFilePreview(root: string, link: string): Promise<FilePreview> {
  // A file address on Windows arrives as /C:/folder/name.
  const path = resolve(root, process.platform === 'win32' ? link.replace(/^\/(?=[a-z]:[\\/])/i, '') : link)
  const kind = previewKind(path)
  if (!kind) return { error: 'This kind of file cannot be shown here.' }
  // Checked before the disk is: asking for a \\server path would already sign in to that server.
  if (!inside(resolve(root), path)) return OUTSIDE
  try {
    const real = await realpath(path)
    const home = await realpath(root)
    if (!inside(home, real) || previewKind(real) !== kind) return OUTSIDE
    const file = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const info = await file.stat({ bigint: true })
      if (!info.isFile()) return { error: 'This is not a file.' }
      // The path may have been swapped for a link between the check and the opening.
      const now = await lstat(real, { bigint: true })
      if (await realpath(path) !== real || now.ino !== info.ino || now.dev !== info.dev) return OUTSIDE
      const size = Number(info.size), limit = PREVIEW_BYTES[kind]
      const place = relative(resolve(root), path).split(sep).join('/')
      if (size > limit && !isCut(kind)) return { error: `This file is over ${limit / 1024 / 1024} MB, too large to show here.`, why: 'large', path: place }
      const bytes = new Uint8Array(Math.min(size, limit))
      let at = 0
      while (at < bytes.length) {
        const { bytesRead } = await file.read(bytes, at, bytes.length - at, at)
        if (!bytesRead) break
        at += bytesRead
      }
      return { bytes: bytes.subarray(0, at), size, truncated: size > at, path: place }
    } finally { await file.close() }
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? { error: 'File not found.', why: 'missing' } : { error: 'This file could not be read.' }
  }
}
