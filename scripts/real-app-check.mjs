// Real-app check: optionally builds, then opens the real app on a throwaway profile (--ghost-real-app-check),
// clicks through Ghost Bot's own scenario and keeps a screenshot after each step.
// node scripts/real-app-check.mjs --app <GhostBot.exe> [--build "<command>"] [--out <folder>]
// Prints one JSON line per step and writes <out>/<run>/run.json; keeps the 5 newest runs. Exit 0 passed, 1 failed, 2 build error.
import { spawnSync } from 'node:child_process'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { _electron as electron } from 'playwright-core'
import { progress, pruneRuns, runName, runSteps } from './real-app-check-lib.mjs'

const { values } = parseArgs({ options: { app: { type: 'string' }, build: { type: 'string' }, out: { type: 'string' } } })
if (!values.app) { console.error('Give --app <path to the built app>'); process.exit(64) }
const base = resolve(values.out ?? process.env.GHOST_CHECK_OUT ?? join(tmpdir(), 'ghost-real-app-checks'))
const folder = join(base, runName())
mkdirSync(folder, { recursive: true })
const startedAt = new Date().toISOString()
const save = run => { writeFileSync(join(folder, 'run.json'), JSON.stringify({ startedAt, app: values.app, ...run }, null, 2)); pruneRuns(base) }
const done = []
let steps = []
// Each step is written as it starts and as it finishes, so the app can show the run while it goes.
const say = line => {
  if (line.start !== undefined) return save({ status: 'running', phase: 'checking', steps: progress(steps, done, line.start) })
  console.log(JSON.stringify(line))
  if (line.step) { const { step: _, ...result } = line; done.push(result); save({ status: 'running', phase: 'checking', steps: progress(steps, done, -1) }) }
}
save({ status: 'running', phase: values.build ? 'building' : 'checking', steps: [] })

if (values.build) {
  const built = spawnSync(values.build, { shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (built.status !== 0) {
    const log = `${built.stdout ?? ''}${built.stderr ?? ''}`.trim().split('\n').slice(-20).join('\n')
    save({ status: 'build-error', build: values.build, log, steps: [] })
    say({ status: 'build-error', folder, log })
    process.exit(2)
  }
}

const app = await electron.launch({ executablePath: values.app, args: ['--ghost-real-app-check'], timeout: 90_000 })
let run
let live
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(20_000)
  await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window?.setSize(1440, 900); window?.center() })
  const button = name => page.getByRole('button', { name, exact: true })
  const visible = locator => locator.first().waitFor().then(() => true, () => false)
  steps = [
    { action: 'Open the app', expected: 'The Ghost Bot window opens with the chat', run: async () => { await page.waitForFunction(() => window.ghostBot); return page.title() }, pass: title => /Ghost Bot/i.test(title) },
    { action: 'Press Ghost Terminal', expected: 'Terminal shows its project list and Add project', run: async () => { await button('Ghost Terminal').click(); return visible(button('Add project')) }, pass: Boolean },
    { action: 'Press Chat and terminal side by side', expected: 'Chat and terminal show together', run: async () => { await button('Chat and terminal side by side').click(); return visible(page.locator('.wt-workspace')) }, pass: Boolean },
    { action: 'Press Ghost Chat', expected: 'The message box is back', run: async () => { await button('Ghost Chat').click(); return visible(page.getByRole('textbox')) }, pass: Boolean },
    { action: 'Open Settings', expected: 'The Settings window opens', run: async () => { await button('Open Settings').first().click(); return visible(page.getByRole('dialog', { name: 'Settings' })) }, pass: Boolean },
    { action: 'Press Escape', expected: 'Settings closes', run: async () => { await page.keyboard.press('Escape'); await page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'hidden' }); return true }, pass: Boolean },
  ]
  // A picture of the window every second while the steps run; written aside and renamed, so it is never read half written.
  let shooting = false
  live = setInterval(() => {
    if (shooting) return
    shooting = true
    page.screenshot().then(png => { writeFileSync(join(folder, 'live.tmp'), png); renameSync(join(folder, 'live.tmp'), join(folder, 'live.png')) })
      .catch(() => {}).finally(() => { shooting = false })
  }, 1000)
  run = await runSteps(steps, async index => {
    const shot = `step-${index + 1}.png`
    await page.screenshot({ path: join(folder, shot) })
    return shot
  }, say)
} catch (error) {
  run = { status: 'failed', steps: [], error: error instanceof Error ? error.message.split('\n')[0] : String(error) }
} finally {
  clearInterval(live)
  await app.close().catch(() => {})
  rmSync(join(folder, 'live.png'), { force: true })
  rmSync(join(folder, 'live.tmp'), { force: true })
}
save(run)
say({ status: run.status, folder })
process.exit(run.status === 'passed' ? 0 : 1)
