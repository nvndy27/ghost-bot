import type { FileEdit } from './runtime.ts'
/** Keys, tokens and passwords by shape and by the name in front of them. Text that leaves its place goes through this. */
export const maskSecrets = (text: string) => text
  .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[hidden private key]')
  .replace(/\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+)/g, '[hidden]')
  .replace(/(Bearer\s+)[\w.~+/=-]{12,}/gi, '$1[hidden]')
  // Only from the start of a word: a long word without a match is read once, not once per letter.
  .replace(/((?<![\w-])[\w-]*(?:token|secret|passw(?:or)?d|mat_?khau|api_?key|access_?key|private_?key)[\w-]*["']?\s*[=:]\s*)(?!\[hidden)("[^"\n]*"|'[^'\n]*'|\S+)/gi, '$1[hidden]')

/** How much of what a step printed goes with its message. */
export const TOOL_OUTPUT_MAX = 4000
/** How much is saved, in bytes as JSON, so "Open all" has the rest: an event holds 64 KB with everything else in it. */
export const TOOL_OUTPUT_KEPT = 36_000
/** How much of a command or path a step names. */
export const TOOL_DETAIL_MAX = 1000
const LEFT_OUT = '… (start left out)\n'
/** The output without the note that its start is missing, and whether it had one. */
export const outputTail = (output: string): { text: string; cut: boolean } =>
  output.startsWith(LEFT_OUT) ? { text: output.slice(LEFT_OUT.length), cut: true } : { text: output, cut: false }

/** Output as it is kept and shown: no terminal colours, the end kept when it is long (errors come last). */
export function toolOutput(value: unknown, max = TOOL_OUTPUT_MAX): string | undefined {
  const raw = typeof value === 'string' ? value
    : Array.isArray(value) ? value.map(part => part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '').filter(Boolean).join('\n')
      : ''
  // Masking a very long line is slow, and only the end is kept: twice that much is read.
  const end = raw.slice(-2 * max)
  // eslint-disable-next-line no-control-regex
  const plain = end.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n')
  // A private key whose first line was cut off is still one.
  const whole = end.length < raw.length ? plain.replace(/^(?:(?!-----BEGIN )[\s\S])*?-----END [A-Z ]*PRIVATE KEY-----/, '[hidden private key]') : plain
  const text = maskSecrets(whole).trim()
  if (!text) return undefined
  return text.length > max || end.length < raw.length ? LEFT_OUT + text.slice(-(max - 20)) : text
}

const bytes = (text: string) => new TextEncoder().encode(JSON.stringify(text)).length
/** Output as it is saved: as much of its end as an event can hold. */
export function keptOutput(value: unknown): string | undefined {
  let kept = toolOutput(value, TOOL_OUTPUT_KEPT)
  // Letters outside ASCII take more than one byte, so the end is halved until it fits; it is never less than a message shows.
  for (let max = TOOL_OUTPUT_KEPT / 2; kept && bytes(kept) > TOOL_OUTPUT_KEPT && max > TOOL_OUTPUT_MAX; max /= 2) kept = toolOutput(kept, max)
  return kept && bytes(kept) > TOOL_OUTPUT_KEPT ? toolOutput(kept) : kept
}

/** The files a finished step wrote, from its event. Anything not in the expected form is left out. */
export function toolEdits(value: unknown): FileEdit[] {
  const count = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0
  return (Array.isArray(value) ? value.slice(0, 128) : []).flatMap(edit => edit && typeof edit.path === 'string' && edit.path
    ? [{ path: edit.path, ...(count(edit.added) && count(edit.removed) ? { added: edit.added, removed: edit.removed } : {}), ...(edit.deleted === true ? { deleted: true } : {}) }] : [])
}

/** How a finished step ended, from its event. The bare words "ok" and "failed" say nothing more than the icon does. */
/** `more`: how many lines were saved when `output` is only the end of them; `cut` when not even those are all. */
export function toolResult(payload: { summary?: unknown; output?: unknown; isError?: unknown; exitCode?: unknown }): { failed: boolean; output?: string; more?: { lines: number; cut?: boolean }; exitCode?: number } {
  const summary = typeof payload.summary === 'string' ? payload.summary.trim() : ''
  const failed = payload.isError === true || /^(failed|error)/i.test(summary)
  const output = toolOutput(payload.output) ?? (/^(ok|done|completed|failed|error)$/i.test(summary) ? undefined : toolOutput(summary))
  const saved = typeof payload.output === 'string' && output && payload.output.length > output.length && outputTail(output).cut ? outputTail(payload.output) : undefined
  return { failed, ...(output ? { output } : {}), ...(saved ? { more: { lines: saved.text.split('\n').length, ...(saved.cut ? { cut: true } : {}) } } : {}), ...(Number.isInteger(payload.exitCode) ? { exitCode: payload.exitCode as number } : {}) }
}
