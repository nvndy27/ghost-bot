import { lstat, readlink, realpath } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { CliCatalog, CliId, WorkspaceRuntimeCatalog, type CliInstallation, unknownUsage } from '@ghost-bot/shared-types/cli-fixture'
import type { z } from 'zod'

const names = {
  codex: ['Codex CLI', 'codex'], claude: ['Claude Code', 'claude'], opencode: ['OpenCode', 'opencode'],
  gemini: ['Gemini CLI', 'gemini'], kimi: ['Kimi Code', 'kimi'], agy: ['Antigravity / agy', 'agy'],
} as const

/** This metadata scan never opens file contents, looks up a profile or invokes an executable. */
export async function discoverCli(roots: readonly string[] = ['/usr/local/bin', '/usr/bin']) {
  const directories = [...new Set(roots)].slice(0, 128)
  return CliCatalog.parse(await Promise.all(CliId.options.map(async id => {
    const [name, executable] = names[id]
    const candidates: z.infer<typeof CliInstallation>['candidates'] = []
    let doubtful = false
    for (const root of directories) {
      const location = join(root, executable)
      try {
        if (await realpath(root) !== root) { doubtful = true; continue }
        const item = await lstat(location)
        const canonical = item.isSymbolicLink() ? resolve(root, await readlink(location)) : location
        // Refuse even metadata reads at a canonical target outside the explicit binary search locations.
        if (!directories.includes(dirname(canonical))) { doubtful = true; continue }
        const stat = await lstat(canonical, { bigint: true })
        if (!stat.isFile() || !(stat.mode & 0o111n) || (stat.mode & 0o6022n) ||
            (stat.uid !== 0n && stat.uid !== BigInt(process.getuid?.() ?? -1))) { doubtful = true; continue }
        if (!candidates.some(item => item.canonical === canonical)) candidates.push({
          location, canonical, provenance: 'filesystem-metadata', device: String(stat.dev), inode: String(stat.ino),
          modifiedNs: String(stat.mtimeNs),
        })
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') doubtful = true }
    }
    const reference = id === 'codex' || id === 'opencode'
    return {
      id, name, installation: { state: candidates.length > 1 ? 'unverified' : candidates.length === 1
        ? 'installed' : doubtful ? 'unavailable' : 'not-installed', candidates },
      version: { value: null, provenance: 'unknown' }, authentication: 'unknown',
      interactive: reference ? 'fixture-stdio' : 'unsupported', structured: reference ? 'fixture' : 'unsupported',
      protocol: id === 'codex' ? 'codex-app-server' : id === 'opencode' ? 'acp-v1' : null,
      configuration: reference ? 'fixture-model-required' : 'unsupported',
      models: reference ? [{ id: 'fixture-' + id, provenance: 'fixture', availability: 'fixture-only' }] : [],
      modelsState: reference ? 'fixture' : 'unsupported', usage: unknownUsage,
      cancellation: reference ? 'fixture' : 'unsupported', recovery: 'local-metadata-only',
    }
  })))
}

/** Workspace receives installation metadata and capability states only. */
export async function discoverWorkspaceRuntimes(roots?: readonly string[]): Promise<WorkspaceRuntimeCatalog> {
  return WorkspaceRuntimeCatalog.parse((await discoverCli(roots)).map(cli => ({
    id: cli.id,
    name: cli.name,
    installation: cli.installation.state,
    installationProvenance: 'filesystem-metadata',
    version: 'unknown',
    authentication: 'unverified',
    models: cli.modelsState === 'unsupported' ? 'unsupported' : 'unavailable',
    usage: 'unknown',
    interactive: cli.interactive === 'unsupported' ? 'unsupported' : 'unavailable',
    structured: cli.structured === 'unsupported' ? 'unsupported' : 'unavailable',
  })))
}
