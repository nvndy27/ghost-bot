import './preload.cjs'
import { contextBridge } from 'electron'
import { terminalBridge } from './terminal-bridge.cjs'

contextBridge.exposeInMainWorld('workspaceTerminal', terminalBridge)
