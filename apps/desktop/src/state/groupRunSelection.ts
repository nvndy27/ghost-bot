// Recent run lists are bounded. An explicit selected run is never replaced by a different one on refresh.
export async function resolveGroupRunSelection(
  teamId:string, recent:Record<string,unknown>[], preferred:string|null|undefined,
  getExact:(id:string)=>Promise<Record<string,unknown>>,
):Promise<{runs:Record<string,unknown>[];chosenRunId:string|null}> {
  const runs=[...recent]
  if(preferred){
    const existing=runs.find(r=>r.id===preferred)
    if(existing){
      if(existing.teamId!==teamId)throw Error('Group run unavailable')
    }else{
      const exact=await getExact(preferred)
      if(exact.id!==preferred||exact.teamId!==teamId)throw Error('Group run unavailable')
      runs.push(exact)
    }
    return {runs,chosenRunId:preferred}
  }
  return {runs,chosenRunId:typeof runs[0]?.id==='string'?runs[0].id:null}
}

export interface GroupRunIntentToken { teamId:string;runId:string|null }
export class GroupRunIntent {
  private selected:GroupRunIntentToken|null=null
  select(teamId:string,runId:string|null) { return this.selected={teamId,runId} }
  capture() { return this.selected }
  clear() { this.selected=null }
  current(token:GroupRunIntentToken|null):token is GroupRunIntentToken { return Boolean(token&&token===this.selected) }
  matches(token:GroupRunIntentToken|null,teamId:string,runId:string|null) {
    return this.current(token)&&token.teamId===teamId&&token.runId===runId
  }
  resolve(token:GroupRunIntentToken,runId:string|null) {
    if(!this.current(token))return false
    token.runId=runId
    return true
  }
}
