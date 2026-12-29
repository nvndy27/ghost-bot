const ACRONYMS: Record<string, string> = {
  gpt: 'GPT', oss: 'OSS', ai: 'AI', api: 'API', gemma: 'Gemma',
  llama: 'Llama', qwen: 'Qwen', deepseek: 'DeepSeek', glm: 'GLM',
  grok: 'Grok', mistral: 'Mistral', codex: 'Codex', kimi: 'Kimi',
  mcp: 'MCP', vl: 'VL', moe: 'MoE', xhigh: 'Extra',
}

/** Preserve an upstream human title; format only identifier-like labels or missing names. */
export function formatModelDisplayName(id: string, label?: string): string {
  const title = label?.trim()
  // Codex names its models GPT-6-Luna and GPT-6.1 Terra side by side.
  if (title && title !== id && !/^GPT-[\d.]+-[a-z]+$/i.test(title) && (/\s/.test(title) || /[A-Z]/.test(title) || !/[-_:/]/.test(title))) return title
  let machine = (title || id).trim().split('/').at(-1) ?? id
  machine = machine.replace(/[-_]\d{4}-\d{2}-\d{2}$/, (date) => ' ' + date.slice(1))
  machine = machine.replace(/^(gpt)[-_](?=\d)/i, 'GPT.')
  // Claude writes its version with a dash: claude-sonnet-5-6.
  machine = machine.replace(/^(claude-[a-z]+-\d)-(\d)(?=-|$)/i, '$1.$2')
  const tokens = machine.split(/[-_\s]+/).filter(Boolean)
  return tokens.map((word, index) => {
    if (index === 0 && /^GPT\./.test(word)) return word.replace('GPT.', 'GPT-')
    if (/^\d+(?:\.\d+)?[bkmt]$/i.test(word)) return word.toUpperCase()
    if (/^o[1-9]$/i.test(word)) return word.toLowerCase()
    if (/^[a-z]+\d+(?:\.\d+)?$/i.test(word)) {
      return word.replace(/^([a-z]+)(\d.*)$/i, (_, family: string, version: string) =>
        `${ACRONYMS[family.toLowerCase()] ?? family[0].toUpperCase() + family.slice(1)} ${version}`)
    }
    return ACRONYMS[word.toLowerCase()] ?? word.charAt(0).toUpperCase() + word.slice(1)
  }).join(' ') || id
}
