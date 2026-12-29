const PATH = String.raw`(?:"[\p{L}\p{N} _.:~\\/-]+"|[\p{L}\p{N}_.:~\\/-]+)`
const HARMLESS = [
  /^(?:dir|ls|pwd|cls|clear|whoami|hostname|ver|ipconfig|systeminfo|tasklist|get-childitem|get-location|get-date|get-process)$/i,
  new RegExp(String.raw`^(?:dir|ls|cd|tree|get-childitem|set-location)(?: +${PATH}){0,3}$`, 'iu'),
  /^git (?:status|branch|diff|log|log --oneline)$/i,
  /^(?:node|npm|pnpm|python|py|git|cargo|rustc|java|dotnet|code) (?:-v|--version)$/i,
]
/** A command that only shows something. A network path is never on the list. */
export function onlyShows(line: string): boolean {
  const command = line.trim()
  return !/\\\\|\/\//.test(command) && HARMLESS.some(known => known.test(command))
}

const EVERYDAY = new Set(['cd', 'dir', 'ls', 'tree', 'pwd', 'echo', 'type', 'cat', 'more', 'findstr', 'grep', 'where', 'mkdir', 'md', 'git', 'npm', 'pnpm', 'yarn', 'tsc', 'eslint'])
/** Work this file can judge by itself, so a model that marks every command as risky does not make it ask. Only for a line without doubt. */
export function isEveryday(line: string): boolean {
  return onlyShows(line) || line.split(/[|;&]+/).every(part => !part.trim() || EVERYDAY.has(part.trim().split(/\s+/)[0]!.toLowerCase()))
}

/** Loses files, changes the computer, reaches others or runs what nobody can see here, wherever in the line it stands. */
const LOUD = new Set(`rm del erase rd rmdir ri remove-item unlink shred clear-content set-content out-file format diskpart mkfs dd fdisk cipher clear-disk format-volume
  move mv mi move-item ren rename rename-item robocopy shutdown reboot restart-computer stop-computer logoff
  reg regedit regsvr32 rundll32 netsh bcdedit takeown icacls cacls attrib schtasks setx wmic msiexec set-executionpolicy set-itemproperty new-itemproperty remove-itemproperty
  new-service set-service stop-service taskkill kill pkill killall stop-process runas sudo su chmod chown
  iex invoke-expression invoke-command icm iwr irm invoke-webrequest invoke-restmethod curl wget bitsadmin start-bitstransfer certutil mshta wscript cscript
  ssh scp sftp ftp telnet nc ncat rsync eval forfiles xargs winget choco scoop apt apt-get dnf brew pip pip3 npx uvx pipx dlx
  install uninstall publish deploy push reset clean rebase restore config drop truncate delete destroy prune purge remove
  -enc -ec -encodedcommand -command -verb -exec -delete --eval --print --exec --force --hard --mirror --yolo /c /k
  gh aws az gcloud kubectl helm terraform`.split(/\s+/))
/** Only as the command itself; elsewhere they are ordinary words. */
const HEADS = new Set(['at', 'sc', 'net', 'net1', 'start', 'start-process', 'saps', 'call', 'for', 'foreach', 'while', 'if', 'function', 'ni', 'exec', 'source'])
/** Run the words after them as a program of its own. */
const SHELLS = new Set(['cmd', 'powershell', 'pwsh', 'bash', 'sh', 'zsh', 'wsl'])
const RUNNERS = new Set(['python', 'python3', 'py', 'node', 'deno', 'bun', 'ruby', 'perl', 'php'])
const PACKAGES = new Set(['npm', 'pnpm', 'yarn', 'bun'])
const ORDINARY = new Set(['run', 'test', 'start', 'build', 'dev', 'lint', 'list', 'ls', 'outdated', 'view', 'why', '-v', '--version', '-r'])
const SECRETS = /(?:^|[\\/"' ])(?:\.env|\.ssh|\.aws|id_rsa|id_ed25519|\.npmrc|\.netrc|credentials?|secrets?)\b/i
/** An agent or an installer in the terminal takes these as an answer to its question. */
const ANSWER = /^(?:|y|yes|n|no|a|always|allow|approve|accept|ok|continue|có|co|không|đồng ý|\d{1,2})$/i

/** Why Enter needs the person, or null for a command that does ordinary work. What cannot be read for sure asks. */
export function doubtOf(line: string): string | null {
  const command = line.trim()
  if (ANSWER.test(command)) return 'This answers a question in the terminal'
  if (SECRETS.test(command)) return 'This can show secrets'
  // Parts that stand for something else, a network place, and a file that is written over.
  const quiet = command.replace(/\d?>&\d|\d?> ?(?:nul|\$null|\/dev\/null)(?= |$)/gi, '')
  if (/[$`^%{}()<>@!\r\n]|\\\\/.test(quiet)) return 'Ghost Bot cannot tell what this command does'
  for (const part of quiet.split(/[|;&]+/).map(each => each.trim())) {
    if (!part) continue
    const words = part.toLowerCase().split(/[\s"',=]+/).filter(Boolean).map(word => word.replace(/\.(?:exe|cmd|bat|com)$/, ''))
    const [head = '', next = ''] = words
    // A program or a script by its path.
    if (!/^\p{L}[\p{L}\p{N}_-]*$/u.test(head) && !/^cd(?:\.\.|[\\/])/.test(head) || /\.(?:ps1|vbs|bat|cmd|exe|msi|sh)$/i.test(part.split(/\s/)[0]!)) return 'This runs a program Ghost Bot does not know'
    const loud = HEADS.has(head) ? head : words.find(word => LOUD.has(word) || /dangerously|bypass/.test(word))
    if (loud) return `This command has “${loud}”`
    if ((SHELLS.has(head) && next) || (RUNNERS.has(head) && words.some(word => ['-c', '-e', '-r', '-p', 'eval'].includes(word)))) return 'This runs code written in the command'
    if (PACKAGES.has(head) && !ORDINARY.has(next)) return 'This can install something'
    if (head === 'git' && words.includes('checkout') && words.some(word => word === '--' || word === '.' || word === '-f')) return 'This can throw changes away'
    if (head === 'git' && /(?:^| )(?:-d|--delete|-f)(?: |$)/.test(words.join(' '))) return 'This can throw work away'
  }
  return null
}
