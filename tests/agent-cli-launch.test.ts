import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { OpenSystemTerminal } from '../packages/shared-types/project-registry.ts'
import { locateAgentCli } from '../apps/desktop/electron/agent-cli.ts'
import { SYSTEM_TERMINALS, terminalExecutable } from '../apps/desktop/electron/system-terminal-choice.ts'
import { registerTerminalProject } from './helpers/ghost-terminal.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

const enabled = process.env.GHOST_BOT_SYSTEM_TERMINAL_E2E === '1'
// The terminal may stay open after its program is killed, so clean up whole process groups.
const terminalsOf = async (pid: number) => (await Promise.all((await readdir('/proc')).filter(name => /^\d+$/.test(name)).map(async name => {
  const stat = await readFile(`/proc/${name}/stat`, 'utf8').catch(() => '')
  const [, ppid, , session] = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
  return Number(ppid) === pid && session === name ? Number(name) : 0
}))).filter(Boolean)
const only = process.env.GHOST_BOT_SYSTEM_TERMINAL_ONLY?.toLowerCase()

test('the renderer can only name a reviewed CLI, never a command or path', () => {
  const projectId = '7b1c2f34-5d6e-4f70-8a91-b2c3d4e5f607'
  assert.equal(OpenSystemTerminal.parse({ projectId, agent: 'claude' }).agent, 'claude')
  assert.equal(OpenSystemTerminal.parse({ projectId }).agent, undefined)
  for (const agent of ['bash', '/usr/bin/claude', 'claude --help', '']) assert.throws(() => OpenSystemTerminal.parse({ projectId, agent }))
  assert.throws(() => OpenSystemTerminal.parse({ projectId, agent: 'claude', args: ['-p'] }))
})

test('an installed CLI is found through its installer symlink, unless others could replace it', { skip: process.platform !== 'linux' }, async () => {
  const home = await mkdtemp(join(tmpdir(), 'ghost-agent-cli-'))
  try {
    const bin = join(home, '.local', 'bin')
    await mkdir(bin, { recursive: true })
    const file = join(home, 'version')
    const link = join(bin, 'claude')
    await writeFile(file, '#!/bin/sh\n', { mode: 0o755 })
    await symlink(file, link)
    assert.equal(locateAgentCli('claude', home), link)
    assert.notEqual(locateAgentCli('claude', home, (process.getuid?.() ?? 0) + 1), link)
    await chmod(file, 0o757)
    assert.notEqual(locateAgentCli('claude', home), link)
    await chmod(file, 0o644)
    assert.notEqual(locateAgentCli('claude', home), link)
  } finally { await rm(home, { recursive: true, force: true }) }
})

for (const terminal of SYSTEM_TERMINALS) {
  test(`${terminal.name} runs the official CLIs in the project folder`, {
    skip: !enabled ? 'set GHOST_BOT_SYSTEM_TERMINAL_E2E=1 to open real terminal windows'
      : only && only !== terminal.name.toLowerCase() ? 'not selected' : !terminalExecutable(terminal.path),
  }, async () => {
    const root = await mkdtemp(join(tmpdir(), 'ghost-agent-launch-'))
    const home = join(root, 'home')
    const project = join(root, 'my project')
    let app: Awaited<ReturnType<typeof launchWorkspaceElectron>> | undefined
    let mainPid = 0
    try {
      for (const dir of [join(home, '.local', 'bin'), project, join(root, 'cfg')]) await mkdir(dir, { recursive: true })
      await mkdir(join(root, 'data'), { mode: 0o700 })
      await writeFile(join(root, 'cfg', 'xdg-terminals.list'), terminal.id + '\n')
      // Stand-ins record how they were started, then stay open like the real CLIs.
      for (const name of ['claude', 'codex', 'agy']) await writeFile(join(home, '.local', 'bin', name),
        `#!/bin/sh\nprintf '%s\\n' "$PWD" "$#" "\${ANTHROPIC_API_KEY-unset}" > "$HOME/${name}.tmp"; mv "$HOME/${name}.tmp" "$HOME/${name}.txt"\nexec sleep 60\n`, { mode: 0o755 })
      app = await launchWorkspaceElectron(join(root, 'data'), { env: {
        HOME: home, XDG_CONFIG_HOME: join(root, 'cfg'), XDG_CONFIG_DIRS: join(root, 'none'), ANTHROPIC_API_KEY: 'must-not-reach-the-cli' } })
      mainPid = await app.evaluate(() => process.pid)
      const page = await app.firstWindow()
      await registerTerminalProject(app, page, project)
      await app.evaluate(({ BrowserWindow, dialog }) => {
        const state = globalThis as { agentDialogs?: string[]; agentAnswer?: number }
        state.agentDialogs = []
        dialog.showMessageBox = ((_window: unknown, options: Electron.MessageBoxOptions) => {
          state.agentDialogs!.push([options.title, options.message, options.detail].join('\n'))
          return Promise.resolve({ response: state.agentAnswer ?? 0, checkboxChecked: false })
        }) as typeof dialog.showMessageBox
        BrowserWindow.getAllWindows()[0].focus()
      })
      const group = page.getByRole('group', { name: 'Coding agents' })
      await group.getByRole('button', { name: 'Claude Code', exact: true }).click()
      await page.getByText('Claude Code was not opened.').waitFor()
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
      await app.evaluate(() => { (globalThis as { agentAnswer?: number }).agentAnswer = 1 })
      for (const [label, name] of [['Claude Code', 'claude'], ['Codex', 'codex'], ['Antigravity', 'agy']] as const) {
        await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].focus() })
        await group.getByRole('button', { name: label, exact: true }).click()
        let record = ''
        for (let i = 0; i < 100 && !record; i++) {
          record = await readFile(join(home, name + '.txt'), 'utf8').catch(() => '')
          if (!record) await sleep(150)
        }
        const [cwd, argc, key] = record.split('\n')
        assert.deepEqual([cwd, argc, key], [await realpath(project), '0', 'unset'], label)
      }
      const dialogs = await app.evaluate(() => (globalThis as { agentDialogs?: string[] }).agentDialogs!)
      assert.equal(dialogs.length, 4)
      assert.match(dialogs[1]!, /^Open Claude Code\?\nOpen Claude Code in .*my project\?\n/)
      assert.ok(dialogs[1]!.includes(terminal.name) && dialogs[1]!.includes(join(home, '.local', 'bin', 'claude')))
    } finally {
      for (const pid of mainPid ? await terminalsOf(mainPid) : []) { try { process.kill(-pid, 'SIGKILL') } catch { /* already gone */ } }
      await app?.close().catch(() => {})
      await sleep(300)
      await rm(root, { recursive: true, force: true })
    }
  })
}
