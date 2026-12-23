// Deliberately static: copying a command must not acquire launch or account authority.
export const subscriptionRoutes = [
  {
    id: 'claude-code',
    title: 'Claude subscription',
    runtime: 'Claude Code',
    detail: 'Use Claude Pro or Max through the official Claude Code CLI. In Ghost Terminal, press "Claude Code" in a project. In Ghost Chat, choose "Claude" in the provider menu: replies come from your signed-in Claude Code and use your plan limits. What the bot may do follows the permission mode under the message box. Anthropic’s terms on third-party apps are unclear; use it for your own chats only.',
    signIn: 'claude auth login --claudeai',
    launch: 'claude',
    verify: 'Run /status and confirm subscription authentication before sending a prompt.',
  },
  {
    id: 'google-antigravity',
    title: 'Google AI subscription',
    runtime: 'Antigravity CLI',
    detail: 'Use your personal Google AI Plus, Pro or Ultra account. Personal Google sign-in is no longer supported by the older Gemini CLI.',
    signIn: 'agy acp --login',
    launch: 'agy --sandbox --mode plan',
    verify: 'Choose Personal Account if prompted. Confirm the CLI shows your personal account, not Gemini API key or a Google Cloud project, before sending a prompt.',
  },
] as const
