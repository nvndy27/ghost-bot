import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

// What a reply gives back is shown in the chat and opens beside it: docs/DESIGN_SYSTEM.md, Bot chat.
test('files, pictures, links, tables and code of a reply are cards, and Open shows the file beside the chat', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-results-')))
  const project = join(root, 'shop')
  await mkdir(join(project, 'reports'), { recursive: true }); await mkdir(join(project, 'src')); await mkdir(join(root, 'data'), { mode: 0o700 })
  await writeFile(join(project, 'reports', 'thang-11.md'), '# Báo cáo doanh thu tháng 11\n\nDoanh thu đạt **48,2 triệu**, tăng 12% so với tháng 10.\n\n## Theo sản phẩm\n\n| Sản phẩm | Đơn | Doanh thu |\n|---|---:|---:|\n| Áo khoác | 86 | 14,1 tr |\n| Giày chạy | 52 | 12,6 tr |\n\n## Việc nên làm tiếp\n\n- Nhập thêm áo khoác trước ngày 15.\n')
  await writeFile(join(project, 'reports', 'tong-hop.csv'), 'Sản phẩm,Đơn,Doanh thu\nÁo khoác,86,"14,1 tr"\nGiày chạy,52,"12,6 tr"\nBalo,61,"9,8 tr"\nMũ,97,"6,2 tr"\nTất,140,"5,5 tr"\n')
  await writeFile(join(project, 'reports', 'hop-dong.pdf'), Buffer.alloc(1_258_291))
  await writeFile(join(project, 'reports', 'ghi-chu.txt'), 'Gọi lại khách A\nGửi báo giá\n')
  await writeFile(join(project, 'src', 'export.ts'), 'export const a = 1\n')
  const app = await launchWorkspaceElectron(join(root, 'data'))
  const page = await app.firstWindow()
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }
  try {
    page.setDefaultTimeout(10_000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    // A picture drawn here, so the test needs no file of its own.
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 800
      const draw = canvas.getContext('2d')!
      draw.fillStyle = 'white'; draw.fillRect(0, 0, 1280, 800); draw.fillStyle = 'seagreen'; draw.fillRect(80, 600, 600, 90)
      draw.fillStyle = 'gainsboro'; for (const y of [120, 240, 360]) draw.fillRect(80, y, 600, 80)
      return canvas.toDataURL('image/png').split(',')[1]!
    })
    await writeFile(join(project, 'reports', 'trang-moi.png'), Buffer.from(png, 'base64'))
    // The offline provider's reply is replaced by the one a test asks for.
    await app.evaluate(({ BrowserWindow, dialog, ipcMain, shell }, folder) => {
      shell.openPath = async path => { (globalThis as unknown as { opened: string }).opened = path; return '' }
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      BrowserWindow.getAllWindows()[0]!.setSize(1500, 940)
      // The saved conversation is replaced by the replies this test is about.
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => Promise<Record<string, unknown>>> })._invokeHandlers
      const real = handlers.get('ghost:messages:list')!
      const state = globalThis as unknown as { said: unknown[] }
      state.said = []
      ipcMain.removeHandler('ghost:messages:list')
      ipcMain.handle('ghost:messages:list', async (...args) => ({ ...await real(...args), messages: state.said }))
    }, project)
    await page.evaluate(async folder => {
      const bridge = window.ghostBot!
      const projectId = (await bridge.addProject())!.projectId
      const seed = (await bridge.listBots()).bots[0]!
      await bridge.setActiveBot((await bridge.createBot({ name: 'Dev', description: '', instructions: '', avatar: seed.avatar, runtimeId: 'mock-offline', modelId: seed.modelId,
        effort: 'medium', workspacePath: folder, projectId, permission: 'ask-approval' })).id)
    }, project)
    const box = page.getByRole('textbox', { name: /^Message Dev/ })
    const said: Record<string, unknown>[] = []
    const say = async (ask: string, text: string, steps: [string, string, object?][] = []) => {
      const at = new Date(Date.UTC(2026, 11, 29, 3, said.length)).toISOString(), end = new Date(Date.UTC(2026, 11, 29, 3, said.length, 38)).toISOString()
      const row = (role: string, text: string, meta = {}) => ({ id: `m${said.length}`, sessionId: 's', role, text, status: 'complete', seqOrder: said.length, createdAt: at, updatedAt: at, meta })
      said.push(row('user', ask))
      said.push(row('assistant', text, { endedAt: end, tools: steps.map(([label, detail, more], index) => ({ id: `t${index}`, label, detail, ...more, status: 'done', at: 0, startedAt: at, endedAt: end })) }))
      await app.evaluate((_electron, said) => { (globalThis as unknown as { said: unknown }).said = said }, said)
      await page.reload()
      await box.waitFor()
      const turn = page.locator('.gb-assistant-turn').nth(said.length / 2 - 1)
      await turn.locator('.gb-message-actions').waitFor()
      return turn
    }

    let turn = await say('Viết báo cáo tháng 11', 'Xong rồi. Doanh thu tháng 11 là **48,2 triệu**.\n\n[Báo cáo](reports/thang-11.md)\n\nTrang mới đang chạy ở http://localhost:5173/checkout trên máy này.', [['Read', 'reports/tong-hop.csv']])
    const card = turn.locator('.gb-file-card')
    await card.getByText('Markdown, ').waitFor()
    assert.equal(await card.locator('.gb-paper b').first().textContent(), 'Báo cáo doanh thu tháng 11', 'the page is the file itself')
    assert.equal(await turn.locator('.gb-link-card strong').textContent(), 'localhost:5173')
    assert.equal(await turn.locator('.gb-assistant-author .gb-step-line').count(), 1, 'the face stands on the line of the steps')
    await shot('results-1')

    turn = await say('Gom hồ sơ', 'Hồ sơ có năm file:\n\n- [tổng hợp](reports/tong-hop.csv)\n- [hợp đồng](reports/hop-dong.pdf)\n- [trang mới](reports/trang-moi.png)\n- [ghi chú](reports/ghi-chu.txt)\n- [cũ](reports/cu.csv)')
    assert.equal(await turn.locator('.gb-shelf-page').count(), 3)
    await turn.getByText('1.2 MB').waitFor()
    await turn.getByText('Moved or deleted').waitFor()
    assert.equal(await turn.locator('.gb-md-list').count(), 0, 'the list is not said twice')
    await turn.locator('.gb-paper img').waitFor()
    await shot('results-2')
    await turn.getByRole('button', { name: 'Open hop-dong.pdf in its default app' }).click()
    for (let tries = 0; await app.evaluate(() => (globalThis as unknown as { opened?: string }).opened) !== join(project, 'reports', 'hop-dong.pdf'); tries += 1) { assert.ok(tries < 40, 'the PDF goes to its app'); await page.waitForTimeout(100) }

    turn = await say('Chụp trang mới', 'Trang đã gọn hơn.\n\n![trang](reports/trang-moi.png)\n\n| Sản phẩm | Đơn | Doanh thu |\n|---|---:|---:|\n| Áo khoác | 86 | 14,1 tr |\n| Tất | 140 | 5,5 tr |\n\n- [Chính sách chặn cửa sổ](https://webkit.org/blog)\n- [Window.open](https://developer.mozilla.org/docs)')
    await turn.locator('.gb-media img').waitFor()
    assert.equal(await turn.locator('.gb-media img').evaluate(async img => { await (img as HTMLImageElement).decode(); return (img as HTMLImageElement).naturalWidth }), 1280)
    assert.equal(await turn.locator('.gb-result-row').count(), 2)
    await app.evaluate(({ session }, path) => { session.defaultSession.once('will-download', (_event, item) => item.setSavePath(path)) }, join(root, 'table.csv'))
    await turn.getByRole('button', { name: 'Save CSV' }).click()
    for (let tries = 0; !await readFile(join(root, 'table.csv')).catch(() => null); tries += 1) { assert.ok(tries < 40, 'the table is saved'); await page.waitForTimeout(100) }
    assert.match(await readFile(join(root, 'table.csv'), 'utf8'), /Áo khoác,86,"14,1 tr"\r\n/)
    await shot('results-3')

    turn = await say('Sửa Export', 'Đã sửa.\n\n```ts\nconst file = new Blob([csv])\n```\n\n```bash\npnpm test export\n```', [['fileChange', '', { edits: [
      { path: join(project, 'src', 'export.ts'), added: 12, removed: 3 }, { path: join(project, 'src', 'download.ts'), added: 24, removed: 0 }, { path: join(project, 'src', 'old.ts'), added: 0, removed: 8, deleted: true }] }]])
    await turn.getByText('3 files changed').waitFor()
    await turn.getByRole('img', { name: '12 lines added, 3 removed' }).waitFor()
    assert.ok(await turn.getByRole('button', { name: /^old\.ts/ }).isDisabled(), 'a deleted file cannot be opened')
    assert.equal(await turn.getByRole('button', { name: 'Copy' }).count(), 3, 'one for each block, one for the reply')
    await shot('results-4')

    turn = await say('Xuất hợp đồng', 'Đây là hợp đồng.\n\n[Hợp đồng](reports/hop-dong.pdf)')
    await turn.getByRole('button', { name: 'Open in default app' }).waitFor()
    await shot('results-7')

    // Open: the file as it is meant to be seen, with the chat still there.
    await page.getByRole('button', { name: 'Open thang-11.md' }).click()
    const view = page.getByRole('region', { name: 'Preview of thang-11.md' })
    await view.getByRole('heading', { name: 'Báo cáo doanh thu tháng 11' }).waitFor()
    assert.ok(await box.isVisible())
    await shot('results-5')
    await page.getByRole('button', { name: 'Source', exact: true }).click()
    await page.getByRole('textbox', { name: 'File contents' }).waitFor()
    await page.getByRole('button', { name: 'Open trang-moi.png' }).last().click()
    await page.getByRole('region', { name: 'Preview of trang-moi.png' }).locator('img').waitFor()
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await shot('results-6')
  } catch (error) { await shot('results-failed'); throw error } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
})
