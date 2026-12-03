import './workspace-fixture-preload.cjs'
import { contextBridge, ipcRenderer } from 'electron'
import type { ActivityDemoBridge } from '@ghost-bot/shared-types/activity'

const bridge: ActivityDemoBridge = {
  reset: input => ipcRenderer.invoke('v26:activity-demo:reset', input),
  read: input => ipcRenderer.invoke('v26:activity-demo:read', input),
  next: input => ipcRenderer.invoke('v26:activity-demo:next', input),
}
contextBridge.exposeInMainWorld('ghostActivityDemo', bridge)
