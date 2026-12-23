# ADR 0007 · Electron and Linux platform for the v0.2 development branch

**Accepted implementation scope** — V2.1 platform preparation on `integration/v0.2-workspace`, starting at `bae63048978ea0188d784a4d53910f3fb31cd552`. Production merge and release remain HOLD. Independent package and native launch review remain open.

| Component | Production base | Frozen R&D.6 | V2.1 |
|---|---|---|---|
| Electron | 36.9.5 locked at `^36.3.2` | 45.5.0 | **45.5.0 exact** |
| Embedded Node / module ABI / Node-API | 22.19.0 / 135 / 10 | 24.22.3 / 150 / 10 | 24.22.3 / 150 / 10, measured from the binary |
| Chromium | 136.0.7103.177 | 156.0.8078.109 | 156.0.8078.109 |
| Embedded SQLite | 3.50.4 | Node 24 built-in SQLite | 3.54.1 via `node:sqlite`. Keep daemon ownership, existing migration ledger through 0014, WAL and foreign keys. |
| Build and packaging | Node >=24, pnpm 10.34.9, TypeScript 5.9.3, Vite 6.4.6 (esbuild transitive), Electron Builder 26.0.12 | Node 24, npm, esbuild, TypeScript 5.9.3, xterm 6.0.0/addon-fit 0.11.0 | Preserve production toolchain, compiler targets and lockfile ownership. No xterm or app native addon. |
| Process and IPC | Sandboxed renderer, isolated typed preload, sender/frame and navigation authorization, CSP, private token-authenticated daemon socket | Separate Main child for native PTY ownership, scoped launcher and checked Node-API v8 addon | Preserve existing application/daemon lifecycle, settings, routes and providers. Retain Core.2 approved command boundary. Probe Node-API v8 using an inert fixture. |

On 2026-11-29 the official release feed listed **45.5.0** as the latest stable, published 2026-11-24, and the official schedule listed Electron 45 support through 2027-04-27. Its exact runtime matches both the measured R&D.6 and the verified implementation binary. Pinning 36.9.5 would preserve the old ABI and leave the project beyond that major's support window. Waiting for a later pre-release would take an unsupported baseline. Revalidate the supported patch and security posture against the exact eventual release candidate. [Official release feed](https://releases.electronjs.org/releases.json) · [Electron 45.5.0](https://releases.electronjs.org/release/v45.5.0) · [Support schedule](https://releases.electronjs.org/schedule) · [Breaking changes](https://www.electronjs.org/docs/latest/breaking-changes)

Electron 45 uses the newer Wayland backend and WebContents contracts. Existing sandboxed preload, typed authorization, CSP and Browser isolation passed the source checks. Use the default platform hint for development packages and exercise Wayland explicitly in the verification harness. Keep `node22` as the existing JavaScript bundle target for compatibility. The compiled bundle runs under the newer embedded Node. No generic IPC, credentials, shell loader or PTY supervisor entry point was added.

## Development identity and data

The v0.2 branch uses the distinct Ghost Bot v0.2 Development application name and private Chromium userData/sessionData/logs and daemon home/config/data/cache. The normal development profile initializes a fresh SQLite file. Source regression fixtures may supply an explicit mock-only DB path inside their own private disposable temp root. The daemon child uses a fresh private Unix socket, lock and token per instance. The development launcher clears inherited environment except fixed display/session variables, starts its own D-Bus session, and uses mock runtime and unavailable secret store. Direct v0.2 app startup uses the same offline daemon policy. This development boundary preserves provider settings and offline adapter code, with actual account connection deferred. Existing v0.1 profiles are excluded. Development package ID, executable, RPM install paths and output directory are distinct.

## Native boundary

The accepted R&D.6 launcher depends on x86_64 Linux, Node-API v8, devpts, verified user-systemd scopes/cgroup v2, `openat2`, `statx` and guarded descriptor handling. The official Electron 45.5.0 header SHA-256 is `6b1293280e4edd9a106ca34e22ffeb1c5cadeee5b474c5ac8b180fbf20eac81d`. V2.1 builds two copies of a fixed Node-API v8 fixture and a harmless ELF helper, compares digests and tests loading/execution through Electron's run-as-Node fuse. Production artifacts carry the Electron runtime and the existing daemon/worker files outside ASAR. The native probe remains evidence-only. This demonstrates ABI and helper resource placement compatibility. PTY descriptor admission and installed target platform qualification remain later gates. [Official header checksums](https://electronjs.org/headers/v45.5.0/SHASUMS256.txt) · [Platform evidence](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.1-platform-compatibility.md)
