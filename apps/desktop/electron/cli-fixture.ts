import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { CliCatalog, CliSession, CliSessionRef, FixtureCreate, FixtureInput, FixtureRead, FixtureSnapshot } from '@ghost-bot/shared-types/cli-fixture'

export function createCliFixtureRoot() {
  if (process.platform !== 'linux' || !process.getuid?.()) throw new Error('CLI fixture requires unprivileged Linux')
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'ghost-v24-'))
  mkdirSync(join(root, 'state'), { mode: 0o700 })
  return root
}

type Query = <T>(path: string, schema: z.ZodType<T>, options: { method: 'POST'; body: unknown }) => Promise<T>

export function registerCliFixture(query: Query, sender: (event: IpcMainInvokeEvent) => boolean, epoch: () => number,
  allowAction: () => boolean) {
  function register<I, O>(action: string, input: z.ZodType<I>, output: z.ZodType<O>, write = false) {
    ipcMain.handle('v24:cli:' + action, async (event, raw) => {
      if (!sender(event) || (write && !allowAction())) throw new Error('CLI fixture request unauthorized')
      const before = epoch()
      const value = await query('/cli-fixture/' + action, output, { method: 'POST', body: input.parse(raw) })
      if (epoch() !== before || !sender(event)) throw new Error('CLI fixture request stale')
      return value
    })
  }
  register('catalog', z.strictObject({}), CliCatalog)
  register('list', z.strictObject({}), z.array(CliSession).max(16))
  register('create', FixtureCreate, CliSession, true)
  register('read', FixtureRead, FixtureSnapshot)
  register('submit', CliSessionRef, z.null(), true)
  register('input', FixtureInput, z.null(), true)
  register('cancel', CliSessionRef, z.boolean(), true)
  register('close', CliSessionRef, z.null(), true)
}
