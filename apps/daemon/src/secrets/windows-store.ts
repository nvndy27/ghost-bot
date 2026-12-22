import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { McpCredentialError } from '@ghost-bot/mcp'
import { validateSecretInput, type ProviderSecretCoordinate, type SecretCoordinate, type SecretStore, type SecretStoreStatus } from './store.ts'

/** Credentials encrypted by Windows (DPAPI) for this user account. Only the encrypted form is written to disk. */
export class WindowsSecretStore implements SecretStore {
  private readonly folder: string
  constructor(dataDir: string) { this.folder = join(dataDir, 'secrets') }

  getStatus(): SecretStoreStatus { return { available: true, locked: false, backend: 'windows-dpapi', reason: null } }

  private file(kind: string, ...parts: string[]) {
    return join(this.folder, createHash('sha256').update(JSON.stringify([kind, ...parts])).digest('hex'))
  }
  private mcp = (c: SecretCoordinate) => this.file('mcp', c.ownerId, c.serverId, c.refId)
  private provider = (c: ProviderSecretCoordinate) => this.file('provider', c.ownerId, c.providerId, c.accountRef)

  private dpapi(action: 'Protect' | 'Unprotect', data: Buffer): Buffer {
    // The value travels over stdin and stdout, never on a command line.
    const script = 'Add-Type -AssemblyName System.Security; ' +
      '$d = [Convert]::FromBase64String([Console]::In.ReadToEnd()); ' +
      `[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${action}($d, $null, 'CurrentUser')))`
    try {
      const shell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      const out = execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', script],
        { input: data.toString('base64'), timeout: 15_000, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
      return Buffer.from(out.toString('ascii'), 'base64')
    } catch { throw new McpCredentialError('Windows could not protect or read this credential') }
  }

  private write(file: string, value: string) {
    mkdirSync(this.folder, { recursive: true })
    const sealed = this.dpapi('Protect', Buffer.from(value))
    writeFileSync(file + '.new', sealed)
    renameSync(file + '.new', file)
  }
  private read(file: string) {
    if (!existsSync(file)) throw new McpCredentialError('The stored credential was not found')
    return this.dpapi('Unprotect', readFileSync(file)).toString()
  }
  private remove(file: string) {
    const found = existsSync(file)
    rmSync(file, { force: true })
    return found
  }

  store(coord: SecretCoordinate, label: string, value: string) { validateSecretInput(coord, label, value); this.write(this.mcp(coord), value) }
  replace(coord: SecretCoordinate, label: string, value: string) { this.store(coord, label, value) }
  resolve(coord: SecretCoordinate) { return this.read(this.mcp(coord)) }
  exists(coord: SecretCoordinate) { return existsSync(this.mcp(coord)) }
  delete(coord: SecretCoordinate) { return this.remove(this.mcp(coord)) }
  storeProviderSecret(coord: ProviderSecretCoordinate, label: string, value: string) {
    validateSecretInput({ ownerId: coord.ownerId, serverId: coord.providerId, refId: coord.accountRef }, label, value)
    this.write(this.provider(coord), value)
  }
  replaceProviderSecret(coord: ProviderSecretCoordinate, label: string, value: string) { this.storeProviderSecret(coord, label, value) }
  resolveProviderSecret(coord: ProviderSecretCoordinate) { return this.read(this.provider(coord)) }
  existsProviderSecret(coord: ProviderSecretCoordinate) { return existsSync(this.provider(coord)) }
  deleteProviderSecret(coord: ProviderSecretCoordinate) { return this.remove(this.provider(coord)) }
}
