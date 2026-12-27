import type { ChatSearchHitDto, ChatSearchTitleDto } from '@ghost-bot/shared-types/ipc'
import { foldSearch } from './userText.ts'

export type SidebarHit = ChatSearchHitDto | ChatSearchTitleDto
export const isMessageHit = (row: SidebarHit): row is ChatSearchHitDto => 'messageId' in row
export const searchKey = (row: SidebarHit) => JSON.stringify([row.kind,row.sessionId ?? row.teamId,
  ...(isMessageHit(row) ? [row.messageId,row.replyIndex] : ['title'])])
export const searchTerms = (query: string) => [...new Set(foldSearch(query).match(/[\p{L}\p{N}]+/gu) ?? [])]
/** The query's words next to each other, in order; the last may still be typed. Empty when they only occur apart. */
export function phraseRanges(text: string, query: string) {
  const wanted = foldSearch(query).match(/[\p{L}\p{N}]+/gu) ?? [], out: [number,number][] = []
  if (wanted.length<2) return out
  const words = [...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].map(word=>({key:foldSearch(word[0]),from:word.index!,to:word.index!+word[0].length}))
  for (let i=0;i+wanted.length<=words.length && out.length<2048;i++) {
    if (wanted.every((want,n)=>n<wanted.length-1 ? words[i+n]!.key===want : words[i+n]!.key.startsWith(want))) out.push([words[i]!.from,words[i+wanted.length-1]!.to])
  }
  return out
}
export function wordRanges(text: string, terms: string[]) {
  const out: [number,number][] = []
  for (const word of text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    if (terms.some(t=>foldSearch(word[0]).startsWith(t))) out.push([word.index!, word.index! + word[0].length])
    if(out.length>=2048)break
  }
  return out
}
