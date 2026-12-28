/** Installs an official agent CLI in the background with its maker's own installer (agent-installers.ts). The window names the
 *  agent; the command is fixed here. Nothing is typed for the person: an installer that asks gets no answer. */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { AGENT_INSTALLERS, installCommand } from '@ghost-bot/shared-types/agent-installers'
import { AGENT_CLI_LABELS, type AgentCli } from '@ghost-bot/shared-types/project-registry'
import type { AgentSetupDto } from '@ghost-bot/shared-types/ipc'

const windows = process.platform === 'win32'
const LIMIT_MS = 15 * 60_000
const LOG_CHARS = 8000

/** The person's own settings (home, proxy, language). Ghost Bot's own and anything that looks like a key stay here.
 *  PowerShell 7 leaves a PSModulePath that Windows PowerShell cannot load its own modules from. */
export const installEnv = (from: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(Object.entries(from).filter(([name]) => !/^(GHOST_|ELECTRON_|NODE_OPTIONS$|PSModulePath$)|KEY|TOKEN|SECRET|PASSWORD/i.test(name))),
  // Codex's installer otherwise ends with a question: start it now?
  CODEX_NON_INTERACTIVE: '1',
})

/** Why an installer stopped, in words a person can act on. */
export function installFailure(agent: AgentCli, log: string, code: number | null): string {
  const { host } = AGENT_INSTALLERS[agent]
  if (/error: 403|\(403\)|403 Forbidden/i.test(log)) return `${host} refused the download (403). It may not serve this country or network.`
  if (/could ?n[o']t (be )?resolve|could not be resolved|unable to connect|failed to connect|timed out|connection (was )?(refused|reset|closed)|network is unreachable/i.test(log)) {
    return `${host} did not answer. Check the network.`
  }
  if (/antivirus|contains a virus|malicious content/i.test(log)) return 'The antivirus on this computer stopped the installer.'
  if (/not enough space|no space left/i.test(log)) return 'The disk is full.'
  if (/curl: (command )?not found/i.test(log)) return 'curl is not installed. Install curl, then try again.'
  return code ? `The installer stopped with code ${code}.` : `The installer finished, but ${AGENT_CLI_LABELS[agent]} was not found.`
}

function start(command: string): ChildProcess {
  const options = { env: installEnv(process.env), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] as ['ignore', 'pipe', 'pipe'] }
  if (!windows) return spawn('/bin/bash', ['-c', 'set -o pipefail; ' + command], { ...options, detached: true })
  // Windows PowerShell is on every Windows. Its progress bar makes a download many times slower.
  const setup = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ProgressPreference = "SilentlyContinue"; [Net.ServicePointManager]::SecurityProtocol = "Tls12"; '
  return spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', setup + command], options)
}

function end(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  const { pid } = child
  if (windows) {
    execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, error => { if (error) child.kill() })
    return
  }
  try { process.kill(-pid, 'SIGTERM') } catch { child.kill() }
  setTimeout(() => { try { process.kill(-pid, 'SIGKILL') } catch { /* gone */ } }, 2000).unref()
}

type Options = {
  /** Where the program is, or null. An install counts only when this finds it. */
  locate(agent: AgentCli): string | null
  /** The program is there now. */
  done?(agent: AgentCli): void
  /** For tests. */
  command?(agent: AgentCli): string
  before?(): Promise<void>
  ms?: number | undefined
}
type Run = { child: ChildProcess; startedAt: number; log: string; stopped?: 'person' | 'time' }

export class AgentInstaller {
  private readonly runs = new Map<AgentCli, Run>()
  private readonly ended = new Map<AgentCli, { log: string; reason?: string }>()
  private readonly options: Options

  constructor(options: Options) { this.options = options }

  state(agent: AgentCli): AgentSetupDto {
    const run = this.runs.get(agent)
    if (run) return { agent, state: 'installing', startedAt: run.startedAt, log: this.text(run.log) }
    const last = this.ended.get(agent)
    if (this.options.locate(agent)) return { agent, state: 'installed', log: last?.log ?? '' }
    return last?.reason ? { agent, state: 'failed', reason: last.reason, log: last.log } : { agent, state: 'missing', log: '' }
  }

  install(agent: AgentCli): void {
    if (this.runs.has(agent) || this.options.locate(agent)) return
    this.ended.delete(agent)
    const child = start(this.options.command?.(agent) ?? installCommand(agent, windows))
    const run: Run = { child, startedAt: Date.now(), log: '' }
    this.runs.set(agent, run)
    const add = (data: Buffer) => { run.log = (run.log + data.toString()).slice(-LOG_CHARS * 2) }
    child.stdout?.on('data', add)
    child.stderr?.on('data', add)
    const timer = setTimeout(() => { run.stopped = 'time'; end(child) }, this.options.ms ?? LIMIT_MS)
    const finish = async (code: number | null) => {
      clearTimeout(timer)
      await this.options.before?.()
      if (this.runs.get(agent) !== run) return
      this.runs.delete(agent)
      const log = this.text(run.log)
      const found = Boolean(this.options.locate(agent))
      if (run.stopped === 'person' && !found) return
      this.ended.set(agent, found ? { log } : { log, reason: run.stopped === 'time' ? 'The installer took too long and was stopped.' : installFailure(agent, log, code) })
      if (found) this.options.done?.(agent)
    }
    child.once('error', error => { add(Buffer.from(error.message)); void finish(1) })
    // A program the installer left running can hold the output open, so its own end counts, not the pipe's.
    child.once('exit', code => { setTimeout(() => { child.stdout?.destroy(); child.stderr?.destroy(); void finish(code) }, 100) })
  }

  stop(agent: AgentCli): void {
    const run = this.runs.get(agent)
    if (!run) return
    run.stopped = 'person'
    end(run.child)
  }
  stopAll(): void { for (const agent of this.runs.keys()) this.stop(agent) }

  /** Plain text; of a line redrawn in place, only how it ended. */
  private text(log: string): string {
    return stripVTControlCharacters(log).replace(/\r\n/g, '\n').replace(/^.*\r(?!\n)/gm, '').trim().slice(-LOG_CHARS)
  }
}
