import './workspace-terminal-preload.cjs'
import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('workspaceTerminalReview', true)
