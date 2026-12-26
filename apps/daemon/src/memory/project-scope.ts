import { closeSync,constants,fstatSync,openSync,readFileSync,readlinkSync,realpathSync,statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import type { DatabaseHandle } from '../db/client.ts'
import { readDirectoryIdentity,sameDirectory,type DirectoryIdentity } from '../projects/directory.ts'
import { deriveWorkspaceId } from './service.ts'

export type ProjectScope = DirectoryIdentity & {projectId:string;path:string;generation:string;workspaceId:string;workspaceRevision:string}
export function readRegisteredMemoryScope(db:DatabaseHandle,projectId:string|null,workspacePath:string):ProjectScope|undefined {
    if(!projectId)return
    const row=db.sqlite.prepare('SELECT id AS projectId,path,generation,device,inode,mount,birth,mountEpoch FROM workspace_projects WHERE id=?').get(projectId) as (DirectoryIdentity&{projectId:string;path:string;generation:string})|undefined
    if(!row||row.path!==workspacePath)return
    try{
      if(realpathSync(workspacePath)!==row.path)return
      const stat=statSync(row.path,{bigint:true})
      if(!stat.isDirectory()||String(stat.dev)!==row.device||String(stat.ino)!==row.inode||String(stat.birthtimeNs)!==row.birth)return
      // The final SQLite admission is synchronous. Re-prove native mount
      // identity too, not only the inode/path (a bind remount can keep both).
      if(process.platform==='linux'){
        const fd=openSync(row.path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW)
        try{
          const pinned=fstatSync(fd,{bigint:true})
          const mount=/^mnt_id:\s+(\d+)$/m.exec(readFileSync('/proc/self/fdinfo/'+fd,'utf8'))?.[1]
          const epoch=readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim()+':'+statSync('/proc/self/ns/mnt',{bigint:true}).ino
          if(!pinned.isDirectory()||String(pinned.dev)!==row.device||String(pinned.ino)!==row.inode||String(pinned.birthtimeNs)!==row.birth||
            mount!==row.mount||epoch!==row.mountEpoch||readlinkSync('/proc/self/fd/'+fd)!==row.path)return
        }finally{closeSync(fd)}
      }else if(process.platform==='win32'){
        if(row.mount!==String(stat.dev)||row.mountEpoch!=='00000000-0000-0000-0000-000000000000:1')return
      }else return
    }catch{return}
    const workspaceId=deriveWorkspaceId(row.path)
    const workspaceRevision=createHash('sha256').update(JSON.stringify([row.projectId,row.path,row.generation,row.device,row.inode,row.mount,row.birth,row.mountEpoch])).digest('hex')
    return {...row,workspaceId,workspaceRevision}
  }

export async function verifyRegisteredMemoryScope(project:ProjectScope|undefined) {
    if(!project)return undefined
    try{return sameDirectory(project,await readDirectoryIdentity(project.path,AbortSignal.timeout(5000)))?project:undefined}catch{return undefined}
  }
