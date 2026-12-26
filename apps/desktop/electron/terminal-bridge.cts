import { ipcRenderer, type IpcRendererEvent } from 'electron'
import type { WorkspaceTerminalBridge } from '@ghost-bot/shared-types/terminal-fixture'

export function invoke(route: string, body: unknown = {}) {
  return ipcRenderer.invoke('v23:pty:' + route, body)
}
function listen<T>(route: string, listener: (value: T) => void) {
  const channel = 'v23:pty:' + route
  const receive = (_event: IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, receive)
  return () => ipcRenderer.removeListener(channel, receive)
}
export const terminalBridge: WorkspaceTerminalBridge = {
  agents: () => invoke('agents'),
  idle: () => invoke('idle'),
  saved: id => invoke('saved', id),
  keep: () => invoke('keep'),
  profile: () => invoke('profile'),
  setProfile: profile => invoke('set-profile', profile),
  sessions: () => invoke('sessions'),
  create: (target, size, launch) => invoke('create', { target, size, ...(launch ? { launch } : {}) }),
  attach: session => invoke('attach', { session }),
  detach: key => invoke('detach', key),
  input: (key, text) => invoke('input', { ...key, text }),
  resize: (key, size) => invoke('resize', { ...key, size }),
  ack: (key, seq) => invoke('ack', { ...key, seq }),
  rename: (session, title) => invoke('rename', { session, title }),
  close: session => invoke('close', { session }),
  frames: listener => listen('frame', listener),
  notices: listener => listen('notice', listener),
  changes: listener => listen('changes', listener),
}
