// Speaks the helper's protocol without a screen. Each act is written to the file named first.
import { Buffer } from 'node:buffer'
import { appendFileSync } from 'node:fs'
import process from 'node:process'
import { createInterface } from 'node:readline'
const [log, mode] = process.argv.slice(2)
const say = value => process.stdout.write(JSON.stringify(value) + '\n')
const note = value => appendFileSync(log, JSON.stringify(value) + '\n')
if (mode === 'no-hooks') process.exit(3)
if (mode === 'unavailable') say({ event: 'unavailable' })
else say({ event: 'ready', version: 1 })
note({ start: process.argv.slice(4) })
const window = { hwnd: 7, pid: 70, exe: 'C:\\Apps\\Notes\\notes.exe', app: 'Notes', title: 'a.txt', elevated: false, own: false }
let epoch = 1
let shots = 0
createInterface({ input: process.stdin }).on('line', line => {
  const { id, op, ...body } = JSON.parse(line)
  const ok = result => say({ id, ok: true, result: result ?? null })
  if (op === 'foreground') ok(window)
  else if (op === 'windows') ok([window])
  else if (op === 'apps') ok([{ id: 'notes', name: 'Notes' }])
  else if (op === 'open') { note({ open: body, electron: process.env.ELECTRON_RUN_AS_NODE ?? null }); ok() }
  else if (op === 'capture') ok({ id: ++shots, hwnd: 7, width: 800, height: 600, screen: { x: 100, y: 50, width: 1600, height: 1200 }, png: Buffer.from('png' + shots).toString('base64') })
  else if (op === 'inspect') ok({ name: 'Save', role: 'button', password: false })
  else if (op === 'resume') ok({ epoch: ++epoch })
  else if (op === 'act') {
    note(body)
    if (mode === 'die') process.exit(9)
    if (mode === 'changed') say({ id, ok: false, error: 'changed' })
    else if (mode === 'strange') say({ id, ok: false, error: 'something new', message: 'Odd.' })
    else if (mode !== 'silent') ok()
  } else if (op === 'person') { say({ event: 'user_input', kind: 'press', own: false }); ok() }
  else if (op === 'esc') { say({ event: 'stopped' }); ok() }
  else ok()
}).on('close', () => { note({ left: true }); process.exit(0) })
