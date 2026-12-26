export type RememberScope='bot'|'workspace'|'user'|''
export type RememberWorkspace={workspaceId:string;workspaceRevision:string;projectIdentity:string}
/** No automatic substitution for explicitly selected project authority. */
export function refreshedScopeChoice(current:RememberScope,old:RememberWorkspace|undefined,next:RememberWorkspace|undefined):RememberScope{
  if(current!=='workspace')return current
  return old&&next&&old.workspaceId===next.workspaceId&&old.workspaceRevision===next.workspaceRevision&&old.projectIdentity===next.projectIdentity?'workspace':''
}
