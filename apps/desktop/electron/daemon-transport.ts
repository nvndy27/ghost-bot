/** Accept only the ephemeral IPv4 loopback endpoint emitted by the owned child. */
export function parseWindowsDaemonReady(address: string): number | undefined {
  const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})(?![\s\S])/.exec(address)
  if (!match) return undefined
  const port = Number(match[1])
  return port <= 65_535 ? port : undefined
}
