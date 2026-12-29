export type SettingsPageId = 'general' | 'terminal' | 'system' | 'accounts' | 'permissions' | 'memory' | 'mcp' | 'routines' | 'rules' | 'voice'

/** What each page has, by the names on screen (`data-setting`), with other words people look for. */
const SETTINGS: Record<SettingsPageId, readonly (readonly [name: string, words?: string])[]> = {
  general: [['Theme', 'dark light appearance'], ['Reduce motion', 'animation'], ['On launch', 'startup restore'], ['Response style', 'concise detailed length'], ['Default instructions', 'prompt']],
  terminal: [['Font size', 'text'], ['Cursor', 'block bar underline'], ['Default shell', 'bash fish powershell']],
  system: [['Version', 'about update'], ['Background service', 'daemon health diagnostics'], ['Browser for bots', 'computer use chromium'], ['Reset settings', 'defaults']],
  accounts: [['Claude', 'anthropic sign in plan usage limit'], ['ChatGPT', 'codex openai sign in plan usage limit'], ['Google AI', 'antigravity gemini sign in plan usage limit']],
  permissions: [['Do without asking', 'allow terminal agent save commit auto'], ['Permission mode', 'default new bots'], ['Terminal access by project', 'shell trust folder']],
  memory: [['Store on this computer', 'memory knowledge notes documents'], ['Add to new replies', 'retrieval'], ['Include ones shared by all bots', 'user-wide'], ['Send to AI providers', 'consent external privacy']],
  rules: [['Shared rules','project AGENTS CLAUDE diff instructions']],
  mcp: [['MCP servers', 'tools'], ['Skills', 'folder']],
  voice: [['Voice', 'speech speak read aloud call vietnamese english female male'], ['Listening', 'microphone speech recognition whisper hear call']],
  routines: [['Routines', 'schedule cron daily weekly'], ['Notifications'], ['Import and export', 'json']],
}

export function searchSettings(query: string): { page: SettingsPageId; name: string }[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return (Object.keys(SETTINGS) as SettingsPageId[]).flatMap(page => SETTINGS[page]
    .filter(([name, more = '']) => words.every(word => `${page} ${name} ${more}`.toLowerCase().includes(word))).map(([name]) => ({ page, name })))
}
