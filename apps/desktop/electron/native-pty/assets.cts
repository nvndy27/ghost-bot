import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';

export const nativeAssets = ['launch', 'pty-linux.node', 'supervisor.cjs', 'protocol.cjs', 'pty.cjs', 'scopes.cjs'] as const;

const windows = process.platform === 'win32';
export const windowsAssets = ['supervisor.cjs', 'protocol.cjs', 'pty-windows.cjs', 'scopes.cjs'] as const;

export function verifyNativeAssets(resources: string, manifestPath: string) {
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  // The Windows list also names every node-pty file, as the build wrote it into the app.
  const names: readonly string[] = windows ? Object.keys(manifest as object) : nativeAssets;
  if (!manifest || typeof manifest !== 'object' || Object.keys(manifest).length !== names.length ||
      (windows && !windowsAssets.every(name => names.includes(name)))) {
    throw Error('Native terminal asset manifest is invalid');
  }
  const trustedOwner = (uid: number | bigint) => windows || Number(uid) === 0 || Number(uid) === process.getuid?.();
  const directory = lstatSync(resources);
  if (!directory.isDirectory() || !trustedOwner(directory.uid) || (!windows && (directory.mode & 0o022))) {
    throw Error('Native terminal asset directory is untrusted');
  }
  for (const name of names) {
    const expected = (manifest as Record<string, unknown>)[name];
    if (windows && lstatSync(join(resources, name)).isSymbolicLink()) throw Error('Native terminal asset is a link: ' + name);
    const fd = openSync(join(resources, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const before = fstatSync(fd, { bigint: true });
      if (!before.isFile() || !trustedOwner(before.uid) || before.size < 1n || before.size > 4n * 1024n * 1024n ||
          (!windows && (before.mode & 0o6022n)) || (name === 'launch' && !(before.mode & 0o111n))) {
        throw Error('Native terminal asset metadata is untrusted: ' + name);
      }
      const bytes = Buffer.alloc(Number(before.size));
      // Read only the size just checked. A subsequent metadata check fences changes during verification.
      for (let offset = 0; offset < bytes.length;) {
        const count = readSync(fd, bytes, offset, bytes.length - offset, offset);
        if (!count) throw Error('Native terminal asset was truncated: ' + name);
        offset += count;
      }
      const after = fstatSync(fd, { bigint: true });
      if (typeof expected !== 'string' || before.ctimeNs !== after.ctimeNs || before.size !== after.size ||
          createHash('sha256').update(bytes).digest('hex') !== expected) {
        throw Error('Native terminal asset digest mismatch: ' + name);
      }
    } finally {
      closeSync(fd);
    }
  }
}
