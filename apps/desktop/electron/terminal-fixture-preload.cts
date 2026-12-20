import { contextBridge } from 'electron'
import type { FixtureTerminalBridge } from '@ghost-bot/shared-types/terminal-fixture'
import { invoke, terminalBridge } from './terminal-bridge.cjs'

const bridge: FixtureTerminalBridge = {
  ...terminalBridge,
  targets: () => invoke('targets'),
  trust: target => invoke('trust', target),
  revoke: target => invoke('revoke', target),
}
contextBridge.exposeInMainWorld('terminalFixture', bridge)
