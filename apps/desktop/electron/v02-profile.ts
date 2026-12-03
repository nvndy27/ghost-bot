import { mkdirSync, lstatSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'
import { app } from 'electron'

function privateDirectory(path: string): string {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const info = lstatSync(path)
  const unsafePosix = process.platform !== 'win32' &&
    (info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0)
  if (!info.isDirectory() || info.isSymbolicLink() || unsafePosix || realpathSync(path) !== path) {
    throw new Error('v0.2 development profile requires an owned private directory')
  }
  return path
}

function fixtureDirectory(): string | undefined {
  // Existing offline Electron harnesses pass an already-created fixture database directory.
  const path = process.env.GHOST_BOT_DATA_DIR
  if (process.env.GHOST_BOT_RUNTIME_MODE !== 'mock' || !path) return undefined
  const temp = realpathSync(tmpdir())
  const location = relative(temp, path)
  if (!isAbsolute(path) || !location || location === '..' || location.startsWith('../') || isAbsolute(location)) {
    throw new Error('v0.2 mock database must use a disposable directory')
  }
  // Some existing fixtures create the database folder with the ordinary umask.
  // The enclosing mkdtemp root supplies isolation before SQLite is opened.
  const fixtureRoot = join(temp, location.split(sep)[0]!)
  const info = lstatSync(path)
  const rootInfo = lstatSync(fixtureRoot)
  if (!info.isDirectory() || info.uid !== process.getuid?.() || realpathSync(path) !== path ||
      !rootInfo.isDirectory() || rootInfo.uid !== info.uid || (rootInfo.mode & 0o077) !== 0) {
    throw new Error('v0.2 mock database directory is invalid')
  }
  return path
}

export function configureV02Profile(windowsSmokeRoot?: string, windowsCodexReview = false) {
  // Windows uses the ACL of the OS per-user appData directory; POSIX chmod/getuid
  // do not represent permissions there. No supplied Linux fixture path is admitted.
  const fixture = process.platform === 'win32' ? undefined : fixtureDirectory()
  const root = windowsSmokeRoot ? privateDirectory(realpathSync(windowsSmokeRoot)) : (() => {
    const appData = app.getPath('appData')
    mkdirSync(appData, { recursive: true, mode: 0o700 })
    const canonical = realpathSync(appData)
    if (process.platform === 'win32' && !/^[a-z]:\\/i.test(canonical)) {
      throw new Error('Windows offline preview requires a local per-user application profile')
    }
    const base = process.platform === 'win32'
      ? (windowsCodexReview ? 'ghost-bot-v02-win-codex-review' : 'ghost-bot-v02-win-preview') : 'ghost-bot-v02-dev'
    return privateDirectory(fixture ? join(fixture, 'v02-profile') : join(canonical, base))
  })()
  const electron = privateDirectory(join(root, 'electron'))
  const logs = privateDirectory(join(root, 'logs'))
  app.setName(windowsCodexReview ? 'Ghost Bot Codex Review' : 'Ghost Bot v0.2 Development')
  app.setPath('userData', electron)
  app.setPath('sessionData', electron)
  app.setAppLogsPath(logs)
  return {
    home: privateDirectory(join(root, 'home')),
    config: privateDirectory(join(root, 'config')),
    data: fixture ?? privateDirectory(join(root, 'data')),
    cache: privateDirectory(join(root, 'cache')),
  }
}
