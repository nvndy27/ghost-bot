import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './styles/tokens.css'

const root = createRoot(document.getElementById('root')!)
const bridge = window.terminalFixture
if (bridge) {
  void import('./TerminalFixture.tsx').then(({ TerminalFixture }) => root.render(<TerminalFixture bridge={bridge} />))
} else {
  root.render(<StrictMode><App /></StrictMode>)
}
