# Daily summary (daemon)

The daemon reads yesterday's local calendar interval, from midnight inclusive to today's midnight exclusive. It does not subtract 24 hours, query Git's current working tree, invoke a provider, or transmit the result. No migration is needed.

- One entry per personal run, group discussion turn, or validated private task with activity in the interval. Use its typed target, not the displayed label, to navigate. Different worktrees and runs are not coalesced by filename.
- Personal entries use the recorded request (or chat title), activity status and currently pending, unexpired approvals. Private tasks use the stored delegation objective and the bound private session; unbound child sessions are never treated as personal history. Group entries do not include private task transcripts or raw replies.
- Only file writes with a specific path recorded in history are reported: a file-change event or a successful, matched Edit/Write/MultiEdit operation. Missing historical paths cannot be reconstructed. Outputs, arbitrary shell commands, reads and declined or failed edits are not evidence. Absolute paths must be inside the original workspace, and only relative labels are returned.
- No entries means no card. Dismissal is local and keyed by the displayed day, not the activity day. A stale card cannot dismiss today's summary.
- Frontend card, keyboard interactions and visual acceptance remain in the design queue (#262). This slice does not change existing screens.
