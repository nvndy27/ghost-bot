import { contextBridge, ipcRenderer } from 'electron'
import type { OverlayBridge, OverlayView } from '@ghost-bot/shared-types/desktop-control'

const bridge: OverlayBridge = {
  onView: listener => {
    const receive = (_event: Electron.IpcRendererEvent, view: OverlayView | null) => listener(view)
    ipcRenderer.on('ghost:desktop-control:view', receive)
    return () => { ipcRenderer.removeListener('ghost:desktop-control:view', receive) }
  },
}
contextBridge.exposeInMainWorld('screenOverlay', bridge)
