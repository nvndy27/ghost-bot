import { contextBridge, ipcRenderer } from 'electron'
import type { FloatingBarBridge } from '@ghost-bot/shared-types/desktop-control'

const PREFIX = 'ghost:desktop-control:'
const on = <T,>(name: string, listener: (value: T) => void) => {
  const receive = (_event: Electron.IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(PREFIX + name, receive)
  return () => { ipcRenderer.removeListener(PREFIX + name, receive) }
}
const bridge: FloatingBarBridge = {
  status: () => ipcRenderer.invoke(PREFIX + 'status'),
  start: input => ipcRenderer.invoke(PREFIX + 'start', input),
  command: input => ipcRenderer.invoke(PREFIX + 'command', input),
  grants: () => ipcRenderer.invoke(PREFIX + 'grants'),
  revoke: input => ipcRenderer.invoke(PREFIX + 'revoke', input),
  history: botId => ipcRenderer.invoke(PREFIX + 'history', botId),
  onSession: listener => { void ipcRenderer.invoke(PREFIX + 'session').then(listener, () => {}); return on('changed', listener) },
  openBar: botId => ipcRenderer.invoke(PREFIX + 'open', botId),
  showNotes: value => ipcRenderer.invoke(PREFIX + 'notes', value),
  bots: () => ipcRenderer.invoke(PREFIX + 'bots'),
  models: provider => ipcRenderer.invoke(PREFIX + 'models', provider),
  canCall: () => ipcRenderer.invoke(PREFIX + 'can-call'),
  call: botId => ipcRenderer.invoke(PREFIX + 'call', botId),
  onOpen: listener => { void ipcRenderer.invoke(PREFIX + 'opened-for').then(listener, () => {}); return on('opened', listener) },
  resize: height => ipcRenderer.send(PREFIX + 'resize', height),
  hide: () => ipcRenderer.send(PREFIX + 'hide'),
  openGhostBot: botId => ipcRenderer.send(PREFIX + 'open-ghost-bot', botId),
  onPointer: listener => on('pointer', listener),
}
contextBridge.exposeInMainWorld('floatingBar', bridge)
