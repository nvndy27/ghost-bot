import type {GhostBotBridge,ResetResumeInput,ResetResumeStatus} from '@ghost-bot/shared-types/ipc'

/** Serialize mutations per exact session even if the card unmounts while an
 * earlier arm is pending. A later draft edit always reaches native Cancel
 * after that arm, never accidentally re-arms another session. */
const tails=new Map<string,Promise<unknown>>()
export function resetResumeRequest(bridge:Pick<GhostBotBridge,'resetResume'>,input:ResetResumeInput):Promise<ResetResumeStatus>{
  const prior=tails.get(input.sessionId)??Promise.resolve()
  const result=prior.then(()=>bridge.resetResume(input))
  const tail=result.catch(()=>undefined)
  tails.set(input.sessionId,tail)
  void tail.finally(()=>{if(tails.get(input.sessionId)===tail)tails.delete(input.sessionId)})
  return result
}
export function cancelResetForSession(sessionId:string|null|undefined){
  const bridge=window.ghostBot
  if(sessionId&&bridge?.resetResume)void resetResumeRequest(bridge,{sessionId,action:'cancel'}).catch(()=>{})
}
