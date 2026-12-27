import type { GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import { maskSecrets } from '@ghost-bot/shared-types/tool-result'

export type Handoff = { goal: string; done: string; blocked: string }
type Field = keyof Handoff
export function redactHandoff(text: string) {
  // Normalize formatting tricks first and withhold any credential-bearing line.
  // Keep ordinary text, never presume a masked key value was actually safe.
  const clean=text.normalize('NFKC').replace(/\p{Cf}/gu,'')
    .replace(/\b(?:pk_(?:live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,})\b/g,'[hidden]')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/gi,'[hidden credential URL]')
  let withheld=false
  return maskSecrets(clean).split('\n').map(line=>{
    if(withheld)return '[REDACTED possible credential continuation]'
    const folded=line.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d')
    const sensitive=/\b(?:password|passwd|passphrase|mat\s*khau|secret|(?:api|access|private)[ _-]*key|(?:access|refresh|auth)?[ _-]*token|basic\s+auth|bearer|credentials?|authorization)\b/i.exec(folded)
    if(!sensitive)return line
    withheld=true
    // Keep only a safe prefix where the redaction marker can be positioned unambiguously.
    const prefix=line.split(/[,;]\s*/)[0]??''
    return prefix.length < line.length && !/password|passwd|passphrase|mat|secret|key|token|auth|bearer|credential/i.test(prefix.normalize('NFD').replace(/\p{M}/gu,''))
      ? prefix+' [REDACTED sensitive line]' : '[REDACTED sensitive line]'
  }).join('\n').slice(0,6000)
}
/** The start and the end of the chat: messages are read from the oldest, 200 at a time. */
export async function readHandoffHistory(bridge:Pick<GhostBotBridge,'listMessages'>,sessionId:string) {
  const page={sessionId,limit:200,searchVisibleOnly:true},start=await bridge.listMessages(page)
  if(!start.hasMore)return start
  const end=await bridge.listMessages({...page,offset:Math.max(200,start.total-200)})
  return {...end,messages:[...start.messages,...end.messages]}
}
export function fallbackHandoff(messages: readonly {role:string;text:string}[]):Handoff {
  const asked=messages.filter(m=>m.role==='user').map(m=>m.text.trim()).filter(Boolean)
  const first=asked[0]??'',latest=asked.at(-1)??''
  // The latest request is the work at hand; the first says what the chat was for.
  const goal=latest===first?first:`${latest}\n\nFirst request: ${first}`
  // A past model's report is not evidence that files changed or work completed.
  return {goal:redactHandoff(goal),done:'',blocked:messages.length?'Review previous chat; completion not verified.':''}
}
export function mergeHandoff(current:Handoff,incoming:Handoff,dirty:ReadonlySet<Field>):Handoff {
  return Object.fromEntries((['goal','done','blocked'] as const).map(k=>[k,dirty.has(k)?current[k]:redactHandoff(incoming[k])])) as Handoff
}
export function verifiedFiles(changes: readonly {path:string}[]) {
  return [...new Set(changes.map(c=>c.path).filter(path=>new TextEncoder().encode(path).length<=512 && !/^[/~]|[\\:\p{Cc}\p{Bidi_Control}]/u.test(path)
    && !path.split('/').some(part=>!part||part.startsWith('.')||/^(?:id_(?:rsa|ed25519)|credentials?|secrets?|access_tokens?)(?:[._-]|$)|\.(?:pem|key|pfx|p12)$/i.test(part))
    && redactHandoff(path)===path))].slice(0,100)
}
export function handoffText(form:Handoff,files:readonly string[],sourceBranch:string,targetBranch:string) {
  const text=['Handoff', 'Goal: '+redactHandoff(form.goal), 'Done: '+(redactHandoff(form.done)||'Not recorded'),
    'Still blocked: '+(redactHandoff(form.blocked)||'Not recorded'), 'Git files (current snapshot, not attributed): '+(verifiedFiles(files.map(path=>({path}))).join(', ')||'Not available / none selected'),
    'Worktree branch: '+redactHandoff(sourceBranch)+' → '+redactHandoff(targetBranch)].join('\n\n')
  if(text.length>30000)throw new Error('Handoff draft exceeds the composer limit; select fewer files or shorten fields.')
  return text
}

export type GitHandoffSnapshot={branch:string;identity?:string;files:readonly string[]}
export function sameHandoffWorkspace(expected:GitHandoffSnapshot,actual:GitHandoffSnapshot,selected:readonly string[]=[]):boolean {
  return expected.branch===actual.branch && expected.identity===actual.identity && selected.every(path=>actual.files.includes(path))
}

export class HandoffCreateUncertain extends Error {
  constructor(){super('Recipient creation outcome unknown');this.name='HandoffCreateUncertain'}
}

/** Validate before an inactive create, always store its draft, and navigate only if its originating intent survived. */
export async function acceptHandoffDraft<T extends {id:string;agentId:string}>(ops:{current:()=>boolean;validateSource:()=>Promise<boolean>;create:()=>Promise<T>;recipientId:string;validateBeforeStore?:(session:T)=>Promise<boolean>;onInvalidated?:(session:T)=>void;store:(session:T)=>void;open:(session:T)=>Promise<void>}) {
  if(!ops.current()||!await ops.validateSource()||!ops.current())throw new Error('Chat unavailable')
  let created:T
  try{created=await ops.create()}catch{throw new HandoffCreateUncertain()}
  if(created.agentId!==ops.recipientId)throw new HandoffCreateUncertain()
  if(ops.validateBeforeStore&&!await ops.validateBeforeStore(created).catch(()=>false)){ops.onInvalidated?.(created);return false}
  ops.store(created)
  if(ops.current())await ops.open(created)
  return true
}

export type HandoffLink={sourceBotId:string;sourceSessionId:string;targetBotId:string;targetSessionId:string}
export function readHandoffLinks(value:unknown):HandoffLink[] {
  if(!Array.isArray(value))return []
  const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256&&!/\p{Cc}|\p{Cf}/u.test(v)
  return value.slice(-200).flatMap(entry=>{
    if(!entry||typeof entry!=='object')return []
    const {sourceBotId,sourceSessionId,targetBotId,targetSessionId}=entry
    return id(sourceBotId)&&id(sourceSessionId)&&id(targetBotId)&&id(targetSessionId)&&sourceBotId!==targetBotId&&sourceSessionId!==targetSessionId
      ? [{sourceBotId,sourceSessionId,targetBotId,targetSessionId}]:[]
  })
}
export function addHandoffLink(links:readonly HandoffLink[],link:HandoffLink) {
  return readHandoffLinks([...links.filter(existing=>existing.targetSessionId!==link.targetSessionId),link])
}
