/**
 * The page of the Auto / Skip permissions confirmation. Main shows it in its own window, so the chat page,
 * which displays untrusted model output, can never answer it. No script: the two links are the answer.
 */
export type CommandMode = 'auto' | 'full-access'

const WARNING = 'Commands run as you and are not limited to the project: the bot can change or delete any of your files, and this cannot be undone. Text it reads, including terminal output sent with your messages, can steer what it runs.'

const COPY = {
  auto: {
    title: 'Turn on Auto?', lead: 'This bot will run commands on its own.',
    detail: WARNING + ' The agent applies its own safety checks, which can miss things.',
    note: 'Ghost Bot remembers this and will not ask again. You can change it in Settings.', confirm: 'Turn on Auto',
  },
  'full-access': {
    title: 'Turn off permission checks?', lead: 'This bot will do anything without asking.',
    detail: WARNING + ' No check of any kind is applied.',
    note: 'Ghost Bot asks every time you turn this on.', confirm: 'Skip permissions',
  },
} as const

// The values of the matching --gb-* tokens in src/styles/tokens.css; this page cannot load that file.
const THEMES = {
  dark: { surface: '#232327', text: '#ececef', muted: '#a1a1aa', border: 'rgba(255,255,255,.09)', hover: 'rgba(255,255,255,.06)', accent: '#557d6c', danger: '#b84242', mark: '#d96b6b' },
  light: { surface: '#eef0f3', text: '#17181c', muted: '#555a64', border: 'rgba(17,24,39,.13)', hover: 'rgba(0,0,0,.05)', accent: '#13795b', danger: '#c2302e', mark: '#c2302e' },
} as const

// Never loaded: Main stops the navigation and reads which link it was. (A data: page cannot use "#" links.)
export const CONFIRM_URL = 'https://confirm.invalid/yes'
const CANCEL_URL = 'https://confirm.invalid/no'

export function modeConfirmHtml(mode: CommandMode, light: boolean) {
  const copy = COPY[mode]
  const theme = THEMES[light ? 'light' : 'dark']
  const danger = mode === 'full-access'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${copy.title}</title><style>
*{box-sizing:border-box;margin:0}
html,body{height:100%;background:${theme.surface};color:${theme.text};font:14px/1.5 system-ui,'Segoe UI',sans-serif;user-select:none;cursor:default}
main{display:flex;flex-direction:column;gap:12px;height:100%;padding:22px 24px 18px;border:1px solid ${danger ? theme.danger : theme.border};border-radius:8px;overflow:auto}
header{display:flex;align-items:center;gap:12px;-webkit-app-region:drag}
header i{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:10px;background:${danger ? theme.danger : theme.accent};color:#fff;font-style:normal;font-weight:700}
h1{font-size:16px}
.lead{font-weight:600}
.detail,.note{color:${theme.muted};font-size:13px}
nav{display:flex;justify-content:flex-end;gap:8px;margin-top:auto;padding-top:6px}
a{padding:8px 16px;border:1px solid ${theme.border};border-radius:8px;color:inherit;text-decoration:none;font-weight:600;cursor:pointer}
a:hover{background:${theme.hover}}
a.go{border-color:transparent;background:${danger ? theme.danger : theme.accent};color:#fff}
a.go:hover{filter:brightness(1.1)}
a:focus-visible{outline:2px solid ${danger ? theme.mark : theme.accent};outline-offset:2px}
</style></head><body><main role="alertdialog" aria-labelledby="title" aria-describedby="lead detail">
<header><i aria-hidden="true">!</i><h1 id="title">${copy.title}</h1></header>
<p class="lead" id="lead">${copy.lead}</p>
<p class="detail" id="detail">${copy.detail}</p>
<p class="note">${copy.note}</p>
<nav><a href="${CANCEL_URL}" draggable="false" autofocus>Cancel</a><a class="go" href="${CONFIRM_URL}" draggable="false">${copy.confirm}</a></nav>
</main></body></html>`
}
