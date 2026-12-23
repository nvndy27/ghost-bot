/** Says whether saved items reach a model now, and which switches are still off. */
export function SendStatus({ what, switches }: { what: 'notes' | 'document passages'; switches: [label: string, on: boolean][] }) {
  const off = switches.filter(([, on]) => !on).map(([label]) => `“${label}”`)
  return <p className="gb-muted" role="status" style={{ fontSize: '12px', margin: '4px 0 8px' }}>
    {off.length ? `No ${what} are sent. Still off: ${off.join(', ')}.` : `Matching ${what} are sent along with your messages.`}
    {' '}Codex, Claude and Antigravity bots can use them; other providers cannot yet.
  </p>
}
