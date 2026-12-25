import type { ChatSearchHitDto, ChatSearchTitleDto } from '@ghost-bot/shared-types/ipc'
import { foldSearch } from './userText.ts'

export type SidebarHit = ChatSearchHitDto | ChatSearchTitleDto
export const isMessageHit = (row: SidebarHit): row is ChatSearchHitDto => 'messageId' in row
export const searchKey = (row: SidebarHit) => JSON.stringify([row.kind,row.sessionId ?? row.teamId,
  ...(isMessageHit(row) ? [row.messageId,row.replyIndex] : ['title'])])
export const searchTerms = (query: string) => [...new Set(foldSearch(query).match(/[\p{L}\p{N}]+/gu) ?? [])]
export function wordRanges(text: string, terms: string[]) {
  const out: [number,number][] = []
  for (const word of text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    if (terms.some(t=>foldSearch(word[0]).startsWith(t))) out.push([word.index!, word.index! + word[0].length])
    if(out.length>=2048)break
  }
  return out
}
