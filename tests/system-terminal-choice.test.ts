import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  SYSTEM_TERMINALS, chooseSystemTerminal, parseTerminalList, readTerminalPreferences, terminalListFiles, trustedTerminalStat,
} from '../apps/desktop/electron/system-terminal-choice.ts'

const PTYXIS = 'org.gnome.Ptyxis.desktop'
const GHOSTTY = 'com.mitchellh.ghostty.desktop'
const KITTY = 'kitty.desktop'
const paths = Object.fromEntries(SYSTEM_TERMINALS.map(terminal => [terminal.id, terminal.path]))
const all = new Set(Object.values(paths))
const home = '/home/user/.config/xdg-terminals.list'

function choose(files: Record<string, string>, installed: Set<string> = all, env: Record<string, string> = { XDG_CURRENT_DESKTOP: 'GNOME' }) {
  const asked: string[] = []
  const result = chooseSystemTerminal({
    env, home: '/home/user',
    read: path => files[path] ?? null,
    executable: path => { asked.push(path); return installed.has(path) },
  })
  return { id: result?.id ?? null, asked }
}

test('parser keeps entry IDs, drops comments, directives, actions and anything that is not a plain desktop ID', () => {
  assert.deepEqual(parseTerminalList([
    '# comment', '', '  kitty.desktop  ', '/execarg_default:kitty.desktop:-e', 'org.gnome.Ptyxis.desktop:new-window',
    '-com.mitchellh.ghostty.desktop', '+foo.desktop', '../evil.desktop', 'a/b.desktop', 'x..y.desktop', 'noext', 'with space.desktop', '.hidden.desktop',
  ].join('\n')), [
    { id: KITTY, kind: 'prefer' }, { id: PTYXIS, kind: 'prefer' },
    { id: GHOSTTY, kind: 'exclude' }, { id: 'foo.desktop', kind: 'protect' },
  ])
  assert.deepEqual(parseTerminalList(''), [])
  assert.deepEqual(parseTerminalList('\u0000\u0001garbage\r\n\ufffd'), [])
})

test('config files are searched in the order of the xdg-terminal-exec specification', () => {
  assert.deepEqual(terminalListFiles({ XDG_CURRENT_DESKTOP: 'GNOME:Unity', XDG_CONFIG_HOME: '/cfg', XDG_CONFIG_DIRS: '/etc/a:/etc/b', XDG_DATA_DIRS: '/d1:/d2' }, '/home/u'), [
    '/cfg/gnome-xdg-terminals.list', '/cfg/unity-xdg-terminals.list', '/cfg/xdg-terminals.list',
    '/etc/a/gnome-xdg-terminals.list', '/etc/a/unity-xdg-terminals.list', '/etc/a/xdg-terminals.list',
    '/etc/b/gnome-xdg-terminals.list', '/etc/b/unity-xdg-terminals.list', '/etc/b/xdg-terminals.list',
    '/d1/xdg-terminal-exec/gnome-xdg-terminals.list', '/d1/xdg-terminal-exec/unity-xdg-terminals.list', '/d1/xdg-terminal-exec/xdg-terminals.list',
    '/d2/xdg-terminal-exec/gnome-xdg-terminals.list', '/d2/xdg-terminal-exec/unity-xdg-terminals.list', '/d2/xdg-terminal-exec/xdg-terminals.list',
  ])
  // Defaults from the XDG base directory specification.
  assert.deepEqual(terminalListFiles({}, '/home/u'), [
    '/home/u/.config/xdg-terminals.list', '/etc/xdg/xdg-terminals.list',
    '/usr/local/share/xdg-terminal-exec/xdg-terminals.list', '/usr/share/xdg-terminal-exec/xdg-terminals.list',
  ])
})

test('a hostile desktop name or relative XDG directory cannot produce a path outside the config hierarchy', () => {
  const files = terminalListFiles({
    XDG_CURRENT_DESKTOP: '../../etc:a/b:GNOME', XDG_CONFIG_HOME: 'relative/dir', XDG_CONFIG_DIRS: 'also/relative', XDG_DATA_DIRS: 'rel',
  }, '/home/u')
  assert.ok(files.every(file => !file.includes('..') && file.startsWith('/')))
  assert.ok(files.includes('/home/u/.config/gnome-xdg-terminals.list'))
  assert.ok(!files.some(file => file.includes('relative') || file.includes('/rel/')))
})

test('the first mention of an ID wins across files, so a higher-priority exclusion beats a later preference', () => {
  const files: Record<string, string> = { '/a': `-${KITTY}\n${GHOSTTY}\n`, '/b': `${KITTY}\n-${GHOSTTY}\n${PTYXIS}\n` }
  const preferences = readTerminalPreferences(['/a', '/missing', '/b'], path => files[path] ?? null)
  assert.deepEqual(preferences.preferred, [GHOSTTY, PTYXIS])
  assert.deepEqual([...preferences.excluded], [KITTY])
})

