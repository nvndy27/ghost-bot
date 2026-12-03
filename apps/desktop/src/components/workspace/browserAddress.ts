/** Supply a protocol for common address-bar shorthand; Electron Main still validates the destination. */
export function browserAddress(value: string) {
  const address = value.trim()
  if (/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:[/?#]|$)/i.test(address)) return 'http://' + address
  if (!address || /^[a-z][a-z\d+.-]*:/i.test(address) || address.startsWith('/')) return address
  return 'https://' + address
}
