// One test window per process. Roles: target (the app the bot uses), cover (another app on top), own (stands for Ghost Bot).
const { app, BrowserWindow, Menu, ipcMain } = require('electron')
const [role, x, y, width, height, port] = process.argv.slice(-6)
app.setPath('userData', require('node:path').join(require('node:os').tmpdir(), `ghost-helper-e2e-${role}-${process.pid}`))
// A window program on Windows cannot read its standard input.
const line = require('node:net').connect(Number(port), '127.0.0.1')
line.on('error', () => app.exit(0)).on('close', () => app.exit(0))
const say = value => line.write(JSON.stringify(value) + '\n')

const COLORS = ['#ff8000', '#0080ff', '#80ff00', '#ff0080', '#8000ff', '#00ff80', '#804000', '#008080', '#808000']
const target = `<body style="margin:0;background:#fff;font:16px sans-serif">
<div style="display:grid;grid-template-columns:repeat(3,120px);gap:30px;padding:30px">${COLORS.map((c, i) =>
  `<button aria-label="Button ${i + 1}" data-i="${i}" style="height:44px;border:0;outline:0;background:${c}"></button>`).join('')}</div>
<input id="text" aria-label="Note" style="margin-left:30px;width:400px;border:0;outline:0;height:30px;background:#e0e0e0"><br>
<input id="secret" type="password" aria-label="Field" style="margin:20px 30px;width:200px;height:24px">
<script>
const { ipcRenderer } = require('electron')
const say = value => ipcRenderer.send('say', value)
for (const b of document.querySelectorAll('button')) b.addEventListener('click', e => {
  const r = b.getBoundingClientRect()
  say({ clicked: Number(b.dataset.i), dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2), detail: e.detail })
})
addEventListener('keyup', e => say({ keyup: e.key, shift: e.shiftKey, ctrl: e.ctrlKey }))
ipcRenderer.on('do', (_e, op) => {
  const text = document.querySelector('#text')
  if (op === 'focus') { text.value = ''; text.focus(); say({ focused: true }) }
  if (op === 'secret') { document.querySelector('#secret').focus(); say({ focused: true }) }
  if (op === 'value') say({ value: text.value })
  if (op === 'recolor') { document.querySelector('[data-i="0"]').style.background = '#000'; requestAnimationFrame(() => requestAnimationFrame(() => say({ recolored: true }))) }
})
</script>`
const plain = color => `<body style="margin:0;background:${color}">`

ipcMain.on('say', (_e, value) => say(value))
app.whenReady().then(async () => {
  const window = new BrowserWindow({ x: Number(x), y: Number(y), width: Number(width), height: Number(height), title: `Ghost ${role}`, show: false,
    alwaysOnTop: role !== 'target', frame: role === 'target', webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } })
  window.setMenu(null)
  window.on('page-title-updated', e => e.preventDefault())
  await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(role === 'target' ? target : plain(role === 'own' ? '#00ff00' : '#ff0000')))
  if (role === 'target') window.show(); else window.showInactive()
  say({ ready: true, pid: process.pid, hwnd: process.platform === 'win32' ? Number(window.getNativeWindowHandle().readBigUInt64LE()) : 0 })
  require('node:readline').createInterface({ input: line }).on('line', op => {
    if (op === 'menu') Menu.buildFromTemplate([{ label: 'Paste special' }, { label: 'Delete row' }]).popup({ window, x: 60, y: 200 })
    else if (op === 'hide') { window.hide(); say({ hidden: true }) }
    else if (op === 'show') { window.showInactive(); window.moveTop(); say({ shown: true }) }
    else if (op === 'minimize') { window.minimize(); say({ minimized: true }) }
    else window.webContents.send('do', op)
  })
})
