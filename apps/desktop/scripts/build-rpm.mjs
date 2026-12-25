import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const desktopDir = resolve(import.meta.dirname, '..')
const dailyReview = process.argv.includes('--native-daily-review')
const nativeReview = dailyReview || process.argv.includes('--native-review')
const artifactDirectory = dailyReview ? 'v02-native-daily-review'
  : nativeReview ? 'v02-native-review'
  : process.argv.includes('--activity-fixture') ? 'v26-activity'
  : process.argv.includes('--workspace-closeout') ? 'v25-closeout'
  : process.argv.includes('--workspace-fixture') ? 'v25-workspace'
  : process.argv.includes('--runtime-fixture') ? 'v24-fixture'
  : process.argv.includes('--terminal-fixture') ? 'v23-fixture' : 'v02-development'
const unpackedDir = join(desktopDir, 'release', artifactDirectory, 'linux-unpacked')
const iconPath = join(desktopDir, 'build', 'icon.svg')
// 0.x sorts below 1, so a review or fixture build never replaces the release RPM on upgrade.
const release = dailyReview ? '0.2' : artifactDirectory === 'v02-development' ? '1' : '0.1'
// The file name and the spec must agree, so both take it from the same place.
const { version } = JSON.parse(await readFile(join(desktopDir, 'package.json'), 'utf8'))
const rpmFile = `ghost-bot-v02-dev-${version}-${release}.x86_64.rpm`
const outRpmPath = join(desktopDir, 'release', artifactDirectory, rpmFile)
// Only the release RPM updates itself; review and fixture builds stay as installed.
const selfUpdating = artifactDirectory === 'v02-development'

