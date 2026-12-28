import type { AgentCli } from './project-registry.ts'

/** Each maker's own installer. None needs Node. Checked 2026-12-28: code.claude.com/docs/en/setup,
 *  the README of @openai/codex, antigravity.google/docs/cli/install. */
export const AGENT_INSTALLERS: Record<AgentCli, { maker: string; host: string; windows: string; unix: string }> = {
  claude: { maker: 'Anthropic', host: 'claude.ai',
    windows: 'irm https://claude.ai/install.ps1 | iex', unix: 'curl -fsSL https://claude.ai/install.sh | bash' },
  codex: { maker: 'OpenAI', host: 'chatgpt.com',
    windows: 'irm https://chatgpt.com/codex/install.ps1 | iex', unix: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh' },
  antigravity: { maker: 'Google', host: 'antigravity.google',
    windows: 'irm https://antigravity.google/cli/install.ps1 | iex', unix: 'curl -fsSL https://antigravity.google/cli/install.sh | bash' },
}
export const installCommand = (agent: AgentCli, windows: boolean) => AGENT_INSTALLERS[agent][windows ? 'windows' : 'unix']
