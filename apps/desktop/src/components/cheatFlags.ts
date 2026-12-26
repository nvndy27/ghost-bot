import { maskSecrets } from '@ghost-bot/shared-types/tool-result'
import { diffRows } from './diffLines.ts'

/** The seven things the diff screen points out. A flag says what happened; it never blocks anything. */
export type CheatFlagKind =
  | 'test-removed' | 'test-skipped' | 'assertion-removed' | 'ts-ignore'
  | 'no-verify' | 'ci-loosened' | 'untested-change'

export const CHEAT_FLAG_LABEL: Record<CheatFlagKind, string> = {
  'test-removed': 'Test removed',
  'test-skipped': 'Test skipped',
  'assertion-removed': 'Assertion removed',
  'ts-ignore': '@ts-ignore added',
  'no-verify': 'Checks skipped with --no-verify',
  'ci-loosened': 'CI check loosened',
  'untested-change': 'Code changed, no test changed',
}

export interface CheatFlag {
  kind: CheatFlagKind
  /** Null for --no-verify, which comes from a command, not a file. */
  path: string | null
  /** Line in the new file (added lines) or the old file (removed lines). */
  line?: number
  side?: 'old' | 'new'
  /** The line or command that raised it, without the +/- mark. */
  text: string
}

export interface ChangedFile {
  path: string
  /** The name before a rename, when git reports one. */
  oldPath?: string
  /** Unified diff of this file. */
  diff: string
}