const topdir = await mkdtemp(join(tmpdir(), 'ghost-bot-rpmbuild-'))
try {
  for (const sub of ['BUILD', 'RPMS', 'SOURCES', 'SPECS', 'SRPMS', 'BUILDROOT']) {
    await mkdir(join(topdir, sub), { recursive: true })
  }

  const stageDir = join(topdir, 'SOURCES', 'payload')
  await mkdir(join(stageDir, 'opt', 'GhostBotV02Development'), { recursive: true })
  await mkdir(join(stageDir, 'usr', 'bin'), { recursive: true })
  await mkdir(join(stageDir, 'usr', 'share', 'applications'), { recursive: true })
  await mkdir(join(stageDir, 'usr', 'share', 'icons', 'hicolor', 'scalable', 'apps'), {
    recursive: true,
  })

  const stagedApp = join(stageDir, 'opt', 'GhostBotV02Development')
  await cp(unpackedDir, stagedApp, { recursive: true })
  // Packaged resources become root-owned. The local build umask must not restrict traversal.
  for (const directory of [stagedApp, join(stagedApp, 'resources'), join(stagedApp, 'resources', 'native-pty')]) {
    await chmod(directory, 0o755)
  }
  if (selfUpdating) {
    // electron-updater installs an RPM update through dnf when this file says rpm; app-update.yml names its download folder.
    // The app points it at the release it found, so the URL here is only a default.
    await writeFile(join(stagedApp, 'resources', 'package-type'), 'rpm', { mode: 0o644 })
    await writeFile(join(stagedApp, 'resources', 'app-update.yml'), [
      'provider: generic',
      'url: https://github.com/nvndy27/ghost-bot/releases/latest/download',
      'updaterCacheDirName: ghost-bot-v02-dev-updater',
      '',
    ].join('\n'), { mode: 0o644 })
  }
  await cp(
    iconPath,
    join(stageDir, 'usr', 'share', 'icons', 'hicolor', 'scalable', 'apps', 'ghost-bot-v02-dev.svg'),
  )
  await writeFile(
    join(stageDir, 'usr', 'bin', 'ghost-bot-v02-dev'),
    '#!/usr/bin/sh\nexec /opt/GhostBotV02Development/ghost-bot-v02-dev "$@"\n',
    { mode: 0o755 },
  )
  await writeFile(
    join(stageDir, 'usr', 'share', 'applications', 'ghost-bot-v02-dev.desktop'),
    [
      '[Desktop Entry]',
      'Name=Ghost Bot v0.2 Development',
      'Comment=Local-first multi-agent AI desktop workspace',
      'Exec=/usr/bin/ghost-bot-v02-dev %U',
      'Terminal=false',
      'Type=Application',
      'Icon=ghost-bot-v02-dev',
      'Categories=Development;Utility;',
      'StartupWMClass=ghost-bot-v02-dev',
      '',
    ].join('\n'),
    'utf8',
  )

  const specPath = join(topdir, 'SPECS', 'ghost-bot.spec')
  const spec = [
    '%global _binary_payload w2.xzdio',
    '%global debug_package %{nil}',
    '%global __strip /bin/true',
    '%global __objdump /bin/true',
    'AutoReqProv: no',
    'Name: ghost-bot-v02-dev',
    `Version: ${version}`,
    `Release: ${release}`,
    'Summary: Ghost Bot local-first multi-agent desktop workspace',
    'License: MIT OR Apache-2.0',
    'BuildArch: x86_64',
    // AutoReqProv is off, so every host program the packaged app runs must be listed here.
    // bubblewrap: the Git, PDF and Computer Use sandboxes call /usr/bin/bwrap and refuse to run without it.
    // /usr/bin/node: the sandboxed Computer Use workers run on the host's node. A file path (not a package name)
    // because Fedora's nodejs and NodeSource's nodejs differ in name and epoch but both provide this file.
    'Requires: gtk3, nss, alsa-lib, libXScrnSaver, libXtst, bubblewrap, /usr/bin/node',
    // git-core is enough: it owns /usr/bin/git, git-upload-pack, git-receive-pack and git-remote-https, and every
    // git subcommand the app runs. util-linux owns /usr/bin/prlimit, which wraps every sandboxed Git/PDF process.
    'Requires: git-core, util-linux',
    // Optional features. Each one reports "unavailable" and stays closed when its program is missing.
    // poppler-utils: PDF preview. gh: Git push credentials. libsecret: secret-tool for the Secret Service store.
    // xdg-dbus-proxy: Antigravity workspace sandbox.
    'Recommends: poppler-utils, gh, libsecret, xdg-dbus-proxy',
    // Embedded terminals: bash is the default shell, systemd-run owns each session and sha256sum checks the shell.
    'Requires: bash, systemd, coreutils',
    ...(nativeReview ? ['Requires: fish'] : []),
    '',
    '%description',
    'Ghost Bot is a local-first multi-agent AI desktop workspace.',
    '',
    '%install',
    'rm -rf %{buildroot}',
    `cp -a "${stageDir}/." %{buildroot}/`,
    '',
    '%files',
    '%defattr(-,root,root,-)',
    '/opt/GhostBotV02Development',
    '/usr/bin/ghost-bot-v02-dev',
    '/usr/share/applications/ghost-bot-v02-dev.desktop',
    '/usr/share/icons/hicolor/scalable/apps/ghost-bot-v02-dev.svg',
    '',
  ].join('\n')
  await writeFile(specPath, spec, 'utf8')

  await execFileAsync('rpmbuild', ['-bb', '--define', `_topdir ${topdir}`, specPath], {
    timeout: 180_000,
    maxBuffer: 8 * 1024 * 1024,
  })

  const builtRpm = join(topdir, 'RPMS', 'x86_64', rpmFile)
  await cp(builtRpm, outRpmPath)
  process.stdout.write(`Built native RPM: ${outRpmPath}\n`)
  if (selfUpdating) {
    // Attach to the release beside the RPM: the app checks its download against this sha512.
    const sha512 = createHash('sha512').update(await readFile(outRpmPath)).digest('base64')
    const { size } = await stat(outRpmPath)
    const feed = join(desktopDir, 'release', artifactDirectory, 'latest-linux.yml')
    await writeFile(feed, [
      `version: ${version}`,
      'files:',
      `  - url: ${rpmFile}`,
      `    sha512: ${sha512}`,
      `    size: ${size}`,
      `path: ${rpmFile}`,
      `sha512: ${sha512}`,
      `releaseDate: '${new Date().toISOString()}'`,
      '',
    ].join('\n'), 'utf8')
    process.stdout.write(`Wrote update feed: ${feed}\n`)
  }
} finally {
  await rm(topdir, { recursive: true, force: true })
}
