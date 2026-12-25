import type { GhostBotBridge,WorkspaceContextIpcResponse } from '@ghost-bot/shared-types/ipc'
import { verifiedFiles } from './handoff.ts'

export type Git = {branch:string;files:string[];available:boolean;identity?:string}
export const unavailableGit:Git={branch:'Unknown',files:[],available:false}
const linkedUnsupported='Git worktrees and redirected metadata are unavailable.'
const busyMessages=['Another Git inspection is active. Try again shortly.','Project inspection is busy. Try again shortly.']
function valid(context:WorkspaceContextIpcResponse,botId:string) {
  return context.authorized&&context.ownerKind==='bot'&&context.ownerId===botId&&Boolean(context.workspaceId&&context.authGeneration&&context.canonicalRoot)
}
function sameScope(a:WorkspaceContextIpcResponse,b:WorkspaceContextIpcResponse,botId:string) {
  return valid(b,botId)&&a.workspaceId===b.workspaceId&&a.authGeneration===b.authGeneration&&a.canonicalRoot===b.canonicalRoot
}
async function readWithBusyRetry<T>(read:()=>Promise<T>,signal?:AbortSignal):Promise<T> {
  for(const delay of [150,400,900,undefined]){
    signal?.throwIfAborted()
    try{return await read()}catch(error){
      if(delay===undefined||signal?.aborted||!(error instanceof Error)||!busyMessages.some(message=>error.message.includes(message)))throw error
      await new Promise<void>(resolve=>setTimeout(resolve,delay))
    }
  }
  throw Error('Git inspection unavailable')
}

/** The ordinary bot Git service refuses .git pointers. A separately registered, pinned
 * checkout may supply only its own branch identity. This is not permission to read paths
 * from that worktree; file names remain unavailable without native status evidence. */
export async function gitFor(bridge:GhostBotBridge,botId:string,signal?:AbortSignal):Promise<Git> {
  return readWithBusyRetry(async()=>{
    const context=await bridge.resolveWorkspaceContext({botId})
    if(!valid(context,botId))return unavailableGit
    signal?.throwIfAborted()
    const scope={botId,workspaceId:context.workspaceId!,authGeneration:context.authGeneration!,operationId:crypto.randomUUID()}
    const response=await bridge.inspectWorkspaceGit({...scope,kind:'status'})
    const {result}=response
    if(response.botId!==scope.botId||response.workspaceId!==scope.workspaceId||response.authGeneration!==scope.authGeneration||response.operationId!==scope.operationId)return unavailableGit
    const identity=scope.workspaceId+':'+scope.authGeneration
    if(result.kind==='status')return {branch:result.branch??'Detached HEAD',files:verifiedFiles([...result.staged,...result.unstaged,...result.untracked]),available:!result.truncated,identity}
    if(result.kind!=='unavailable'||result.reason!==linkedUnsupported)return unavailableGit
    const projects=await bridge.listProjects()
    const matches=projects.projects.filter(project=>project.path===context.canonicalRoot&&project.availability==='available')
    if(matches.length!==1)return unavailableGit
    const {projectId}=matches[0]!
    const inventory=await bridge.listProjectWorktrees(projectId)
    if(inventory.kind!=='git')return unavailableGit
    const entries=inventory.worktrees.filter(tree=>tree.kind==='linked'&&tree.projectId===projectId&&tree.path===context.canonicalRoot&&tree.worktreeId===inventory.worktreeId&&tree.availability==='available')
    if(entries.length!==1)return unavailableGit
    const tree=entries[0]!
    if(!tree.branch&&!tree.detached)return unavailableGit
    const fresh=await bridge.resolveWorkspaceContext({botId})
    signal?.throwIfAborted()
    if(!sameScope(context,fresh,botId))return unavailableGit
    return {branch:tree.branch??'Detached HEAD',files:[],available:false,identity:identity+':registry:'+projectId+':'+inventory.repositoryId+':'+tree.worktreeId}
  },signal)
}
