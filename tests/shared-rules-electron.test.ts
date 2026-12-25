import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {launchWorkspaceElectron} from './helpers/workspace-electron.ts'
test('A5 real window: preview both files and explicitly write one safe change without touching the pointer',{timeout:120000},async()=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-rule-e2e-'))
  const project=join(root,'Dự án A5')
  await mkdir(project)
  const original='\uFEFF# Human rules\r\n',pointer='Read AGENTS.md.\n'
  const agents=join(project,'AGENTS.md'),claude=join(project,'CLAUDE.md')
  await writeFile(agents,original);await writeFile(claude,pointer)
  let app:Awaited<ReturnType<typeof launchWorkspaceElectron>>|undefined
  try{
    app=await launchWorkspaceElectron(join(root,'data'),{chromiumSandbox:true})
    const page=await app.firstWindow();page.setDefaultTimeout(10000)
    await page.getByRole('textbox',{name:/^Message /}).waitFor()
    // Stub native dialog choices only. The signed IPC, daemon and file paths are real.
    await app.evaluate(({dialog},folder)=>{
      dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})
      dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
    },project)
    await page.evaluate(()=>window.ghostBot!.addProject())
    await page.keyboard.press('Control+,')
    const settings=page.getByRole('dialog',{name:'Settings',exact:true})
    await settings.getByRole('button',{name:'Shared rules',exact:true}).click()
    const editor=settings.getByRole('textbox',{name:'Project rules'})
    const preview=settings.getByRole('button',{name:'Preview diff'})
    const write=settings.getByRole('button',{name:'Write',exact:true})
    await editor.fill('Viết thử')
    await preview.click();await settings.getByRole('tab',{name:'AGENTS.md'}).waitFor()
    await settings.getByRole('tabpanel').getByText(/Viết thử/).waitFor()
    assert.equal(await readFile(agents,'utf8'),original)
    await settings.getByRole('tab',{name:'CLAUDE.md'}).click()
    await settings.getByText('Already matches.').waitFor()
    await write.click();await settings.getByText('Rules saved.').waitFor()
    assert.equal(await readFile(claude,'utf8'),pointer)
    const after=await readFile(agents,'utf8');assert.ok(after.includes('Viết thử\r\n'));assert.ok(after.startsWith(original))
    await editor.fill('Second');await preview.click();await write.waitFor()
    await writeFile(claude,'Independent external rules')
    await write.click();await settings.getByText(/changed on disk/i).waitFor()
    assert.equal(await readFile(agents,'utf8'),after)
    await settings.getByText(/Safe multi-file replacement/).waitFor()
    assert.equal(await write.isDisabled(),true)
  } finally {await app?.close();await rm(root,{recursive:true,force:true})}
})
