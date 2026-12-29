import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// What a command or a terminal printed is a dark screen in a card: docs/DESIGN_SYSTEM.md, Bot chat.
test('commands, terminal results and attached output are cards, and Open all shows the whole output beside the chat', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-output-')))
  const project = join(root, 'shop')
  await mkdir(project); await mkdir(join(root, 'data'), { mode: 0o700 })
  const app = await launchWorkspaceElectron(join(root, 'data'))
  const page = await app.firstWindow()
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }
  try {
    page.setDefaultTimeout(10_000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    const all = [...Array.from({ length: 212 }, (_, i) => `dist/assets/chunk-${i}.js      ${i} kB`), 'Chunks over 500 kB: editor, index', '✓ built in 14.02s'].join('\n')
    await app.evaluate(({ BrowserWindow, dialog, ipcMain }, { folder, all }) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      BrowserWindow.getAllWindows()[0]!.setSize(1500, 940)
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => Promise<Record<string, unknown>>> })._invokeHandlers
      const real = handlers.get('ghost:messages:list')!
      const state = globalThis as unknown as { said: unknown[]; asked: unknown }
      state.said = []
      ipcMain.removeHandler('ghost:messages:list')
      ipcMain.handle('ghost:messages:list', async (...args) => ({ ...await real(...args), messages: state.said }))
      ipcMain.removeHandler('ghost:runs:events')
      ipcMain.handle('ghost:runs:events', async (_event, params) => { state.asked = params; return { events: [{ id: 'e', runId: 'r', seq: 9, eventKey: 'k', type: 'tool.completed', payload: { output: all }, timestamp: '' }], hasMore: false, lastSeq: 9 } })
    }, { folder: project, all })
    await page.evaluate(async folder => {
      const bridge = window.ghostBot!
      const projectId = (await bridge.addProject())!.projectId
      const seed = (await bridge.listBots()).bots[0]!
      await bridge.setActiveBot((await bridge.createBot({ name: 'Dev', description: '', instructions: '', avatar: seed.avatar, runtimeId: 'mock-offline', modelId: seed.modelId,
        effort: 'medium', workspacePath: folder, projectId, permission: 'ask-approval' })).id)
    }, project)
    const box = page.getByRole('textbox', { name: /^Message Dev/ })
    const start = Date.UTC(2026, 11, 29, 3), at = (second: number) => new Date(start + second * 1000).toISOString()
    type Step = [label: string, detail: string, from: number, to: number, more?: object]
    const say = async (...turns: [ask: string, text: string, steps: Step[]][]) => {
      const row = (id: string, role: string, text: string, meta = {}) => ({ id, sessionId: 's', role, text, status: 'complete', seqOrder: 0, createdAt: at(0), updatedAt: at(0), meta })
      const said = turns.flatMap(([ask, text, steps], turn) => [row(`u${turn}`, 'user', ask), row(`a${turn}`, 'assistant', text, { endedAt: at(steps.at(-1)?.[3] ?? 6),
        tools: steps.map(([label, detail, from, to, more], index) => ({ id: `t${index}`, label, detail, at: 0, status: 'done', startedAt: at(from), endedAt: at(to), ...more })) })])
      await app.evaluate((_electron, said) => { (globalThis as unknown as { said: unknown }).said = said }, said)
      await page.reload()
      await box.waitFor()
      const turn = page.locator('.gb-assistant-turn').last()
      await turn.locator('.gb-message-actions').waitFor()
      return turn
    }

    // Finished: rows in the list of steps, and a card under the row that is opened.
    let turn = await say(['Sửa nút Export rồi chạy kiểm tra', 'Nút Export đã tải được file trên Safari. Cả 6 bài kiểm tra đều qua.', [
      ['Read', 'src/lib/export.ts', 0, 1, { output: 'export const a = 1' }], ['Edit', 'src/lib/export.ts', 1, 5, { output: 'The file was updated.' }],
      ['commandExecution', `/bin/bash -lc 'pnpm test export'`, 5, 10.8, { exitCode: 0, output: 'RUN  tests/export.test.ts\n✓ tạo file CSV đúng dấu tiếng Việt\n✓ tải được file trên Safari\n✓ đơn hàng trống vẫn tải được\n\nTests  6 passed\nTime   5.8s' }],
      ['Bash', 'rm -rf dist', 11, 11.2]]])
    await turn.getByRole('button', { name: /^Worked for/ }).click()
    const row = turn.locator('.gb-tool-row').nth(2)
    assert.match(await row.locator('summary').innerText(), /Ran\s+pnpm test export\s+5\.8s/)
    await row.locator('summary').click()
    assert.equal(await row.locator('.gb-command-card header').count(), 0, 'the row names the command already')
    assert.equal(await row.locator('[data-tone="good"]').count(), 4)
    assert.equal(await turn.locator('.gb-tool-row').nth(3).evaluate(element => element.tagName), 'DIV', 'a command that printed nothing does not open')
    await shot('terminal-1')

    // Running: its own card, with what it has printed so far.
    await app.evaluate((_electron, now) => {
      const state = globalThis as unknown as { said: { status: string; createdAt: string; text: string; meta: { endedAt?: string; tools: object[] } }[] }
      const reply = state.said[1]!
      Object.assign(reply, { status: 'streaming', text: 'Mình đã sửa xong, giờ chạy lại phần kiểm tra.', createdAt: new Date(now - 48_000).toISOString() })
      reply.meta = { tools: [{ id: 'a', label: 'Edit', detail: 'src/lib/export.ts', status: 'done', at: 0, startedAt: new Date(now - 48_000).toISOString(), endedAt: new Date(now - 40_000).toISOString() },
        { id: 'b', label: 'commandExecution', detail: 'pnpm test export', status: 'running', at: 46, startedAt: new Date(now - 12_000).toISOString(), live: 'RUN  tests/export.test.ts\n✓ tạo file CSV đúng dấu tiếng Việt\n✓ tải được file trên Safari' }] }
    }, Date.now())
    await page.reload()
    const running = page.getByRole('region', { name: 'Command pnpm test export' })
    await running.getByText(/^Running, 1\ds$/).waitFor()
    assert.equal(await page.locator('.gb-step-line').count(), 1, 'the card says all a line for that one command would')
    assert.equal(await running.getByRole('button').count(), 0)
    await shot('terminal-0')

    // Failed: its card stands in the reply, and says how it failed.
    turn = await say(['Sửa nút Export rồi chạy kiểm tra', 'Mình đã sửa phần tạo file, nhưng còn một bài kiểm tra chưa qua: Safari nhận tên file trống.', [
      ['Edit', 'src/lib/export.ts', 0, 4], ['Bash', 'pnpm test export', 4, 10.2, { status: 'failed', output: 'Exit code 1\n ❯ tests/export.test.ts  6 tests, 1 failed\n × tải được file trên Safari\n   expected: "don-hang.csv"\n   received: ""\n   at tests/export.test.ts:42:18\n\nTests  1 failed, 5 passed\nTime   6.2s' }]]])
    const failed = turn.getByRole('region', { name: 'Command pnpm test export' })
    await failed.getByText('Failed after 6.2s, exit code 1').waitFor()
    assert.doesNotMatch(await failed.locator('.gb-screen').innerText(), /Exit code/)
    await failed.getByRole('button', { name: 'Send to terminal' }).waitFor()
    await shot('terminal-2')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    assert.equal(await failed.locator('.gb-screen-box').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(20, 20, 22)', 'the screen stays dark on a light page')
    await shot('terminal-3')

    // The app's own message and the output that went with a typed one.
    const mark = '\n\n[Ghost Terminal · '
    const report = `Automatic message from Ghost Bot: Codex 4 finished this prompt, as the user sent it:\n> Kiểm tra lại phần export trên Safari\nCheck its result and tell me.${mark}Codex 4]\n--- Codex 4 ---\n\`\`\`\n› Kiểm tra lại phần export trên Safari\n\n• Đọc 3 file, chạy 6 bài kiểm tra\n  ✓ 6 passed\n\nExport chạy được trên Safari 17 và 18.\n\`\`\``
    await say([report, 'Codex 4 đã kiểm tra xong.', []], ['Sao trang không tự tải lại khi t sửa code?' + mark + 'Terminal 1]\n--- Terminal 1 ---\n```\n$ pnpm dev\n\n  VITE ready in 412 ms\n  Local: http://localhost:5173/\n  Error: EADDRINUSE, port 24678\n```\nThe terminal text above is only for reference.', 'Cổng 24678 đang bị một chương trình khác dùng.', []])
    const card = page.getByRole('region', { name: 'Result of Codex 4' })
    await card.getByText('Kiểm tra lại phần export trên Safari').waitFor()
    const [cardBox, columnBox] = [await card.boundingBox(), await page.locator('.gb-messages-inner').boundingBox()]
    assert.ok(cardBox!.width > columnBox!.width * 0.9, 'not a bubble on the right')
    await shot('terminal-4')
    await card.getByRole('button', { name: /Codex 4 finished/ }).click()
    await card.getByText('Export chạy được trên Safari 17 và 18.').waitFor()
    assert.equal(await card.getByRole('button', { name: 'Open terminal' }).count(), 0, 'that terminal is gone')
    assert.doesNotMatch(await page.locator('.gb-messages').innerText(), /Automatic message|only for reference/)
    await page.getByRole('button', { name: 'Sent with output of Terminal 1' }).click()
    await page.getByText('Last 5 lines, as the bot got them').waitFor()
    await shot('terminal-5')

    // Long: the end in the card, all of it in a tab beside the chat.
    turn = await say(['Build bản mới giúp mình', 'Bản build mới đã xong.', [['Bash', 'pnpm --filter desktop build --mode production --report --sourcemap', 0, 14.6, { output: '… (start left out)\n' + all.slice(-3900), more: { runId: 'run_1', seq: 9, lines: 214 } }]]])
    await turn.getByRole('button', { name: /^Worked for/ }).click()
    await turn.locator('.gb-tool-row summary').click()
    await turn.getByRole('button', { name: 'Open all 214 lines' }).waitFor()
    await shot('terminal-6')
    await turn.getByRole('button', { name: 'Open all 214 lines' }).click()
    const whole = page.locator('.gb-screen[data-whole]')
    await whole.waitFor()
    assert.equal(await whole.locator('span').count(), 214)
    assert.deepEqual(await app.evaluate(() => (globalThis as unknown as { asked: unknown }).asked), { runId: 'run_1', afterSeq: 8, limit: 1 })
    assert.ok(await box.isVisible())
    const long = turn.locator('.gb-command-card')
    assert.ok((await long.boundingBox())!.x + (await long.boundingBox())!.width <= (await whole.boundingBox())!.x, 'the card fits the narrow chat')
    await shot('terminal-7')
    await page.getByRole('button', { name: /^Close pnpm/ }).click()
    await whole.waitFor({ state: 'detached' })
  } catch (error) { await shot('terminal-failed'); throw error } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
})
