# apps/daemon

The local background process that owns the SQLite database, chats and runs, provider runtimes, permission checks, project files, Git, memory, knowledge, MCP, teams and routines. Electron starts and supervises it, over a Unix socket on Linux and a named pipe on Windows.

It never listens on the network. See [architecture](../../docs/ARCHITECTURE.md), [security](../../docs/SECURITY.md) and [test plan](../../docs/TEST_PLAN.md).
