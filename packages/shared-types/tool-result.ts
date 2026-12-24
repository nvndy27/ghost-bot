/** What one step may keep of what it printed. */
export const TOOL_OUTPUT_MAX = 4000

/** Output as it is kept and shown: no terminal colours, the end kept when it is long (errors come last). */
export function toolOutput(value: unknown): string | undefined {
  const raw = typeof value === 'string' ? value
    : Array.isArray(value) ? value.map(part => part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '').filter(Boolean).join('\n')
      : ''
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n').trim()
  if (!text) return undefined
  return text.length > TOOL_OUTPUT_MAX ? `… (start left out)\n${text.slice(-(TOOL_OUTPUT_MAX - 20))}` : text
}

/** How a finished step ended, from its event. The bare words "ok" and "failed" say nothing more than the icon does. */
export function toolResult(payload: { summary?: unknown; output?: unknown; isError?: unknown }): { failed: boolean; output?: string } {
  const summary = typeof payload.summary === 'string' ? payload.summary.trim() : ''
  const failed = payload.isError === true || /^(failed|error)/i.test(summary)
  const output = toolOutput(payload.output) ?? (/^(ok|done|completed|failed|error)$/i.test(summary) ? undefined : toolOutput(summary))
  return { failed, ...(output ? { output } : {}) }
}
