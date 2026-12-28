import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { locateWindowsCli } from '../../packages/shared-types/windows-tools.ts'

export function findCli(cli: 'claude' | 'agy'): string {
  const folders = [join(homedir(), '.local', 'bin'), ...(process.env.PATH ?? '').split(delimiter).filter(isAbsolute)]
  const found = process.platform === 'win32' ? locateWindowsCli(cli === 'agy' ? 'antigravity' : cli, homedir())
    : folders.map(folder => join(folder, cli)).find(path => existsSync(path))
  if (!found) throw new Error(`${cli} is not installed on this computer.`)
  return found
}