test('the user\'s first installed known terminal is chosen', () => {
  assert.equal(choose({ [home]: `${GHOSTTY}\norg.gnome.Terminal.desktop\n` }).id, GHOSTTY)
  assert.equal(choose({ [home]: `${KITTY}\n${GHOSTTY}\n` }).id, KITTY)
  // The desktop-specific file outranks the generic one.
  assert.equal(choose({ [home]: `${KITTY}\n`, '/home/user/.config/gnome-xdg-terminals.list': `${GHOSTTY}\n` }).id, GHOSTTY)
})

test('a preference that is not installed falls through to the next listed terminal, then to Ptyxis', () => {
  const withoutGhostty = new Set([paths[PTYXIS]!, paths[KITTY]!])
  assert.equal(choose({ [home]: `${GHOSTTY}\n${KITTY}\n` }, withoutGhostty).id, KITTY)
  assert.equal(choose({ [home]: `${GHOSTTY}\n` }, withoutGhostty).id, PTYXIS)
  assert.equal(choose({ [home]: `${GHOSTTY}\n` }, new Set([paths[KITTY]!])).id, KITTY)
})

test('an unknown, missing, empty or broken list falls back to Ptyxis, then the next reviewed terminal', () => {
  assert.equal(choose({}).id, PTYXIS)
  assert.equal(choose({ [home]: 'org.gnome.Terminal.desktop\nalacritty.desktop\n' }).id, PTYXIS)
  assert.equal(choose({ [home]: '' }).id, PTYXIS)
  assert.equal(choose({ [home]: '\u0000\u0000not a list\ufffd' }).id, PTYXIS)
  assert.equal(choose({}, new Set([paths[GHOSTTY]!, paths[KITTY]!])).id, GHOSTTY)
  assert.equal(choose({ [home]: 'alacritty.desktop' }, new Set([paths[KITTY]!])).id, KITTY)
})

test('nothing usable gives no terminal', () => {
  assert.equal(choose({}, new Set()).id, null)
  assert.equal(choose({ [home]: `${KITTY}\n` }, new Set(['/usr/bin/other'])).id, null)
})

test('exclusions remove a terminal from the fallback but an explicit preference is still honoured', () => {
  assert.equal(choose({ [home]: `-${PTYXIS}\n` }).id, GHOSTTY)
  assert.equal(choose({ [home]: `-${PTYXIS}\n-${GHOSTTY}\n` }).id, KITTY)
  assert.equal(choose({ [home]: `-${PTYXIS}\n-${GHOSTTY}\n-${KITTY}\n` }).id, null)
})

test('entry IDs with slashes or ".." are never used and only fixed table paths are ever probed', () => {
  const hostile = '../../tmp/evil.desktop\n/usr/bin/evil.desktop\na/b.desktop\n..desktop\n'
  const { id, asked } = choose({ [home]: hostile })
  assert.equal(id, PTYXIS)
  assert.ok(asked.length > 0 && asked.every(path => all.has(path)))
})

test('binaries must be root-owned, regular, not setuid/setgid and not writable by others', () => {
  const stat = (over: Partial<{ file: boolean; uid: number; mode: number }>) => ({
    isFile: () => over.file ?? true, uid: over.uid ?? 0, mode: over.mode ?? 0o100755,
  })
  assert.equal(trustedTerminalStat(stat({})), true)
  assert.equal(trustedTerminalStat(stat({ uid: 1000 })), false)
  assert.equal(trustedTerminalStat(stat({ mode: 0o100775 })), false)
  assert.equal(trustedTerminalStat(stat({ mode: 0o100757 })), false)
  assert.equal(trustedTerminalStat(stat({ mode: 0o104755 })), false)
  assert.equal(trustedTerminalStat(stat({ mode: 0o102755 })), false)
  assert.equal(trustedTerminalStat(stat({ file: false })), false)
})

test('the real file reader ignores an oversized list and a directory, and reads a normal one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-terminal-list-'))
  try {
    const env = { XDG_CONFIG_HOME: dir, XDG_CONFIG_DIRS: '/nonexistent', XDG_DATA_DIRS: '/nonexistent' }
    const pick = () => chooseSystemTerminal({ env, home: dir, executable: path => all.has(path) })?.id
    const list = join(dir, 'xdg-terminals.list')
    await writeFile(list, `${KITTY}\n`)
    assert.equal(pick(), KITTY)
    await writeFile(list, `${'# padding\n'.repeat(10_000)}${KITTY}\n`)
    assert.equal(pick(), PTYXIS) // over 64 KiB: ignored, never partially read
    await rm(list)
    await mkdir(list)
    assert.equal(pick(), PTYXIS)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('every reviewed terminal launches as its own process in the pinned directory with fixed arguments', () => {
  const cwd = '/proc/123/fd/9'
  assert.deepEqual(SYSTEM_TERMINALS.map(terminal => [terminal.name, terminal.path, terminal.args(cwd)]), [
    ['Ptyxis', '/usr/bin/ptyxis', ['--standalone', '--new-window', '--working-directory', cwd]],
    ['Ghostty', '/usr/bin/ghostty', ['--gtk-single-instance=false', `--working-directory=${cwd}`]],
    ['kitty', '/usr/bin/kitty', ['--directory', cwd]],
  ])
})