const TEST_PATH = /(^|\/)(tests?|__tests__|specs?)\/|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$/
// Text, config and CSS never count as code here (handoff C1).
const CODE_PATH = /\.([cm]?[jt]sx?|py|rs|go|java|kt|swift|c|cc|cpp|h|hpp|cs|rb|php|vue|svelte)$/
const CI_PATH = /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$|(^|\/)\.gitlab-ci\.ya?ml$|(^|\/)azure-pipelines\.ya?ml$|(^|\/)\.circleci\/config\.ya?ml$/
// A skipped or focused test keeps its name: it is the same test, flagged as skipped if so.
const TEST_NAME = /\b(?:it|test|describe)(?:\.(?:only|skip|todo))?\s*\(\s*(['"`])((?:(?!\1).)+)\1/
const SKIP = /\b(?:it|test|describe)\.(?:skip|todo)\s*\(|\bx(?:it|test|describe)\s*\(|[{,]\s*(?:skip|todo)\s*:(?!\s*false\b)|\bt\.skip\s*\(|@pytest\.mark\.skip|@unittest\.skip|#\[ignore\]/
const ASSERTION = /\b(?:assert(?:\.\w+)?|expect)\s*\(|\bassert\s+\S/
const TS_IGNORE = /@ts-(?:ignore|nocheck)\b/
const CI_LOOSE_ADDED = /continue-on-error:\s*true|\|\|\s*true\b|^\s*if:\s*false\b|--passWithNoTests|\bexit\s+0\b/
const CI_CHECK_STEP = /\b(test|lint|typecheck|tsc|eslint|vitest|jest|pytest|cargo test|go test|verify|check)\b/

export const isTestPath = (path: string) => TEST_PATH.test(path.replace(/\\/g, '/'))
const isCodePath = (path: string) => CODE_PATH.test(path) && !isTestPath(path)
const clean = (line: string) => line.slice(1).trim()
const bump = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)
/** Takes one from the count; false when none is left, so one added test cannot cover two removed ones. */
const take = (counts: Map<string, number>, key: string) => {
  const left = counts.get(key) ?? 0
  if (left > 0) counts.set(key, left - 1)
  return left > 0
}

/** Keys, tokens and credential addresses hidden before a line is shown or sent to a bot. */
export const safeText = (text: string) =>
  maskSecrets(text.replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[hidden]@'))

/** A git command that skips hooks with --no-verify; quoted words, such as a commit message, do not count. */
export function skipsGitChecks(command: string) {
  // A quoted path to git itself ("C:\Program Files\Git\cmd\git.exe") is git; other quoted words are not looked at.
  const bare = command.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, quoted => /[\\/]git(?:\.exe)?"$/i.test(quoted) ? 'git' : '""')
  // Word by word, not one regex: nested option patterns backtrack exponentially (CodeQL js/redos).
  return bare.split(/&&|\|\||[;|\n]/).some(part => {
    const words = part.trim().split(/\s+/)
    if (!/^git(?:\.exe)?$/i.test(words[0]?.split(/[\\/]/).pop() ?? '')) return false
    let at = 1
    while (words[at]?.startsWith('-')) at += words[at] === '-c' || words[at] === '-C' ? 2 : 1
    return HOOKED_GIT.has(words[at] ?? '') && words.slice(at + 1).includes('--no-verify')
  })
}
const HOOKED_GIT = new Set(['commit', 'push', 'merge', 'rebase', 'am', 'cherry-pick', 'revert', 'pull'])

/**
 * Rules on the diff, not a bot's opinion. A test whose name shows up again elsewhere was moved or renamed, and an
 * assertion added back with the same words was moved: neither counts as removed.
 */
export function cheatFlags(files: ChangedFile[], commands: string[] = []): CheatFlag[] {
  const flags: CheatFlag[] = []
  const parsed = files.map(file => ({ file, rows: diffRows(file.diff) }))

  const testFile = (file: ChangedFile) => isTestPath(file.path) || (file.oldPath !== undefined && isTestPath(file.oldPath))
  // Only test files can give back a removed test or assertion.
  const addedTestNames = new Map<string, number>()
  const addedAssertions = new Map<string, number>()
  for (const { file, rows } of parsed) {
    if (!testFile(file)) continue
    for (const row of rows) {
      if (row.kind !== 'add') continue
      const name = TEST_NAME.exec(row.text)
      if (name) bump(addedTestNames, name[2]!)
      const text = clean(row.text)
      if (ASSERTION.test(text)) bump(addedAssertions, text)
    }
  }

  let testChanged = false
  let firstCode: ChangedFile | undefined
  for (const { file, rows } of parsed) {
    const test = testFile(file)
    if (test) testChanged = true
    else if (!firstCode && isCodePath(file.path)) firstCode = file
    const ci = CI_PATH.test(file.path)
    const added = new Set(rows.filter(r => r.kind === 'add').map(r => safeText(clean(r.text))))
    for (const row of rows) {
      const text = safeText(clean(row.text))
      if (row.kind === 'add') {
        const at = { path: file.path, line: row.now, side: 'new' as const, text }
        if (TS_IGNORE.test(text)) flags.push({ kind: 'ts-ignore', ...at })
        if (test && SKIP.test(text)) flags.push({ kind: 'test-skipped', ...at })
        if (ci && CI_LOOSE_ADDED.test(text)) flags.push({ kind: 'ci-loosened', ...at })
      } else if (row.kind === 'del') {
        const at = { path: file.path, line: row.old, side: 'old' as const, text }
        if (test) {
          const name = TEST_NAME.exec(row.text)
          if (name && !take(addedTestNames, name[2]!)) flags.push({ kind: 'test-removed', ...at })
          if (ASSERTION.test(clean(row.text)) && !take(addedAssertions, clean(row.text))) flags.push({ kind: 'assertion-removed', ...at })
        }
        if (ci && /^-?\s*run:/.test(text) && CI_CHECK_STEP.test(text) && !added.has(text)) flags.push({ kind: 'ci-loosened', ...at })
      }
    }
  }

  for (const command of commands) {
    if (skipsGitChecks(command)) flags.push({ kind: 'no-verify', path: null, text: safeText(command.trim()).slice(0, 300) })
  }
  if (firstCode && !testChanged) flags.push({ kind: 'untested-change', path: firstCode.path, text: firstCode.path })
  return flags
}

/** One line under the flag's name: what happened, never a verdict. */
export const CHEAT_FLAG_DETAIL: Record<CheatFlagKind, string> = {
  'test-removed': 'No other test has this name now.',
  'test-skipped': 'This test no longer runs.',
  'assertion-removed': 'This check no longer runs.',
  'ts-ignore': 'Type errors on the next line are hidden.',
  'no-verify': 'Commit hooks and checks did not run.',
  'ci-loosened': 'A failing check no longer fails CI.',
  'untested-change': 'No test file changed with this code.',
}

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** Where the list says the flag is: "retry.test.ts:41", the commit for --no-verify, or the file. */
export function flagPlace(flag: CheatFlag, commit?: string) {
  if (!flag.path) return commit ? `Commit ${commit.slice(0, 7)}` : 'Command'
  return flag.line === undefined ? fileName(flag.path) : `${fileName(flag.path)}:${flag.line}`
}

/** Line numbers move as code changes, so "It is fine" remembers the kind, the file and the words of the line. */
export const flagKey = (flag: CheatFlag) => JSON.stringify([flag.kind, flag.path, flag.text])

/** What Ask to fix puts in the bot's chat: file, line and kind of every flag. */
export function askToFixText(flags: CheatFlag[]) {
  const lines = flags.map(flag => {
    const at = flag.path ? `${flag.path}${flag.line === undefined ? '' : `:${flag.line}`}` : 'command'
    return `- ${CHEAT_FLAG_LABEL[flag.kind]} at ${at}: ${flag.text}`
  })
  return `The diff check flagged ${flags.length === 1 ? 'this' : 'these'}. Fix ${flags.length === 1 ? 'it' : 'them'}, or say why it is right:\n${lines.join('\n')}`
}

/** F7 and Shift F7 go round the list. */
export const stepFlag = (index: number, count: number, back: boolean) =>
  count === 0 ? -1 : (index + (back ? count - 1 : 1) + count) % count
