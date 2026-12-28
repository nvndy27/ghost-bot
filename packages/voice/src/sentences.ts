const LONGEST = 220
/** A dot after one of these does not end a sentence. */
const SHORT = /(?:^|[\s(])(?:mr|mrs|ms|dr|vs|etc|e\.g|i\.e|no|tp|ts|ths|gs|vd|tr|q|p|v\.v|st)\.$/i

/** Markdown read aloud is noise: links become their words, marks go, and code stays in the chat. */
export function speakable(text: string): string {
  return text
    .replace(/!\[([^[\]]*)\]\([^()]*\)/g, '$1')
    .replace(/\[([^[\]]+)\]\([^()]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, '')
    .replace(/\|/g, ', ')
    .replace(/(\*\*|__|\*|~~)(?=\S)(.{1,300}?)(?<=\S)\1/g, '$2')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
}

/** Cuts an answer that is still being written into sentences, so the first is heard before the last is written. */
export class SentenceCutter {
  private rest = ''
  private inCode = false

  push(piece: string): string[] {
    this.rest += piece
    return this.cut(false)
  }

  /** The answer is over: whatever is left is the last sentence. */
  end(): string[] {
    const out = this.cut(true)
    this.rest = ''
    this.inCode = false
    return out
  }

  private cut(last: boolean): string[] {
    const out: string[] = []
    const add = (text: string) => { const said = speakable(text); if (/[\p{L}\p{N}]/u.test(said)) out.push(said) }
    for (;;) {
      if (this.inCode) {
        const close = this.rest.indexOf('```')
        if (close < 0) { this.rest = last ? '' : this.rest.slice(-2); return out }
        this.rest = this.rest.slice(close + 3)
        this.inCode = false
      }
      const fence = this.rest.indexOf('```')
      const open = fence < 0 ? this.rest : this.rest.slice(0, fence)
      const at = this.boundary(open)
      if (at > 0) { add(open.slice(0, at)); this.rest = this.rest.slice(at); continue }
      if (fence >= 0) { add(open); this.rest = this.rest.slice(fence + 3); this.inCode = true; continue }
      if (last) { add(open); this.rest = '' }
      return out
    }
  }

  private boundary(text: string): number {
    // A mark counts once something follows it: "3." may still become "3.5".
    for (const match of text.matchAll(/[.!?…]+["'”’)\]*_]*(?=\s)|\n/g)) {
      const end = match.index + match[0].length
      const before = text.slice(0, end)
      if (match[0] === '.' && (SHORT.test(before) || /(?:^|\n)\s*\d+\.$/.test(before))) continue
      if (before.trim()) return end
    }
    if (text.length <= LONGEST) return 0
    const comma = Math.max(text.lastIndexOf(', ', LONGEST), text.lastIndexOf('; ', LONGEST), text.lastIndexOf(': ', LONGEST))
    return comma > 40 ? comma + 1 : Math.max(text.lastIndexOf(' ', LONGEST), 0) || LONGEST
  }
}
