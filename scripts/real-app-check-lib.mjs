// The parts of a real-app check that do not drive a window: run steps in order, stop at the first failure, keep 5 runs.
import { readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Runs each step: its action returns what was seen, `pass` says whether that is what was expected.
 * After a failure the remaining steps are not run. `shoot(index)` takes the screenshot after each step that ran.
 */
export async function runSteps(steps, shoot, report = () => {}) {
  const results = []
  let failed = false
  for (const [index, step] of steps.entries()) {
    if (failed) { results.push({ action: step.action, expected: step.expected, status: 'not-run' }); continue }
    report({ start: index })
    let seen
    let error
    const started = Date.now()
    try { seen = await step.run() } catch (cause) { error = cause instanceof Error ? cause.message.split('\n')[0] : String(cause) }
    const passed = error === undefined && step.pass(seen)
    let shot
    try { shot = await shoot(index) } catch { /* a window that closed has nothing to show */ }
    const result = { action: step.action, expected: step.expected, seen: error ? `Error: ${error}` : String(seen), status: passed ? 'passed' : 'failed',
      ms: Date.now() - started, at: new Date().toISOString(), ...(shot ? { shot } : {}) }
    results.push(result)
    report({ step: index + 1, ...result })
    failed = !passed
  }
  return { status: failed ? 'failed' : 'passed', steps: results }
}

/** The steps as the run shows them while step `current` runs: the finished ones, that one running, the rest not run yet. */
export function progress(steps, done, current) {
  return steps.map((step, index) => index < done.length ? done[index]
    : { action: step.action, expected: step.expected, status: index === current ? 'running' : 'not-run' })
}

/** Keeps the newest `keep` run folders (named so they sort by time) and removes the rest. */
export function pruneRuns(base, keep = 5) {
  let names
  try { names = readdirSync(base).filter(name => statSync(join(base, name)).isDirectory()) } catch { return [] }
  const old = names.sort().slice(0, Math.max(0, names.length - keep))
  for (const name of old) rmSync(join(base, name), { recursive: true, force: true })
  return old
}

/** A folder name that sorts by time and is safe on Windows. */
export const runName = (date = new Date()) => date.toISOString().replace(/[:.]/g, '-')
