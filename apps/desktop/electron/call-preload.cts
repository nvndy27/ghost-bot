import { contextBridge, ipcRenderer } from 'electron'
import type { CallBridge } from '@ghost-bot/shared-types/call'

const on = <T,>(channel: string, listener: (value: T) => void) => {
  const receive = (_event: Electron.IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, receive)
  return () => { ipcRenderer.removeListener(channel, receive) }
}
const CALL = 'ghost:call:', SPEECH = 'ghost:speech:', COMPUTER = 'ghost:desktop-control:'
const bridge: CallBridge = {
  onCall: listener => { void ipcRenderer.invoke(CALL + 'bot').then(listener, () => {}); return on(CALL + 'call', listener) },
  onOrder: listener => on(CALL + 'order', listener),
  models: provider => ipcRenderer.invoke(CALL + 'models', provider),
  pickModel: model => ipcRenderer.invoke(CALL + 'pick-model', model),
  speech: {
    onView: listener => { void ipcRenderer.invoke(SPEECH + 'view').then(listener, () => {}); return on(SPEECH + 'changed', listener) },
    choose: choice => ipcRenderer.invoke(SPEECH + 'choose', choice),
    cancel: pack => ipcRenderer.invoke(SPEECH + 'cancel', pack),
    remove: pack => ipcRenderer.invoke(SPEECH + 'remove', pack),
    preview: voice => ipcRenderer.invoke(SPEECH + 'preview', voice),
  },
  computer: {
    command: input => ipcRenderer.invoke(COMPUTER + 'command', input),
    onSession: listener => { void ipcRenderer.invoke(COMPUTER + 'session').then(listener, () => {}); return on(COMPUTER + 'changed', listener) },
    onPointer: listener => on(COMPUTER + 'pointer', listener),
  },
  connect: () => ipcRenderer.invoke(CALL + 'connect'),
  hear: pcm => ipcRenderer.send(CALL + 'hear', pcm),
  forget: () => ipcRenderer.send(CALL + 'forget'),
  speak: (id, text) => ipcRenderer.send(CALL + 'speak', { id, text }),
  hush: () => ipcRenderer.send(CALL + 'hush'),
  onSound: listener => on(CALL + 'sound', listener),
  ask: input => ipcRenderer.invoke(CALL + 'ask', input),
  note: input => ipcRenderer.send(CALL + 'note', input),
  stopAnswer: () => ipcRenderer.invoke(CALL + 'stop-answer'),
  onAnswer: listener => on(CALL + 'answer', listener),
  show: state => ipcRenderer.send(CALL + 'show', state),
  over: () => ipcRenderer.send(CALL + 'over'),
  close: () => ipcRenderer.send(CALL + 'close'),
  resize: size => ipcRenderer.send(CALL + 'resize', size),
  openGhostBot: botId => ipcRenderer.send(CALL + 'open-ghost-bot', botId),
  openMicrophoneSettings: () => ipcRenderer.send(CALL + 'microphone-settings'),
}
contextBridge.exposeInMainWorld('voiceCall', bridge)
