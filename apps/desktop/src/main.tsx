import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { DesktopShell } from './workspace/DesktopShell.tsx'
import './styles/tokens.css'

const root = createRoot(document.getElementById('root')!)
const bridge = window.terminalFixture
const cli = window.cliFixture
if (cli) {
  void import('./CliFixture.tsx').then(({ CliFixture }) => root.render(<CliFixture bridge={cli} />))
} else if (bridge && !window.ghostBot) {
  void import('./TerminalFixture.tsx').then(({ TerminalFixture }) => root.render(<TerminalFixture bridge={bridge} />))
} else {
  root.render(bridge ? <DesktopShell /> : <StrictMode><DesktopShell /></StrictMode>)
}
