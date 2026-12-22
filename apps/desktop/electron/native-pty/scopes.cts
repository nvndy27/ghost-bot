import { execFile } from 'node:child_process';
import { readFile, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Cleanup, Identity, Scope } from './protocol.cjs';

const invoke = promisify(execFile);
export const unitFor = (session: string) => 'ghost-v23-' + session + '.scope';
export const delay = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

export async function identity(path: string): Promise<Identity> {
  const entry = await stat(path, { bigint: true });
  return { dev: entry.dev.toString(), ino: entry.ino.toString() };
}

// A Windows program inherits its whole environment, so drop what is Ghost Bot's instead of listing what is not.
const windowsEnv = (): NodeJS.ProcessEnv => Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^(?:GHOST_|ELECTRON_|NODE_OPTIONS$)/i.test(name)));

export function managerEnv(): NodeJS.ProcessEnv {
  if (process.platform === 'win32') return windowsEnv();
  const runtime = process.env.XDG_RUNTIME_DIR;
  return {
    PATH: '/usr/bin:/bin', LANG: 'C.UTF-8',
    XDG_RUNTIME_DIR: runtime,
    DBUS_SESSION_BUS_ADDRESS: runtime && 'unix:path=' + join(runtime, 'bus'),
  };
}

// Same names as `desktop` in native-pty/launch.c, which filters again before starting the shell.
const desktopNames = ['DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'XDG_CONFIG_HOME',
  'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_DATA_DIRS', 'XDG_CONFIG_DIRS', 'SSH_AUTH_SOCK', 'LANG', 'LC_ALL',
  'LC_CTYPE', 'USER', 'LOGNAME'];

/** The person's own desktop session, for shells they run themselves. Never includes Ghost Bot's settings or tokens. */
export function userEnv(): NodeJS.ProcessEnv {
  const env = managerEnv();
  if (process.platform === 'win32') return env;
  for (const name of desktopNames) if (process.env[name]) env[name] = process.env[name];
  return env;
}

function systemctl(args: string[], timeout = 1800) {
  return invoke('/usr/bin/systemctl', ['--user', ...args], { env: managerEnv(), timeout, maxBuffer: 4096 });
}

export async function scopeFor(unit: string): Promise<Scope | undefined> {
  if (!/^ghost-v23-[0-9a-f]{32}\.scope$/.test(unit)) throw Error('invalid unit');
  // Windows shells belong to the supervisor, and their pseudoconsoles close when it ends.
  if (process.platform === 'win32') return;
  try {
    const { stdout } = await systemctl(['show', '-p', 'ControlGroup', '--value', unit]);
    const group = stdout.trim();
    if (!group.startsWith('/user.slice/') || group.includes('..') || !group.endsWith('/' + unit)) return;
    const st = await stat('/sys/fs/cgroup' + group, { bigint: true });
    if (!st.isDirectory()) return;
    return { unit, group, dev: String(st.dev), ino: String(st.ino) };
  } catch { return; }
}

export async function populated(scope: Scope): Promise<boolean | undefined> {
  try {
    const st = await stat('/sys/fs/cgroup' + scope.group, { bigint: true });
    if (String(st.dev) !== scope.dev || String(st.ino) !== scope.ino) return undefined;
    const events = await readFile('/sys/fs/cgroup' + scope.group + '/cgroup.events', 'utf8');
    return !/^populated 0$/m.test(events);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      // Removal is proof only while the expected cgroup v2 filesystem is observable.
      const mount = await statfs('/sys/fs/cgroup').catch(() => undefined);
      if (mount?.type === 0x63677270) return false;
    }
    return undefined;
  }
}

export async function stopScope(scope: Scope): Promise<Cleanup> {
  const owns = async () => {
    const current = await scopeFor(scope.unit);
    return current?.group === scope.group && current.dev === scope.dev && current.ino === scope.ino;
  };
  if (await populated(scope) === false) return 'confirmed';
  if (!await owns()) return 'uncertain';
  try {
    await systemctl(['stop', scope.unit], 2800);
  } catch {
    // A stopped transient scope can have already been unloaded.
    if (await populated(scope) !== false && await owns()) {
      await systemctl(['kill', '--kill-whom=all', '--signal=KILL', scope.unit], 1000).catch(() => {});
    }
  }
  for (let attempt = 0; attempt < 12; attempt++) {
    if (await populated(scope) === false) return 'confirmed';
    await delay(25);
  }
  return 'uncertain';
}
