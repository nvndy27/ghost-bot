import { basename } from 'node:path'

/**
 * The page of a question Main must be sure a person answered: Auto, Skip permissions, removing a project or a
 * worktree. Main shows it in its own window, so the chat page, which displays untrusted model output, can never
 * answer it. No script: the two links are the answer.
 */
export type CommandMode = 'auto' | 'full-access'

const ICONS = {
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  shield: '<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6Z"/><path d="m9 12 2 2 4-4"/>',
} as const
const svg = (name: keyof typeof ICONS, size: number) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`

export interface Question {
  size: readonly [width: number, height: number]
  title: string; lead: string; points?: readonly (readonly [keyof typeof ICONS, string])[]; note: string; confirm: string
  mark?: 'bolt' | 'alert'; danger?: boolean
}

const WARNING = [
  ['folder', 'Commands run as you and are not limited to the project.'],
  ['trash', 'The bot can change or delete any of your files, and this cannot be undone.'],
  ['terminal', 'Text it reads, including terminal output sent with your messages, can steer what it runs.'],
] as const

export const MODE_QUESTIONS: Record<CommandMode, Question> = {
  auto: {
    size: [480, 392], mark: 'bolt', title: 'Turn on Auto?', lead: 'This bot will run commands on its own.',
    points: [...WARNING, ['shield', 'The agent applies its own safety checks, which can miss things.']],
    note: 'Ghost Bot remembers this and will not ask again. You can change it in Settings.', confirm: 'Turn on Auto',
  },
  'full-access': {
    size: [480, 392], mark: 'alert', danger: true, title: 'Turn off permission checks?', lead: 'This bot will do anything without asking.',
    points: [...WARNING, ['shield', 'No check of any kind is applied.']],
    note: 'Ghost Bot asks every time you turn this on.', confirm: 'Skip permissions',
  },
}

export const removeProjectQuestion = (path: string): Question => ({
  size: [420, 200], danger: true, title: `Remove ${basename(path)} from Ghost Bot?`,
  lead: 'Its terminals here will close and terminal trust will be removed.',
  note: 'Files, Git worktrees, chat history and external terminal windows are not deleted.', confirm: 'Remove project',
})

export const removeWorktreeQuestion = (path: string): Question => ({
  size: [420, 256], danger: true, title: `Delete the ${basename(path)} folder?`,
  lead: 'The folder is deleted, including ignored files such as .env and node_modules. Its terminals close.',
  note: `The branch and its commits are kept. Folder: ${path}`, confirm: 'Remove worktree',
})

// The values of the matching --gb-* tokens in src/styles/tokens.css; this page cannot load that file.
const THEMES = {
  dark: { canvas: '#0b0b0d', text: '#ececef', muted: '#a1a1aa', border: 'rgba(255,255,255,.09)', keep: 'rgba(255,255,255,.09)', accent: '#557d6c', focus: '#7aa694', warning: '#e5a93c', danger: '#b84242', mark: '#d96b6b' },
  light: { canvas: '#ffffff', text: '#17181c', muted: '#555a64', border: 'rgba(17,24,39,.13)', keep: 'rgba(0,0,0,.08)', accent: '#13795b', focus: '#13795b', warning: '#a85100', danger: '#c2302e', mark: '#c2302e' },
} as const
export const questionBackground = (light: boolean) => THEMES[light ? 'light' : 'dark'].canvas

// Never loaded: Main stops the navigation and reads which link it was. (A data: page cannot use "#" links.)
export const CONFIRM_URL = 'https://confirm.invalid/yes'
const CANCEL_URL = 'https://confirm.invalid/no'

// A folder can be called anything, also something that looks like a tag.
const safe = (text: string) => text.replace(/[&<>"']/g, letter => `&#${letter.charCodeAt(0)};`)

export function questionHtml(ask: Question, light: boolean) {
  const theme = THEMES[light ? 'light' : 'dark']
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${safe(ask.title)}</title><style>
*{box-sizing:border-box;margin:0}
html,body{height:100%;background:${theme.canvas};color:${theme.text};font:13px/1.5 system-ui,'Segoe UI',sans-serif;user-select:none;cursor:default}
main{display:flex;flex-direction:column;gap:${ask.points ? '16px' : '8px'};height:100%;padding:20px ${ask.points ? '24px' : '20px'} 16px;border:1px solid ${theme.border};overflow:auto}
header{display:flex;align-items:center;gap:12px;-webkit-app-region:drag}
header svg{color:${ask.danger ? theme.mark : theme.warning}}
svg{flex:none}
h1{font-size:16px;line-height:1.4;overflow-wrap:anywhere}
.lead{font-weight:${ask.points ? 600 : 400}}
ul{display:flex;flex-direction:column;gap:8px;padding:0;list-style:none}
li{display:flex;gap:12px}
li svg{margin-top:2px;color:${theme.muted}}
.note{color:${theme.muted};font-size:12px;overflow-wrap:anywhere}
nav{display:flex;justify-content:flex-end;gap:8px;margin-top:auto}
a{display:flex;align-items:center;height:32px;padding:0 16px;border-radius:8px;background:${theme.keep};color:inherit;text-decoration:none;font-weight:600;cursor:pointer}
a:hover{filter:brightness(1.15)}
a.go{background:${ask.danger ? theme.danger : theme.accent};color:#fff}
a:focus{outline:1.5px solid ${theme.focus}}
a.go:focus{outline-offset:2px}
</style></head><body><main role="alertdialog" aria-labelledby="title" aria-describedby="lead detail">
<header>${ask.mark ? svg(ask.mark, 24) : ''}<h1 id="title">${safe(ask.title)}</h1></header>
<p class="lead" id="lead">${safe(ask.lead)}</p>
${ask.points ? `<ul id="detail">${ask.points.map(([icon, text]) => `<li>${svg(icon, 16)}<span>${safe(text)}</span></li>`).join('')}</ul>` : ''}
<p class="note"${ask.points ? '' : ' id="detail"'}>${safe(ask.note)}</p>
<nav><a href="${CANCEL_URL}" draggable="false" autofocus>Cancel</a><a class="go" href="${CONFIRM_URL}" draggable="false">${safe(ask.confirm)}</a></nav>
</main></body></html>`
}
