# apps/desktop

The Electron app: React renderer in `src/`, main process, preload scripts and terminal host in `electron/`, native Linux PTY helper in `native-pty/`, and build and packaging scripts in `scripts/`.

The renderer is sandboxed and reaches the [daemon](../daemon/README.md) only through typed IPC. Run it with `pnpm dev` from the repository root. See [architecture](../../docs/ARCHITECTURE.md) and [test plan](../../docs/TEST_PLAN.md).
