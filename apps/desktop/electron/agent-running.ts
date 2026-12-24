/** Which Claude Code conversation each shell holds, from the file the CLI keeps per process, and which shells have nothing running. Read only. */
import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { activeAccount } from '@ghost-bot/shared-types/accounts'

export type ClaudeProcess = { pid: number; sessionId: string; cwd: string }
export type ProcessInfo = { parent: number; name: string }
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const names = (folder: string) => readdir(folder).catch(() => [] as string[])

/** shell pid → the conversation nearest to that shell: a claude started by another claude is its helper. */
export function claudeByShell(shells: number[], claudes: ClaudeProcess[], table: ReadonlyMap<number, ProcessInfo>): Map<number, ClaudeProcess> {
  const found = new Map<number, { depth: number; claude: ClaudeProcess }>()
  for (const claude of claudes) {
    if (!/^(claude|node)(\.exe)?$/i.test(table.get(claude.pid)?.name ?? '')) continue
    let pid = claude.pid
    for (let depth = 0; depth < 8; depth++) {
      pid = table.get(pid)?.parent ?? 0
      if (!pid) break
      if (!shells.includes(pid)) continue
      if (!(found.get(pid) && found.get(pid)!.depth <= depth)) found.set(pid, { depth, claude })
      break
    }
  }
  return new Map([...found].map(([shell, { claude }]) => [shell, claude]))
}

async function claudeHomes(home: string, accounts = process.env.GHOST_BOT_ACCOUNTS_DIR): Promise<string[]> {
  const extra = accounts ? (await names(join(accounts, 'claude'))).map(id => join(accounts, 'claude', id)) : []
  return [join(home, '.claude'), ...extra]
}

export async function claudeProcesses(home = homedir()): Promise<ClaudeProcess[]> {
  const found: ClaudeProcess[] = []
  for (const folder of await claudeHomes(home)) {
    for (const name of await names(join(folder, 'sessions'))) {
      if (!/^\d+\.json$/.test(name)) continue
      try {
        const value = JSON.parse(await readFile(join(folder, 'sessions', name), 'utf8')) as Record<string, unknown>
        if (value.kind === 'interactive' && value.entrypoint === 'cli' && Number.isSafeInteger(value.pid) &&
            typeof value.sessionId === 'string' && ID.test(value.sessionId) && typeof value.cwd === 'string') {
          found.push({ pid: value.pid as number, sessionId: value.sessionId, cwd: value.cwd })
        }
      } catch { /* being written */ }
    }
  }
  return found
}

/** Whether `claude --resume` will find it under the account in use now. */
export async function claudeSaved(sessionId: string, home = homedir()): Promise<boolean> {
  if (!ID.test(sessionId)) return false
  const projects = join(activeAccount('claude')?.home ?? join(home, '.claude'), 'projects')
  for (const folder of await names(projects)) if ((await names(join(projects, folder))).includes(sessionId + '.jsonl')) return true
  return false
}

export function processTable(): Promise<Map<number, ProcessInfo>> {
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const script = 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.Name)" }'
  return new Promise(resolve => execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', script],
    { windowsHide: true, timeout: 10_000, maxBuffer: 4 * 1024 * 1024 }, (_error, out) => resolve(new Map(
      String(out).split('\n').flatMap(line => {
        const [pid, parent, ...name] = line.trim().split(' ')
        return Number(pid) ? [[Number(pid), { parent: Number(parent), name: name.join(' ') }] as const] : []
      })))))
}

export type ShellProcess = ProcessInfo & { /** Linux only: the terminal device, 0 for a daemon that left it. */ tty?: number }

/** Shells with a child: a command, a REPL, an agent or a background job. A program that left the terminal is not counted. */
export function busyShells(shells: readonly number[], table: ReadonlyMap<number, ShellProcess>): Set<number> {
  const children = new Map<number, number[]>()
  for (const [pid, { parent }] of table) if (parent !== pid) children.set(parent, [...(children.get(parent) ?? []), pid])
  const busy = new Set<number>()
  for (const shell of shells) {
    const own = table.get(shell)
    let kids = (children.get(shell) ?? []).filter(pid => table.get(pid)!.tty === undefined || table.get(pid)!.tty === own?.tty)
    // Git\bin\bash.exe is only a starter: the shell itself is the one bash.exe under it.
    if (kids.length === 1 && [shell, kids[0]!].every(pid => /^bash\.exe$/i.test(table.get(pid)?.name ?? ''))) kids = children.get(kids[0]!) ?? []
    // Not in the list at all: nothing is known, so it is not idle.
    if (!own || kids.length) busy.add(shell)
  }
  return busy
}

/** One line of /proc/<pid>/stat; the name is in brackets and may hold spaces and brackets itself. */
export function parseStat(line: string): [number, ShellProcess] | null {
  const match = /^(\d+) \((.*)\) (\S) (\d+) \d+ \d+ (-?\d+) /s.exec(line)
  return match && match[3] !== 'Z' ? [Number(match[1]), { name: match[2]!, parent: Number(match[4]), tty: Number(match[5]) }] : null
}

/** Null when the system would not say. */
export async function shellProcesses(): Promise<Map<number, ShellProcess> | null> {
  const table: Map<number, ShellProcess> = process.platform === 'win32' ? await processTable()
    : new Map((await Promise.all((await readdir('/proc').catch(() => [] as string[])).filter(name => /^\d+$/.test(name))
      .map(pid => readFile(`/proc/${pid}/stat`, 'utf8').then(parseStat, () => null)))).filter(item => item !== null))
  return table.size ? table : null
}
