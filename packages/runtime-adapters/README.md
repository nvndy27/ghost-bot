# Runtime adapter implementation slots

In scope: `codex/`, `claude/claude-plan-cli.ts` and `antigravity/`, plus `mock/` for offline tests. The other folders are kept but out of scope; see [Out of scope](../../docs/PROVIDER_MATRIX.md#out-of-scope). Native runtimes own their own loops; map to shared-types/runtime.ts. Explicit mock adapter for offline tests.
