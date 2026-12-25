/** The picture behind a data: address, as a file. Decoded here: the page may not fetch data: addresses (CSP connect-src). */
export function shotFile(dataUrl: string, title?: string): File {
  const [head = '', body = ''] = dataUrl.split(',', 2)
  const type = /^data:(image\/[a-z]+);base64$/.exec(head)?.[1] ?? 'image/jpeg'
  const name = (title || 'browser').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'browser'
  return new File([Uint8Array.from(atob(body), char => char.charCodeAt(0))], `${name}-screenshot.${type === 'image/png' ? 'png' : 'jpg'}`, { type })
}
