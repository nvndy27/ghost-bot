import {randomUUID} from 'node:crypto'
import {DaemonError} from '../errors.ts'

/** Opaque native identity, not auth material. A permit is never a general runtime grant. */
export interface PlannerRouteBinding {
  runtimeId: string
  accountFingerprint: string
  modelId: string
  effort: string
  generation: number
  policyVersion: string
}
export interface PlannerReviewScope {
  ownerId: string
  teamId: string
  leadBotId: string
  goal: string
  teamRevision: string
  projectRevision: string
  eligibleWorkerDigest?:string
  route: PlannerRouteBinding
}

type Pending = { scope: string; ownerId: string; teamId: string; expires: number }
const stale = () => new DaemonError('PLANNER_CONSENT_STALE','Planner consent changed or expired. Review its reply estimate again.',{statusCode:409})
const stableScope=(scope:PlannerReviewScope)=>JSON.stringify([
  scope.ownerId,scope.teamId,scope.leadBotId,scope.goal,scope.teamRevision,scope.projectRevision,scope.eligibleWorkerDigest??null,
  scope.route.runtimeId,scope.route.accountFingerprint,scope.route.modelId,scope.route.effort,scope.route.generation,scope.route.policyVersion,
])

/** Memory-only, single-use consent to exactly one planner invocation. The caller
 * additionally rechecks the source and route just before native transport send. */
export class PlannerAdmission {
  private readonly pending = new Map<string,Pending>()
  private readonly now:()=>number
  constructor(now=Date.now){this.now=now}
  prepare(scope:PlannerReviewScope){
    for(const [id,entry] of this.pending)if(entry.expires<=this.now())this.pending.delete(id)
    if(this.pending.size>=64)throw new DaemonError('PLANNER_BUSY','Too many planner previews. Cancel an old preview.',{statusCode:429})
    const consentId=randomUUID()
    const expiresAt=this.now()+5*60_000
    this.pending.set(consentId,{scope:stableScope(scope),ownerId:scope.ownerId,teamId:scope.teamId,expires:expiresAt})
    return {consentId,expiresAt,estimatedReplies:1 as const,maxAttempts:1 as const}
  }
  /** Take the permit synchronously before any promise, including on mismatch. */
  consume(scope:PlannerReviewScope,consentId:string){
    const permit=this.pending.get(consentId)
    if(!permit || permit.ownerId!==scope.ownerId || permit.teamId!==scope.teamId)throw stale()
    this.pending.delete(consentId)
    if(permit.expires<=this.now()||permit.scope!==stableScope(scope))throw stale()
  }
  cancel(ownerId:string,teamId:string,consentId:string){
    const permit=this.pending.get(consentId)
    return Boolean(permit&&permit.ownerId===ownerId&&permit.teamId===teamId&&this.pending.delete(consentId))
  }
}
