import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

const targetId = 'search-fixture-old-target'
const targetText = 'Cách sửa lỗi đăng nhập lịch sử'
const query = 'sua loi dang nhap lich su'

async function seedArchive(root: string) {
  const db = await openGhostBotDatabase(root)
  try {
    seedInitialBotsIfNeeded(db)
    const sessions = new SessionRepository(db)
    const chat = sessions.createSession({ agentId: 'developer', title: 'Archived acceptance fixture' })
    const add = db.sqlite.prepare(`INSERT INTO messages (id,session_id,role,content_json,seq_order,status,created_at,updated_at)
      VALUES (?,?,?,?,?,'complete',?,?)`)
    const at = '2026-01-01T00:00:00.000Z'
    db.transaction(() => {
      for (let i = 1; i <= 550; i++) {
        const content = i === 260 ? targetText : i > 540 ? `Mục đăng nhập ${i}` : `Offline fixture row ${i}`
        add.run(i === 260 ? targetId : `search-fixture-${i}`,chat.id,'user',JSON.stringify({text:content}),i,at,at)
      }
    })
    sessions.archiveSession(chat.id)
    return chat.id
  } finally { db.close() }
}

test('A2 real app: local accent-insensitive search opens an old archived message and a group, keyboard and 4 handoff viewports', {timeout: 120_000}, async () => {
  const root = await mkdtemp(join(tmpdir(),'ghost-a2-acceptance-'))
  let app: Awaited<ReturnType<typeof launchWorkspaceElectron>> | undefined
  let archived: string | undefined
  try {
    archived = await seedArchive(root)
    app = await launchWorkspaceElectron(root,{chromiumSandbox:true})
    const page = await app.firstWindow()
    page.setDefaultTimeout(10_000)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(String(error)))
    await page.getByRole('textbox',{name:/^Message /}).waitFor()
    // Real daemon-side group discussion, via preload, against the isolated mock provider.
    // No IPC substitutions and no real accounts/model requests.
    const groupTurn = await page.evaluate(async () => {
      const bridge = window.ghostBot!, {bots} = await bridge.listBots()
      const team = await bridge.createTeam({name:'Search acceptance group',leadBotId:bots[0]!.id,memberBotIds:[bots[0]!.id],projectId:null})
      const turn = await bridge.sendTeamDiscussion({teamId:team.id,discussionId:crypto.randomUUID(),operationId:crypto.randomUUID(),text:'Cuộc họp đăng nhập nhóm duy nhất'})
      const second=await bridge.sendTeamDiscussion({teamId:team.id,discussionId:crypto.randomUUID(),operationId:crypto.randomUUID(),text:'Second discussion unique anchor'})
      return {first:turn.id,second:second.id}
    })
    await page.reload()
    const input = page.getByRole('textbox',{name:'Search bots, groups and projects',exact:true})
    const results = page.getByRole('region',{name:'Chat search results'})
    const hits = results.locator('[data-search-message-id]')
    const current = page.locator('[data-search-current="true"]')
    const highlight = async () => {
      await page.waitForFunction(() => {
        const css = CSS as typeof CSS & { highlights?: Map<string, {size:number}> }
        return (css.highlights?.get('ghost-search-words')?.size ?? 0)>0
      })
    }
    const focusSearch = async () => {
      await page.keyboard.press('Control+k')
      await input.waitFor()
      assert.equal(await input.evaluate(el => document.activeElement === el),true)
    }
    const clearSearch = async () => {
      await input.focus()
      await page.keyboard.press('Escape')
      assert.equal(await input.inputValue(),'')
      await current.waitFor({state:'detached'})
      await page.waitForFunction(() => {
        const css = CSS as typeof CSS & { highlights?: Map<string, {size:number}> }
        return !(css.highlights?.get('ghost-search-words')?.size)
      })
    }
    const openOld = async () => {
      await focusSearch()
      await input.fill(query)
      const hit = hits.filter({hasText:/sửa lỗi đăng nhập lịch sử/i})
      await hit.waitFor()
      assert.equal(await hit.getAttribute('data-search-message-id'),targetId)
      // User selects with keyboard; this must navigate through real daemon history, not a prepared DOM.
      await input.focus()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      const exact = current.and(page.locator(`[data-search-message-id="${targetId}"]`))
      await exact.waitFor()
      await highlight()
      assert.match(await exact.innerText(),/sửa lỗi đăng nhập lịch sử/)
      const bounds = await exact.evaluate(el => {
        const outer = el.closest('[role="log"]')
        if (!outer) return null
        const a = el.getBoundingClientRect(), b = outer.getBoundingClientRect()
        return { centered: Math.abs((a.top+a.bottom-b.top-b.bottom)/2) < Math.max(80,b.height*0.25), visible: a.top < b.bottom && a.bottom > b.top }
      })
      assert.ok(bounds?.visible && bounds.centered,JSON.stringify(bounds))
      assert.equal(await input.inputValue(),query)
      return exact
    }
    const viewports = [
      {width:1440,height:900,theme:'dark'},
      {width:960,height:640,theme:'dark'},
      {width:1440,height:900,theme:'light'},
      {width:960,height:640,theme:'light'},
    ] as const
    for (const view of viewports) {
      await app.evaluate(({BrowserWindow}) => {const w=BrowserWindow.getAllWindows()[0]!; w.unmaximize(); w.focus()})
      if (await page.evaluate(() => document.documentElement.dataset.theme) !== view.theme) {
        await page.keyboard.press('Control+,')
        const settings = page.getByRole('dialog',{name:'Settings',exact:true})
        await settings.waitFor()
        await settings.getByRole('navigation',{name:'Settings pages'}).getByRole('button',{name:'General',exact:true}).click()
        await settings.getByRole('group',{name:'Theme'}).getByRole('button',{name:view.theme==='dark'?'Dark':'Light'}).click()
        await page.waitForFunction(theme => document.documentElement.dataset.theme===theme,view.theme)
        await page.keyboard.press('Escape')
        await settings.waitFor({state:'detached'})
      }
      await app.evaluate(({BrowserWindow},size) => BrowserWindow.getAllWindows()[0]!.setContentSize(size.width,size.height),view)
      await page.waitForFunction(size=>innerWidth===size.width && innerHeight===size.height,view)
      await openOld()
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme),view.theme)
      if (process.env.GHOST_SHOTS) {
        await mkdir(process.env.GHOST_SHOTS,{recursive:true})
        await page.screenshot({path:join(process.env.GHOST_SHOTS,`A2-main-${view.width}x${view.height}-${view.theme}.png`)})
      }
      await clearSearch()
    }
    // Width/appearance, pagination display and actual up/down navigation on multiple stored results.
    await focusSearch()
    await input.fill('muc dang nhap')
    const more = results.getByRole('button',{name:'Show more'})
    await more.waitFor()
    assert.equal(await hits.count(),7)
    await more.click()
    await hits.nth(7).waitFor()
    await hits.first().click()
    await current.waitFor()
    const first = await current.getAttribute('data-search-message-id')
    const next = page.getByRole('button',{name:'Next search result'}), previous=page.getByRole('button',{name:'Previous search result'})
    await next.click()
    await page.waitForFunction(id=>{
      const selected=document.querySelector('[data-search-current="true"]')?.getAttribute('data-search-message-id')
      return selected != null && selected!==id
    },first)
    await previous.click()
    await current.and(page.locator(`[data-search-message-id="${first}"]`)).waitFor()
    await clearSearch()

    // Enter and Shift+Enter work in the transcript without re-focusing a header control.
    await focusSearch()
    await input.fill('muc dang nhap')
    await hits.first().click()
    await page.waitForFunction(()=>document.activeElement?.getAttribute('data-search-current')==='true')
    const keyboardFirst=await current.getAttribute('data-search-message-id')
    await page.keyboard.press('Enter')
    await page.waitForFunction(id=>document.activeElement?.getAttribute('data-search-current')==='true' &&
      document.activeElement.getAttribute('data-search-message-id')!==id,keyboardFirst)
    await page.keyboard.press('Shift+Enter')
    await current.and(page.locator(`[data-search-message-id="${keyboardFirst}"]`)).waitFor()
    await clearSearch()

    // Correct group turn, not a personal-message fallback.
    await focusSearch()
    await input.fill('cuoc hop dang nhap nhom duy nhat')
    const prompt = hits.and(page.locator(`[data-search-message-id="${groupTurn.first}"][data-search-reply-index=""]`))
    await prompt.waitFor()
    await prompt.click()
    await current.and(page.locator(`[data-search-message-id="${groupTurn.first}"]`)).waitFor()
    await highlight()
    // Search a different discussion without leaving the mounted group.
    await input.fill('Second discussion unique anchor')
    const second=hits.and(page.locator(`[data-search-message-id="${groupTurn.second}"][data-search-reply-index=""]`))
    await second.click()
    await current.and(page.locator(`[data-search-message-id="${groupTurn.second}"]`)).waitFor()
    await highlight()
    await clearSearch()
    await focusSearch()
    await input.fill('noSuchMessage-7c721209b')
    await results.getByText('No matching chats or messages.').waitFor()
    assert.equal(await hits.count(),0)
    assert.deepEqual(errors,[])
  } finally {
    await app?.close()
    try {
      if (archived) {
        const db=await openGhostBotDatabase(root)
        try { assert.ok(db.sqlite.prepare('SELECT archived_at FROM sessions WHERE id=?').get(archived)?.archived_at) }
        finally { db.close() }
      }
    } finally { await rm(root,{recursive:true,force:true}) }
  }
})
