/** Past Claude Code and Codex sessions of one project, read from the files those CLIs keep. Nothing leaves the computer. */
import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import type { AgentSession } from '@ghost-bot/shared-types/ipc'
import { activeAccount } from '@ghost-bot/shared-types/accounts'

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/
const CHUNK = 256 * 1024

async function ends(path: string): Promise<{ head: string; tail: string; mtime: number }> {
  const file = await open(path, 'r')
  try {
    const { size, mtimeMs } = await file.stat()
    const read = async (from: number) => {
      const buffer = Buffer.alloc(Math.min(CHUNK, size - from))
      await file.read(buffer, 0, buffer.length, from)
      return buffer.toString('utf8')
    }
    return { head: await read(0), tail: await read(Math.max(0, size - CHUNK)), mtime: mtimeMs }
  } finally { await file.close() }
}

/** The last complete `"key":"…"` in the text, unescaped. */
function field(text: string, key: string, first = false): string {
  const found = [...text.matchAll(new RegExp(`"${key}":("(?:[^"\\\\]|\\\\.)*")`, 'g'))]
  const raw = (first ? found[0] : found.at(-1))?.[1]
  try { return raw ? JSON.parse(raw) as string : '' } catch { return '' }
}

// Windows CLIs may record the same folder with another letter case.
const same = (path: string) => sep === '\\' ? path.toLowerCase() : path
/** A null root means every folder. */
const inside = (cwd: string, root: string | null) => Boolean(cwd) &&
  (root === null || same(cwd) === same(root) || same(cwd).startsWith(same(root) + sep))
const short = (text: string, max = 120) => text.replace(/\s+/g, ' ').trim().slice(0, max)
const names = (folder: string) => readdir(folder).catch(() => [] as string[])

async function newest(paths: string[], limit: number): Promise<string[]> {
  const dated = await Promise.all(paths.map(async path => ({ path, at: (await stat(path).catch(() => null))?.mtimeMs ?? 0 })))
  return dated.sort((a, b) => b.at - a.at).slice(0, limit).map(item => item.path)
}

async function claudeSessions(root: string | null, home: string): Promise<AgentSession[]> {
  const base = join(activeAccount('claude')?.home ?? join(home, '.claude'), 'projects')
  // Claude Code names the folder after the path with every other character replaced; the cwd check below is exact.
  const prefix = root === null ? undefined : same(root.replace(/[^a-zA-Z0-9]/g, '-'))
  const files: string[] = []
  for (const folder of await names(base)) {
    if (prefix !== undefined && same(folder) !== prefix && !same(folder).startsWith(prefix + '-')) continue
    for (const name of await names(join(base, folder))) if (name.endsWith('.jsonl')) files.push(join(base, folder, name))
  }
  const sessions: AgentSession[] = []
  for (const path of await newest(files, 150)) {
    const id = UUID.exec(path.slice(path.lastIndexOf(sep)))?.[0]
    const data = id ? await ends(path).catch(() => null) : null
    const cwd = data ? field(data.head, 'cwd', true) : ''
    const title = data ? short(field(data.tail, 'aiTitle') || field(data.head, 'aiTitle') || field(data.tail, 'lastPrompt')) : ''
    // Background `claude -p` runs (plugins, scripts) are not conversations to resume.
    if (data && field(data.head, 'entrypoint', true).startsWith('sdk')) continue
    if (id && data && title && inside(cwd, root)) sessions.push({ agent: 'claude', id, cwd, title, updatedAt: data.mtime, summary: lastReply(data.tail) })
  }
  return sessions
}

/** The first thing the person typed; Codex also records its own context as user messages starting with a tag or a heading. */
function codexTitle(head: string): string {
  for (const line of head.split('\n')) {
    if (!line.includes('"role":"user"')) continue
    try {
      const { content } = (JSON.parse(line) as { payload: { content: { text?: string }[] } }).payload
      const text = content.map(part => part.text ?? '').find(part => part.trim() && !/^\s*[<#]/.test(part))
      if (text) return short(text)
    } catch { /* cut off at the end of the chunk */ }
  }
  return ''
}

/** The start of the agent's last reply: what the session was doing when it stopped. */
function lastReply(tail: string): string {
  const lines = tail.split('\n')
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]!
    if (!line.includes('"role":"assistant"')) continue
    try {
      const entry = JSON.parse(line) as { message?: { content?: unknown }; payload?: { content?: unknown } }
      const content = entry.message?.content ?? entry.payload?.content
      const text = Array.isArray(content) ? (content as { text?: string }[]).map(part => part.text ?? '').join(' ') : ''
      // Plain words only: keep a link's text, drop its address and the Markdown marks.
      if (text.trim()) return short(text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/[*`#>]+|^\s*[-+] /gm, ''), 180)
    } catch { /* first line of the chunk is cut */ }
  }
  return ''
}

async function codexSessions(root: string | null, home: string): Promise<AgentSession[]> {
  const files: string[] = []
  const walk = async (folder: string, depth: number): Promise<void> => {
    for (const name of await names(folder)) {
      if (depth < 3) await walk(join(folder, name), depth + 1)
      else if (name.startsWith('rollout-') && name.endsWith('.jsonl')) files.push(join(folder, name))
    }
  }
  await walk(join(activeAccount('codex')?.home ?? join(home, '.codex'), 'sessions'), 0)
  const sessions: AgentSession[] = []
  for (const path of await newest(files, 200)) {
    const id = UUID.exec(path.slice(path.lastIndexOf(sep)))?.[0]
    const data = id ? await ends(path).catch(() => null) : null
    const cwd = data ? field(data.head, 'cwd', true) : ''
    // Ghost Bot's own bots write here too, from the same folder. Their chats are not a terminal's, and Codex does not resume them there.
    if (!id || !data || !inside(cwd, root) || field(data.head, 'originator', true).startsWith('ghost-bot')) continue
    const title = codexTitle(data.head)
    sessions.push({ agent: 'codex', id, cwd, title: title || 'Codex session', updatedAt: data.mtime, summary: lastReply(data.tail) })
  }
  return sessions
}

export async function listAgentSessions(root: string | null, home = homedir()): Promise<AgentSession[]> {
  const all = await Promise.all([claudeSessions(root, home), codexSessions(root, home)])
  return all.flat().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 100)
}

