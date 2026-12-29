import type { ToolStep } from '../types/workspace.ts'
import { elapsed } from './userText.ts'

/** What the providers call a step that runs a command. */
const COMMANDS = new Set(['commandExecution', 'Bash', 'PowerShell', 'run_command'])
export const isCommand = (step: Pick<ToolStep, 'label'>) => COMMANDS.has(step.label)

const DID: Record<string, string> = {
  Read: 'Read', view_file: 'Read', Edit: 'Edited', MultiEdit: 'Edited', fileChange: 'Edited', replace_file_content: 'Edited', Write: 'Wrote', write_to_file: 'Wrote',
  Grep: 'Searched', Glob: 'Searched', grep_search: 'Searched', webSearch: 'Searched the web', WebSearch: 'Searched the web', WebFetch: 'Opened',
}
/** What a step did, in a word; a tool with no word of its own keeps its name. */
export const stepWord = (step: Pick<ToolStep, 'label' | 'status'>) => isCommand(step) ? step.status === 'running' ? 'Running' : 'Ran' : step.status === 'done' ? DID[step.label] ?? step.label : step.label

/** The command as someone would type it: Codex names the shell around it. Quotes inside it are left as they were sent. */
export function commandText(detail: string): string {
  const [, quote, inside] = /^(?:"[^"]*[\\/](?:bash|sh|zsh|pwsh|powershell)(?:\.exe)?"|\S*?(?:bash|sh|zsh|pwsh|powershell)(?:\.exe)?)(?: -NoProfile)? (?:-l?c|-Command) (['"])([\s\S]*)\1$/i.exec(detail) ?? []
  return quote && inside && !inside.includes(quote) && !/\\["$`\\]/.test(inside) ? inside : detail
}

/** How long a step took: tenths under ten seconds. Nothing for one that took no time or has none. */
export function stepTime(step: Pick<ToolStep, 'startedAt' | 'endedAt'>): string {
  const ms = Date.parse(step.endedAt ?? '') - Date.parse(step.startedAt ?? '')
  return !(ms >= 50) ? '' : ms < 9950 ? `${Number((ms / 1000).toFixed(1))}s` : elapsed(step.startedAt, Date.parse(step.endedAt!))
}

/** What a step printed, without the line its exit code came in. */
export function stepOutput(step: Pick<ToolStep, 'output' | 'exitCode'>): { text: string; exitCode?: number } {
  const said = /^Exit code (\d{1,9})(?:\n|$)/.exec(step.output ?? '')
  const exitCode = step.exitCode ?? (said ? Number(said[1]) : undefined)
  return { text: (said ? step.output!.slice(said[0].length) : step.output ?? '').replace(/^\n+/, ''), ...(exitCode !== undefined ? { exitCode } : {}) }
}

/** The failed command that stands open in the finished reply: the last one that said something and did not work when run again. */
export function failedCommand(steps: readonly ToolStep[]): ToolStep | undefined {
  return steps.filter((step, index) => step.status === 'failed' && isCommand(step) && step.output !== 'Not allowed.' && stepOutput(step).text.trim() &&
    !steps.slice(index + 1).some(later => later.status === 'done' && later.detail === step.detail)).at(-1)
}

export type Tone = 'good' | 'bad' | 'muted' | undefined
/** The colour a line gets. Terminal colours are not kept, so it is read from the words: what passed, what failed, what is only around it. */
export function lineTone(line: string): Tone {
  if (/^\s*(?:[✗✘×✖]|FAIL\b|not ok\b|npm (?:ERR!|error)|error\b|fatal\b|panic\b|[A-Z]\w*(?:Error|Exception)\b)|\b[1-9]\d* (?:failed|failing|errors?)\b|\berror TS\d/.test(line) || /^\s*error:/i.test(line)) return /^\s*[❯›>]/.test(line) ? 'muted' : 'bad'
  if (/^\s*(?:[✓✔√]|PASS\b|ok \d)|\b\d+ (?:passed|passing)\b|\bready in \d/.test(line)) return 'good'
  return /^\s*(?:at |[$❯›>] ?|RUN\b|Time\b|Duration\b|Start at\b)/.test(line) ? 'muted' : undefined
}
