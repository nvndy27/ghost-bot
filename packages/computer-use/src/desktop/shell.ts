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
  return !/\\\\|\/\/|(?:^|\s)(?:env|variable|function|cert|hk\w+):/i.test(command) && HARMLESS.some(known => known.test(command))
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
  -enc -ec -encodedcommand -command -verb -exec -delete --eval --print --exec --force --hard --mirror --yolo /c /k /y
  systemreset slmgr bcdboot fsutil sdelete flushall flushdb flush release vercel -force
  gh aws az gcloud kubectl helm terraform`.split(/\s+/))
/** Only as the command itself; elsewhere they are ordinary words. `copy` is not here: it asks by itself before it writes over a file, unless told `/y`. */
const HEADS = new Set(['cp', 'cpi', 'tee', 'ac', 'clc', 'rni', 'spps', 'env', 'printenv', 'cmdkey', 'at', 'sc', 'net', 'net1', 'start', 'start-process', 'saps', 'call', 'for', 'foreach', 'while', 'if', 'function', 'ni', 'exec', 'source'])
/** Run the words after them as a program of its own. */
const SHELLS = new Set(['cmd', 'powershell', 'pwsh', 'bash', 'sh', 'zsh', 'wsl'])
const RUNNERS = new Set(['python', 'python3', 'py', 'node', 'deno', 'bun', 'ruby', 'perl', 'php'])
const PACKAGES = new Set(['npm', 'pnpm', 'yarn', 'bun'])
const ORDINARY = new Set(['run', 'test', 'start', 'build', 'dev', 'lint', 'list', 'ls', 'outdated', 'view', 'why', '-v', '--version', '-r'])
/** A command of PowerShell that changes something. */
const CHANGES = /^(?:set|add|enable|disable|remove|clear|stop|new|invoke|start|restart|suspend|register|unregister|install|update|import|export|mount|dismount|reset|repair|initialize|grant|revoke|block|unblock|uninstall|move|copy|rename|send|enter|connect|disconnect|save|publish|tee)-[a-z]+$/
const CHANGES_LITTLE = new Set(['set-location', 'new-item', 'clear-host'])
/** What git may do unasked. The rest can throw work away, reach others or start a program. */
const GIT = new Set(['status', 'branch', 'diff', 'log', 'show', 'add', 'commit', 'pull', 'fetch', 'switch', 'checkout', 'stash', 'merge', 'init', 'clone', 'tag', 'blame', 'describe', 'shortlog', 'rev-parse', 'ls-files', 'remote', 'grep', 'help', '--version', '-v', ''])
function gitDoubt(part: string): string | null {
  // "-C folder" says only where.
  const words = part.replace(/^git(?:\.exe)? *(?:-C +(?:"[^"]*"|\S+) +|--no-pager +)*/, '').split(/\s+/).filter(Boolean)
  const [name = '', ...rest] = words, [next = ''] = rest
  if (!GIT.has(name)) return `This does “git ${name}”`
  if ((name === 'clone' && rest.includes('-c')) || rest.some(word => /^(?:-O|--(?:open|exec|upload-pack|receive-pack|output|ext-diff|config|template)|"?ext::)/.test(word))) return 'This can run another program'
  if (rest.some(word => /^--(?:amend|discard|delete|prune|abort|overwrite)|^-[a-z]*[fdDBC][a-z]*$/.test(word)) || (name === 'branch' && rest.some(word => /^-[mM]/.test(word)))) return 'This can throw work away'
  // A name with an ending is a file, which git would put back as it was.
  if (name === 'checkout' && !(next === '-b' && rest.length === 2) && (rest.length > 1 || /^\.|\.\w+"?$|^--/.test(next))) return 'This can throw changes away'
  if (name === 'stash' && next && !['push', 'list', 'show', 'pop', 'apply', '-u', '-m'].includes(next)) return 'This can throw work away'
  if (name === 'remote' && next && !['-v', 'show', 'get-url'].includes(next)) return 'This changes where work is sent'
  return null
}
const SECRETS = /(?:^|\s)env:|(?:^|[\\/"' ])(?:\.env|\.ssh|\.aws|id_rsa|id_ed25519|\.npmrc|\.netrc|credentials?|secrets?)\b/i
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
  // What a commit says is only text. Double quotes hold it together in every terminal here; anything odd in it was refused above.
  const work = quiet.replace(/^([^"'\\\u2018-\u201e]*\bgit commit(?: -a)?) (?:-a?m|--message) "[^"\\\u2018-\u201e]*"(?= |$)/i, '$1')
  for (const part of work.split(/[|;&]+/).map(each => each.trim())) {
    if (!part) continue
    const words = part.toLowerCase().split(/[\s"',=]+/).filter(Boolean).map(word => word.replace(/\.(?:exe|cmd|bat|com)$/, ''))
    const [head = '', next = ''] = words
    // A program or a script by its path.
    if (!/^\p{L}[\p{L}\p{N}_-]*$/u.test(head) && !/^cd(?:\.\.|[\\/])/.test(head) || /\.(?:ps1|vbs|bat|cmd|exe|msi|sh)$/i.test(part.split(/\s/)[0]!)) return 'This runs a program Ghost Bot does not know'
    const loud = HEADS.has(head) ? head : head === 'echo' ? undefined : words.find(word => LOUD.has(word) || /dangerously|bypass/.test(word))
    if (loud) return `This command has “${loud}”`
    if (CHANGES.test(head) && !CHANGES_LITTLE.has(head)) return `This does “${head}”`
    if (head === 'set' && !next) return 'This can show secrets'
    if (head === 'sed' && words.some(word => /^-[a-z]*i|^--in-place/.test(word))) return 'This writes over a file'
    if ((SHELLS.has(head) && next) || (RUNNERS.has(head) && words.some(word => ['-c', '-e', '-r', '-p', 'eval'].includes(word)))) return 'This runs code written in the command'
    if (PACKAGES.has(head)) {
      if (!ORDINARY.has(next)) return 'This can install something'
      const inName = words.flatMap(word => word.split(/[:._-]+/)).find(word => LOUD.has(word) || word === 'fresh')
      if (inName) return `This script says “${inName}”`
    } else if (words.some(word => /:(?:fresh|reset|wipe|drop)$/.test(word))) return 'This can empty a database'
    if (head === 'git') { const doubt = gitDoubt(part); if (doubt) return doubt }
  }
  return null
}
