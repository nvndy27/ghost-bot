// Runs a project's own real-app check (`real-app-check` in its package.json) and reads back its last runs.
// The check writes <out>/<run>/run.json and step-N.png (scripts/real-app-check.mjs in this repo).
import { spawn, type ChildProcess } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import type { RealAppCheckRun as CheckRun, RealAppCheckStep as CheckStep } from '@ghost-bot/shared-types/project-registry'

const RUN = /^\d{4}-\d{2}-\d{2}T[\d-]+Z$/
const SHOT = /^step-\d{1,3}\.png$/
const STATUS = new Set(['running', 'passed', 'failed', 'build-error'])
const text = (value: unknown, max = 2000) => typeof value === 'string' ? value.slice(0, max) : undefined

/** Whether the project has a real-app check of its own. */
export async function hasCheck(projectPath: string): Promise<boolean> {
  try {
    const pkg: unknown = JSON.parse(await readFile(join(projectPath, 'package.json'), 'utf8'))
    const scripts = pkg && typeof pkg === 'object' && 'scripts' in pkg ? pkg.scripts : undefined
    return Boolean(scripts && typeof scripts === 'object' && 'real-app-check' in scripts && typeof scripts['real-app-check'] === 'string')
  } catch { return false }
}

/** A run.json as written by the check, kept to the fields the screen shows; anything else is dropped. */
export function readRun(id: string, raw: unknown): CheckRun | undefined {
  if (!raw || typeof raw !== 'object' || !('status' in raw) || !STATUS.has(raw.status as string)) return undefined
  const value = raw as Record<string, unknown>
  const steps = Array.isArray(value.steps) ? value.steps.slice(0, 100).flatMap((step: unknown): CheckStep[] => {
    if (!step || typeof step !== 'object') return []
    const item = step as Record<string, unknown>
    const status = item.status
    if (status !== 'passed' && status !== 'failed' && status !== 'not-run' && status !== 'running') return []
    const shot = text(item.shot)
    const seen = text(item.seen)
    const ms = typeof item.ms === 'number' && Number.isFinite(item.ms) && item.ms >= 0 ? Math.round(item.ms) : undefined
    const at = text(item.at, 40)
    return [{ action: text(item.action, 200) ?? '', expected: text(item.expected, 400) ?? '', status,
      ...(seen !== undefined ? { seen } : {}), ...(shot && SHOT.test(shot) ? { shot } : {}), ...(ms !== undefined ? { ms } : {}), ...(at ? { at } : {}) }]
  }) : []
  const startedAt = text(value.startedAt, 40)
  const log = text(value.log, 8000)
  const error = text(value.error)
  return { id, status: value.status as CheckRun['status'], steps,
    ...(value.phase === 'building' || value.phase === 'checking' ? { phase: value.phase } : {}),
    ...(startedAt ? { startedAt } : {}), ...(log ? { log } : {}), ...(error ? { error } : {}) }
}

/** The newest runs first, at most five. */
export async function listRuns(base: string, keep = 5): Promise<CheckRun[]> {
  let names: string[]
  try { names = (await readdir(base)).filter(name => RUN.test(name)).sort().reverse().slice(0, keep) } catch { return [] }
  const runs = await Promise.all(names.map(async name => {
    try { return readRun(name, JSON.parse(await readFile(join(base, name, 'run.json'), 'utf8'))) } catch { return undefined }
  }))
  return runs.filter(run => run !== undefined)
}

/** A screenshot of a run (a step's, or `live.png` while a step runs), as a data URL; undefined when the names are not ones the check writes. */
export async function readShot(base: string, run: string, shot: string): Promise<string | undefined> {
  if (!RUN.test(run) || !(SHOT.test(shot) || shot === 'live.png')) return undefined
  try { return 'data:image/png;base64,' + (await readFile(join(base, run, shot))).toString('base64') } catch { return undefined }
}

/** Starts the project's check; the output folder goes in through the environment, never into the command line. */
export function startCheck(projectPath: string, out: string, done: (code: number | null) => void): ChildProcess {
  // Its own process group off Windows, so Stop can end the shell and the app it opened together.
  const child = spawn('npm run --silent real-app-check', { cwd: projectPath, shell: true, windowsHide: true, stdio: 'ignore',
    detached: process.platform !== 'win32', env: { ...process.env, GHOST_CHECK_OUT: out } })
  child.once('error', () => done(null))
  child.once('exit', code => done(code))
  return child
}

/** Ends a running check with everything it started (the build, the test app). */
export function stopCheck(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).once('error', () => child.kill())
  else try { process.kill(-child.pid, 'SIGTERM') } catch { child.kill() }
}

/** A run left as running with no check behind it was stopped or crashed: show it as failed. */
export function settle(runs: CheckRun[], running: boolean): CheckRun[] {
  return running || runs[0]?.status !== 'running' ? runs
    : [{ ...runs[0], status: 'failed', error: 'The check stopped before it finished.', steps: runs[0].steps.map(step => step.status === 'running' ? { ...step, status: 'not-run' } : step) }, ...runs.slice(1)]
}
