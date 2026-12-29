import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { DesktopShell } from './workspace/DesktopShell.tsx'
import './styles/tokens.css'
import './styles/ui.css'
import './styles/avatar.css'
import './styles/left-panel.css'
import './styles/chat-bar.css'
import './styles/chat.css'
import './styles/menus.css'
import './styles/right-panel.css'
import './styles/agent-setup.css'
import './styles/settings.css'
import './styles/computer.css'
import './styles/call.css'
import { applyChatView } from './state/chatView.ts'
import { followMouse } from './state/avatarMotion.ts'

const root = createRoot(document.getElementById('root')!)
const bridge = window.terminalFixture
applyChatView()
followMouse()
const cli = window.cliFixture
if (window.floatingBar || window.screenOverlay || window.voiceCall) {
  void import('./ComputerWindow.tsx').then(({ ComputerWindow }) => root.render(<ComputerWindow />))
} else if (cli) {
  void import('./CliFixture.tsx').then(({ CliFixture }) => root.render(<CliFixture bridge={cli} />))
} else if (bridge && !window.ghostBot) {
  void import('./TerminalFixture.tsx').then(({ TerminalFixture }) => root.render(<TerminalFixture bridge={bridge} />))
} else {
  root.render(bridge ? <DesktopShell /> : <StrictMode><DesktopShell /></StrictMode>)
}
