import { DaemonError } from '../errors.ts'
const start='<!-- ghost-bot rules: start -->',end='<!-- ghost-bot rules: end -->'
const invalid=()=>new DaemonError('RULES_INVALID','Managed rule markers are malformed or duplicated.',{statusCode:409})
export const rulesFiles=['AGENTS.md','CLAUDE.md'] as const
export function planSharedRules(agents:string|null,claude:string|null,rules:string) {
  if (/ghost-bot rules: (?:start|end)/i.test(rules) || /\0/.test(rules)) throw invalid()
  return [agents,claude].map((before,i)=>{
    const text=before??'', lines=[...text.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/g)].filter(m=>m[0].length)
    const marks=lines.filter(m=>/ghost-bot rules: (?:start|end)/i.test(m[0]))
    const eol=text.match(/\r\n|\r|\n/)?.[0]??'\n'
    const body=rules.replace(/\r\n|\r|\n/g,eol)
    const block=start+eol+(body?body+eol:'')+end+eol
    const line=(m:RegExpMatchArray)=>m[0].replace(/^\uFEFF/,'').replace(/\r\n$|[\r\n]$/,'')
    let after:string
    if(marks.length){
      if(marks.length!==2||line(marks[0]!)!==start||line(marks[1]!)!==end)throw invalid()
      // Keep both original marker lines and all bytes outside them, even mixed EOL and BOM.
      const from=marks[0]!.index!+marks[0]![0].length,to=marks[1]!.index!
      after=text.slice(0,from)+(body?body+eol:'')+text.slice(to)
    }else if(i===1&&/^(?:(?:#[^\r\n]*[\r\n]+)\s*)?(?:@AGENTS\.md|(?:read|see|follow|use)\s+`?AGENTS\.md`?(?: in full)?(?:; it is the canonical project rulebook)?\.?)\s*$/i.test(text.replace(/^\uFEFF/,'')))after=text
    else after=text+(text&&!/[\r\n]$/.test(text)?eol:'')+block
    return {file:rulesFiles[i]!,before,after}
  })
}
