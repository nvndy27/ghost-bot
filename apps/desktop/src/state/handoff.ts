import { maskSecrets } from '@ghost-bot/shared-types/tool-result'

export type Handoff = { goal: string; done: string; blocked: string }
type Field = keyof Handoff
export function redactHandoff(text: string) {
  // Normalize formatting tricks first and withhold any credential-bearing line.
  // Keep ordinary text, never presume a masked key value was actually safe.
  const clean=text.normalize('NFKC').replace(/\p{Cf}/gu,'')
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
export function fallbackHandoff(messages: readonly {role:string;text:string}[]):Handoff {
  const goal=messages.find(m=>m.role==='user')?.text.trim()??''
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
