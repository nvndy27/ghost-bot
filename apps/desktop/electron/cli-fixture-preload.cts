import { contextBridge, ipcRenderer } from 'electron'
import type { CliFixtureBridge } from '@ghost-bot/shared-types/cli-fixture'

function invoke(route: string, body: unknown = {}) {
  return ipcRenderer.invoke('v24:cli:' + route, body)
}
const bridge: CliFixtureBridge = {
  catalog: () => invoke('catalog'),
  list: () => invoke('list'),
  create: config => invoke('create', config),
  read: input => invoke('read', input),
  submit: ref => invoke('submit', ref),
  input: input => invoke('input', input),
  cancel: ref => invoke('cancel', ref),
  close: ref => invoke('close', ref),
}
contextBridge.exposeInMainWorld('cliFixture', bridge)
