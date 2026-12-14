// Deliberately static: copying a command must not acquire launch or account authority.
export const subscriptionRoutes = [
  {
    id: 'claude-code',
    title: 'Claude subscription',
    runtime: 'Claude Code',
    detail: 'Sign in with your own subscription in the official Claude Code CLI. Claude.ai sign-in is not available in Ghost Chat.',
    signIn: 'claude auth login --claudeai',
    launch: 'claude',
    verify: 'Run /status and confirm subscription authentication before sending a prompt.',
  },
  {
    id: 'google-antigravity',
    title: 'Google AI subscription',
    runtime: 'Antigravity CLI',
    detail: 'Use your personal Google AI Pro or Ultra account. Personal Google sign-in is no longer supported by the older Gemini CLI.',
    signIn: 'agy acp --login',
    launch: 'agy --sandbox --mode plan',
    verify: 'Choose Personal Account if prompted. Confirm the CLI shows your personal account, not Gemini API key or a Google Cloud project, before sending a prompt.',
  },
] as const

// Local sample only. The demo never invokes Claude or sends text off-device.
export const claudeCodeDemo = [
  { label: 'Example user prompt', text: 'Explain the difference between a commit and a branch.' },
  { label: 'Simulated Claude Code response', text: 'A commit records a snapshot of your changes. A branch is a movable name that points to a commit.' },
] as const
