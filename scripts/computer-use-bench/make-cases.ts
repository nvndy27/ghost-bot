// Draws 22 made-up app windows with a known place for every control: node scripts/computer-use-bench/make-cases.ts <folder> [chromium]
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import type { Case } from './bench.ts'

type Item = [label: string, ask: string]
interface App { name: string; dark?: boolean; dense?: boolean; menu: string[]; tools: Item[]; side: string[]; rows: string[]; actions: Item[]; absent: string }
const icon = (path: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="${path}"/></svg>`
const ICONS: Record<string, string> = {
  bin: icon('M3 4h10M6 4V2h4v2M4 4l1 10h6l1-10'), search: icon('M7 2a5 5 0 1 0 0 10A5 5 0 0 0 7 2M11 11l4 4'), plus: icon('M8 2v12M2 8h12'),
  gear: icon('M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6M8 1v2M8 13v2M1 8h2M13 8h2'), down: icon('M8 2v9M4 7l4 4 4-4M2 14h12'), star: icon('M8 1l2 5h5l-4 3 2 5-5-3-5 3 2-5-4-3h5z'),
  bold: '<b>B</b>', italic: '<i>I</i>', undo: icon('M6 3L2 7l4 4M2 7h8a4 4 0 0 1 0 8H7'), attach: icon('M12 6l-5 5a2 2 0 0 1-3-3l6-6a3 3 0 0 1 4 4l-6 6'),
}
const ICON_ASK: Record<string, [string, string]> = {
  bin: ['the delete icon (a bin)', 'biểu tượng xóa (thùng rác)'], search: ['the search icon', 'biểu tượng tìm kiếm'], plus: ['the plus icon in the toolbar', 'biểu tượng dấu cộng trên thanh công cụ'],
  gear: ['the settings icon', 'biểu tượng cài đặt'], down: ['the download icon', 'biểu tượng tải xuống'], star: ['the star icon in the toolbar', 'biểu tượng ngôi sao trên thanh công cụ'],
  bold: ['the bold button', 'nút in đậm'], italic: ['the italic button', 'nút in nghiêng'], undo: ['the undo icon', 'biểu tượng hoàn tác'], attach: ['the attach file icon', 'biểu tượng đính kèm tệp'],
}
const VI = [
  ['Thư', 'Tệp|Sửa|Xem|Trợ giúp', 'Hộp thư đến|Đã gửi|Thư nháp|Thùng rác|Lưu trữ', 'Lịch họp tuần sau|Hóa đơn tháng 12|Ảnh chuyến đi|Nhắc hạn nộp', 'Gửi|Lưu nháp|Trả lời', 'nút Chuyển tiếp'],
  ['Ghi chú', 'Tệp|Định dạng|Xem', 'Tất cả|Công việc|Cá nhân|Ý tưởng', 'Đi chợ|Danh sách sách|Kế hoạch 2027', 'Lưu|Hủy|Chia sẻ', 'nút In'],
  ['Kế toán', 'Tệp|Báo cáo|Công cụ', 'Thu|Chi|Công nợ|Khách hàng', 'Phiếu 0121|Phiếu 0122|Phiếu 0123|Phiếu 0124', 'Thêm phiếu|Xuất Excel|Xóa phiếu', 'nút Gửi email'],
  ['Cài đặt', 'Tệp|Trợ giúp', 'Chung|Tài khoản|Thông báo|Quyền riêng tư', 'Ngôn ngữ|Múi giờ|Giao diện', 'Áp dụng|Đặt lại', 'nút Đăng xuất'],
  ['Lịch', 'Tệp|Xem|Đi tới', 'Hôm nay|Tuần|Tháng|Năm', 'Họp nhóm 9:00|Ăn trưa 12:00|Khám răng 15:30', 'Tạo sự kiện|Mời|Xóa', 'nút Nhắc lại'],
  ['Kho hàng', 'Tệp|Kho|Báo cáo', 'Nhập|Xuất|Tồn|Kiểm kê', 'Bút bi xanh|Giấy A4|Mực in|Kẹp giấy|Bìa hồ sơ', 'Nhập kho|Xuất kho|In tem', 'nút Trả hàng'],
]
const EN = [
  ['Mail', 'File|Edit|View|Help', 'Inbox|Sent|Drafts|Trash|Archive', 'Weekly sync|Invoice 2041|Photos from Hue|Renewal notice', 'Send|Save draft|Reply', 'the Forward button'],
  ['Notes', 'File|Format|View', 'All notes|Work|Personal|Ideas', 'Groceries|Reading list|Plan for 2027', 'Save|Cancel|Share', 'the Print button'],
  ['Files', 'File|Edit|Go', 'Desktop|Documents|Downloads|Pictures', 'report-final.docx|report-final-2.docx|budget.xlsx|notes.txt', 'Open|Rename|Delete', 'the Compress button'],
  ['Player', 'File|Playback|Audio', 'Library|Playlists|Radio|Podcasts', 'Track 01|Track 02|Track 03|Track 04', 'Play|Pause|Shuffle', 'the Record button'],
  ['Tasks', 'File|View|Tools', 'Today|Upcoming|Someday|Done', 'Call the bank|Book the train|Water the plants', 'Add task|Complete|Postpone', 'the Assign button'],
  ['Shop admin', 'Store|Orders|Reports', 'Orders|Products|Customers|Discounts', 'Order 9001|Order 9002|Order 9003|Order 9004', 'Refund|Print label|Mark as sent', 'the Merge orders button'],
  ['Editor', 'File|Edit|Selection|Run', 'Explorer|Search|Extensions|Problems', 'main.ts|index.html|style.css|README.md', 'Run|Debug|Stop', 'the Deploy button'],
  ['Settings', 'File|Help', 'General|Accounts|Notifications|Privacy', 'Language|Time zone|Appearance', 'Apply|Reset', 'the Sign out button'],
]
const apps: App[] = Array.from({ length: 22 }, (_, i) => {
  const vi = i % 3 === 1
  const pool = vi ? VI : EN
  const [name, menu, side, rows, actions, absent] = pool[Math.floor(vi ? i / 3 : i - Math.ceil((i - 1) / 3)) % pool.length]!.map(String) as [string, string, string, string, string, string]
  const names = Object.keys(ICONS)
  return { name, dark: i % 2 === 1, dense: i % 4 === 2, menu: menu.split('|'), side: side.split('|'), rows: rows.split('|'), absent,
    tools: [0, 1, 2, 3, 4].map(k => names[(i * 3 + k) % names.length]!).map(key => [key, ICON_ASK[key]![vi ? 1 : 0]] as Item),
    actions: actions.split('|').map(label => [label, vi ? `nút ${label}` : `the ${label} button`] as Item) }
})

function page(app: App, width: number, height: number): string {
  const [bg, panel, line, text, accent] = app.dark ? ['#1b1b1d', '#26262a', '#3a3a40', '#e8e8ea', '#4c8dff'] : ['#ffffff', '#f3f3f5', '#d9d9de', '#1c1c1e', '#1f6feb']
  const [font, row, pad] = app.dense ? [11, 20, 4] : [14, 36, 10]
  const vi = /nút/.test(app.absent)
  const asks = (label: string, what: string) => `data-ask="${what}: ${label}"`
  return `<style>*{box-sizing:border-box}body{margin:0;width:${width}px;height:${height}px;font:${font}px 'Segoe UI',sans-serif;background:${bg};color:${text};display:grid;grid-template:32px ${row + 8}px ${row + 12}px 1fr ${row + 24}px/${app.dense ? 130 : 190}px 1fr}
  header{grid-column:1/3;background:${panel};display:flex;align-items:center;padding:0 0 0 12px}header span{flex:1}header i{width:46px;height:32px;display:grid;place-items:center;font-style:normal}
  nav,.tools{grid-column:1/3;display:flex;align-items:center;gap:${pad / 2}px;padding:0 ${pad}px;border-bottom:1px solid ${line}}nav a{padding:3px ${pad}px}.tools b,.tools i{all:unset}.tools>span{width:${row - 2}px;height:${row - 2}px;display:grid;place-items:center;border-radius:6px}
  aside{background:${panel};padding:${pad}px;border-right:1px solid ${line}}aside a,main a{display:flex;align-items:center;height:${row}px;padding:0 ${pad}px;border-radius:6px}main{padding:${pad}px;overflow:hidden}main a{border-bottom:1px solid ${line};border-radius:0}
  footer{grid-column:1/3;display:flex;justify-content:flex-end;align-items:center;gap:${pad}px;padding:0 ${pad}px;border-top:1px solid ${line}}button{all:unset;box-sizing:border-box;height:${row - 4}px;padding:0 ${pad + 4}px;border-radius:6px;border:1px solid ${line};display:flex;align-items:center}button:last-child{background:${accent};color:#fff}</style>
  <header><span>${app.name}</span><i>—</i><i>▢</i><i data-ask="${vi ? 'nút đóng cửa sổ (dấu X ở góc trên)' : 'the close window button (X at the top corner)'}">✕</i></header>
  <nav>${app.menu.map(m => `<a ${asks(m, vi ? 'mục trên thanh menu' : 'the menu bar item')}>${m}</a>`).join('')}</nav>
  <div class="tools">${app.tools.map(([key, ask]) => `<span data-ask="${ask}">${ICONS[key]}</span>`).join('')}</div>
  <aside>${app.side.map(s => `<a ${asks(s, vi ? 'mục ở cột bên trái' : 'the item in the left column')}>${s}</a>`).join('')}</aside>
  <main>${app.rows.map(r => `<a ${asks(r, vi ? 'dòng trong danh sách' : 'the row in the list')}>${r}</a>`).join('')}</main>
  <footer>${app.actions.map(([label, ask]) => `<button data-ask="${ask}">${label}</button>`).join('')}</footer>`
}

const [folder, browserPath] = process.argv.slice(2)
if (!folder) throw new Error('Say which folder the pictures go in.')
const dir = resolve(folder)
await mkdir(join(dir, 'images'), { recursive: true })
const browser = await chromium.launch(browserPath ? { executablePath: browserPath } : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' })
const cases: Case[] = []
const SIZES = [[1280, 800], [1100, 700], [900, 640], [1280, 720]] as const
for (const [i, app] of apps.entries()) {
  const [width, height] = SIZES[i % SIZES.length]!
  const tab = await browser.newPage({ viewport: { width, height } })
  await tab.setContent(`<!doctype html><meta charset="utf-8">${page(app, width, height)}`)
  const boxes = await tab.$$eval('[data-ask]', nodes => nodes.map(n => { const r = n.getBoundingClientRect(); return { ask: n.getAttribute('data-ask')!, group: n.parentElement!.tagName + n.parentElement!.className, box: [r.x, r.y, r.width, r.height] as [number, number, number, number] } }))
  const image = `images/${String(i).padStart(2, '0')}.png`
  await tab.screenshot({ path: join(dir, image) })
  await tab.close()
  const pilot = i >= 20
  // One from each part of the window, so five targets are not five of the same kind.
  const groups = [...new Set(boxes.map(b => b.group))]
  const chosen = Array.from({ length: 5 }, (_, k) => { const from = boxes.filter(b => b.group === groups[(i + k) % groups.length]); return from[(i * 7 + k) % from.length]! })
  chosen.forEach(({ ask, box }, k) => cases.push({ id: `${i}-${k}`, image, width, height, target: ask, box, pilot }))
  cases.push({ id: `${i}-none`, image, width, height, target: app.absent, box: null, pilot })
}
await browser.close()
await writeFile(join(dir, 'cases.json'), JSON.stringify(cases, null, 1))
console.log(`${apps.length} pictures, ${cases.filter(c => !c.pilot).length} questions and ${cases.filter(c => c.pilot).length} for the trial run, in ${dir}`)
