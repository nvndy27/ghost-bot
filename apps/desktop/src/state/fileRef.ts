/** A file named in a reply: `src/a.ts`, `src/a.ts:12`, `src/a.ts:12:3`, `src/a.ts#L12`, `./data.csv`, `C:\x\y.ts`, `file:///x/y.ts`. */
export interface FileRef { path: string; line?: number; /** Show it as it is meant to be seen, not its source. */ look?: boolean }

const REF = /^(?:file:\/\/(?:localhost)?)?((?:[a-z]:[\\/]|[\\/]|\.{1,2}[\\/])?(?:[\w .@()+-]+[\\/])*[\w@()+-][\w .@()+-]*\.[a-z0-9]{1,10})(?::(\d{1,7})(?::\d{1,5})?|#L(\d{1,7})(?:-L?\d{1,7})?)?$/i

export function parseFileRef(raw: string): FileRef | null {
  let text = raw.trim().replace(/^<(.*)>$/, '$1')
  try { text = decodeURI(text) } catch { /* keep it as written */ }
  const match = REF.exec(text)
  if (!match) return null
  const path = match[1]!
  // A bare "v1.2" or "e.g" is not a file: a bare name needs a folder or a letter in its extension.
  if (!/[\\/]/.test(path) && !/\.[a-z][a-z0-9]*$/i.test(path)) return null
  const line = Number(match[2] ?? match[3])
  return line > 0 ? { path, line } : { path }
}

/** The path inside the project, or null when it points outside it. */
export function projectRelative(projectPath: string, path: string): string | null {
  const norm = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '')
  const file = norm(path).replace(/^\.\//, '')
  const absolute = /^([a-z]:)?\//i.test(file)
  if (!absolute) return file.split('/').includes('..') ? null : file
  const root = norm(projectPath)
  const windows = /^[a-z]:/i.test(root)
  const same = (a: string, b: string) => windows ? a.toLowerCase() === b.toLowerCase() : a === b
  return same(file.slice(0, root.length + 1), root + '/') ? file.slice(root.length + 1) : null
}

/** Asks the Files tab to open a file at a line. */
export const openFileRefEvent = 'ghost-open-file-ref'
export function openFileRef(ref: FileRef): void {
  window.dispatchEvent(new CustomEvent<FileRef>(openFileRefEvent, { detail: ref }))
}

/** Whether a named file is in the open project; set by the workspace, which knows the project. Unknown means no. */
let check: (ref: FileRef) => boolean | Promise<boolean> = () => false
const listeners = new Set<() => void>()
export function setFileCheck(next: (ref: FileRef) => boolean | Promise<boolean>): void {
  check = next
  for (const listener of listeners) listener()
}
export function onFileCheckChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
/** The answer, or a promise while the folder is read. */
export function fileExists(ref: FileRef): boolean | Promise<boolean> {
  try {
    const answer = check(ref)
    return typeof answer === 'boolean' ? answer : answer.catch(() => false)
  } catch { return false }
}
