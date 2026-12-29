/** One entry of the Start menu. `id` is what Windows opens it by; the model only ever sees and gives names. */
export interface InstalledApp { id: string; name: string }

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd').replaceAll('Đ', 'D').toLowerCase()
  .split(/[^\p{L}\p{N}+#]+/u).filter(Boolean).join(' ')

/** The same app under the names people and models use. */
const SAME = [
  ['terminal', 'windows terminal', 'console'], ['command prompt', 'cmd', 'dau nhac lenh'], ['windows powershell', 'powershell'],
  ['file explorer', 'explorer', 'windows explorer'], ['settings', 'windows settings', 'cai dat'], ['calculator', 'may tinh'],
  ['microsoft edge', 'edge'], ['google chrome', 'chrome'], ['visual studio code', 'vs code', 'vscode'],
  ['word', 'microsoft word'], ['excel', 'microsoft excel'], ['powerpoint', 'microsoft powerpoint'],
]

/** The app that is meant, or null when none or more than one could be: opening a wrong one is worse than asking again. */
export function findApp(name: string, apps: readonly InstalledApp[]): InstalledApp | null {
  const wanted = fold(name)
  if (!wanted) return null
  const names = SAME.find(group => group.includes(wanted)) ?? [wanted]
  for (const each of [wanted, ...names]) {
    const found = apps.find(app => fold(app.name) === each)
    if (found) return found
  }
  const words = wanted.split(' ')
  const close = apps.filter(app => { const has = fold(app.name).split(' '); return words.every(word => has.includes(word)) })
  return close.length === 1 ? close[0]! : null
}

/** The program's own name: "c:\\apps\\code.exe" to "code". */
export const programOf = (exe: string): string => exe.slice(Math.max(exe.lastIndexOf('\\'), exe.lastIndexOf('/')) + 1).toLowerCase().replace(/\.exe$/, '')

const TERMINALS = new Set(['windowsterminal', 'windowsterminalpreview', 'cmd', 'powershell', 'pwsh', 'conhost', 'openconsole', 'wsl', 'ubuntu', 'debian',
  'bash', 'mintty', 'git-bash', 'alacritty', 'wezterm-gui', 'tabby', 'hyper', 'putty', 'warp', 'kitty'])
const BROWSERS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc'])
/** Enter makes a new line here and sends nothing. */
const EDITORS = new Set(['notepad', 'notepad++', 'wordpad', 'write', 'winword'])
/** Keeps secrets, or guards the computer. "All apps" does not include these, and every step in them asks. */
const GUARDED = new Set(['1password', 'bitwarden', 'keepass', 'keepassxc', 'lastpass', 'dashlane', 'nordpass', 'protonpass', 'proton pass', 'enpass', 'roboform',
  'authy desktop', 'ledger live', 'exodus', 'electrum', 'sechealthui', 'regedit', 'mmc', 'certmgr', 'credwiz'])
/** Its switches have harmless names and big effects, so each step asks. */
const SYSTEM = new Set(['systemsettings', 'control', 'taskmgr', 'msconfig'])

export const isTerminal = (exe: string) => TERMINALS.has(programOf(exe))
export const isBrowser = (exe: string) => BROWSERS.has(programOf(exe))
export const isEditor = (exe: string) => EDITORS.has(programOf(exe))
export const isGuarded = (exe: string) => GUARDED.has(programOf(exe))
export const asksEveryStep = (exe: string) => isGuarded(exe) || SYSTEM.has(programOf(exe))
export const isFiles = (exe: string) => programOf(exe) === 'explorer'

const PATH = String.raw`(?:"[\p{L}\p{N} _.:~\\/-]+"|[\p{L}\p{N}_.:~\\/-]+)`
const HARMLESS = [
  /^(?:dir|ls|pwd|cls|clear|whoami|hostname|ver|ipconfig|systeminfo|tasklist|get-childitem|get-location|get-date|get-process)$/i,
  new RegExp(String.raw`^(?:dir|ls|cd|tree|get-childitem|set-location)(?: +${PATH}){0,3}$`, 'iu'),
  /^git (?:status|branch|diff|log|log --oneline)$/i,
  /^(?:node|npm|pnpm|python|py|git|cargo|rustc|java|dotnet|code) (?:-v|--version)$/i,
]
/** A command that only shows something. A short list on purpose: what is not on it asks. A network path is never on it. */
export function onlyShows(line: string): boolean {
  const command = line.trim()
  return !/\\\\|\/\//.test(command) && HARMLESS.some(known => known.test(command))
}
