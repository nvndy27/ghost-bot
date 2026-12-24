// Pure text helpers for commit-message.ts, kept apart so tests can load them without Electron.
export function commitPrompt(stat: string, diff: string): string {
  return [
    'Write a git commit message for the staged changes below.',
    'Reply with exactly one line in English, in Conventional Commits form (for example "fix(chat): keep the draft when switching bots"),',
    'imperative mood, at most 72 characters. No quotes, no code fences, no explanation.',
    '', 'Changed files:', stat.trim(), '', 'Diff:', diff,
  ].join('\n')
}

/** The first real line of the model's reply, without fences, quotes or a "Commit message:" prefix, at most 240 characters. */
export function cleanCommitMessage(output: string): string {
  const line = output.replace(/```[a-z]*\n?/gi, '').split(/\r?\n/).map(item => item.trim()).find(Boolean) ?? ''
  return line.replace(/^(commit message|message)\s*:\s*/i, '').replace(/^["'`]+|["'`]+$/g, '').trim().slice(0, 240)
}
