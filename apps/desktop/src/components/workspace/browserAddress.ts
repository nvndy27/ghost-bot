/** Resolve a submitted address/search; Main still validates the resulting destination. */
export function browserAddress(value: string) {
  const address = value.trim()
  if (!address) return ''
  if (/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:[/?#]|$)/i.test(address)) return 'http://' + address
  // Never reinterpret explicit schemes or paths as a remote search query.
  if (/^[a-z][a-z\d+.-]*:/i.test(address) || /^[./\\~]/.test(address)) return address
  if (/^youtube$/i.test(address)) return 'https://www.youtube.com/'
  // Treat URL-like input as an address, including malformed or private hosts.
  // That way rejected credentials and destinations stay rejected, not searched.
  if (/[\p{Cc}]/u.test(address) || (!/\s/u.test(address) && /[./\\:@?#[\]]/.test(address))) return 'https://' + address
  const search = new URL('https://www.google.com/search')
  search.searchParams.set('q', address)
  return search.href
}
