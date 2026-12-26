import type { IncomingMessage, ServerResponse } from 'node:http'
import { FileConflictQuery, GroupFileStop, SharedRulesInput, SharedRulesToken, SharedRulesWriteInput, GitInspection, GitWriteRequest, GitWriteTarget, ProjectFileCommit, ProjectFileInput, ProjectFileListInput, ProjectFilePrepare, projectFileLimit, ProjectKey, ProjectRename, ProjectTarget, PullRequestsRequest, TrustMode } from '@ghost-bot/shared-types/project-registry'
import { z } from 'zod'
import { DaemonError } from '../errors.ts'
import { directoryPath } from './directory.ts'
import type { ProjectRegistry } from './registry.ts'

const empty = z.strictObject({})
const path = z.strictObject({ path: directoryPath })
const challenge = z.strictObject({ id: z.uuid() })
const confirmation = challenge.extend({ mode: TrustMode })

/** Called only after the existing daemon socket bearer check. Private routes belong to Electron Main. */
export async function handleProjectRequest(
  registry: ProjectRegistry, request: IncomingMessage, response: ServerResponse, pathname: string,
  readJsonBody: (request: IncomingMessage, maxBytes?: number) => Promise<unknown>,
  sendJson: (response: ServerResponse, status: number, body: unknown) => void,
  stopGroupWriter?: (runId:string)=>boolean,
) {
  if (request.method !== 'POST' || !pathname.startsWith('/project-registry/')) return false
  const controller = new AbortController()
  const close = () => controller.abort(new DaemonError('PROJECT_STALE', 'Project request disconnected.', { statusCode: 409 }))
  response.once('close', close)
  const { signal } = controller
  const input = async <T>(schema: z.ZodType<T>, maxBytes?: number) => {
    const result = schema.safeParse(await readJsonBody(request, maxBytes))
    signal.throwIfAborted()
    if (!result.success) throw new DaemonError('VALIDATION_ERROR', 'Invalid project registry request.', { statusCode: 400 })
    return result.data
  }
  const respond = (body: unknown) => {
    if (!signal.aborted) sendJson(response, 200, body)
  }
  try {
    switch (pathname) {
      case '/project-registry/list':
        await input(empty)
        respond(await registry.list(signal))
        return true
      case '/project-registry/register-selected':
        respond(await registry.register((await input(path)).path, signal))
        return true
      case '/project-registry/relocate': {
        const body = await input(ProjectKey.extend({ path: directoryPath, different: z.boolean().optional() }).strict())
        respond(await registry.relocate(body.projectId, body.path, signal, body.different))
        return true
      }
      case '/project-registry/select':
        registry.select((await input(ProjectKey)).projectId)
        break
      case '/project-registry/rename': {
        const { projectId, name } = await input(ProjectRename)
        registry.rename(projectId, name)
        break
      }
      case '/project-registry/registration':
        respond(registry.registration((await input(ProjectKey)).projectId))
        return true
      case '/project-registry/remove':
        registry.remove((await input(ProjectKey)).projectId)
        break
      case '/project-registry/worktrees':
        respond(await registry.inventory((await input(ProjectKey)).projectId, signal))
        return true
      case '/project-registry/rules/preview': {
        const {projectId,rules}=await input(SharedRulesInput,256000)
        respond(await registry.previewSharedRules(projectId,rules,signal));return true
      }
      case '/project-registry/rules/write': {
        const {id,file}=await input(SharedRulesWriteInput)
        respond(await registry.writeSharedRules(id,file,signal));return true
      }
      case '/project-registry/rules/cancel':
        registry.cancelSharedRules((await input(SharedRulesToken)).id);break
      case '/project-registry/files/list': {
        const { projectId, relativePath } = await input(ProjectFileListInput)
        respond(await registry.listFiles(projectId, relativePath, signal))
        return true
      }
      case '/project-registry/files/read': {
        const { projectId, relativePath } = await input(ProjectFileInput)
        respond(await registry.readFile(projectId, relativePath, signal))
        return true
      }
      case '/project-registry/files/prepare-save':
        respond(await registry.prepareFileSave(await input(ProjectFilePrepare), signal))
        return true
      case '/project-registry/files/commit-save': {
        const { id, content } = await input(ProjectFileCommit, 6 * projectFileLimit + 8192)
        respond(await registry.commitFileSave(id, content, signal))
        return true
      }
      case '/project-registry/files/cancel-save':
        registry.cancelFileSave((await input(challenge)).id)
        break
      case '/project-registry/git/write-status':
        respond(await registry.inspectGitWrite(await input(GitWriteTarget), signal))
        return true
      case '/project-registry/git/prepare-write':
        respond(await registry.prepareGitWrite(await input(GitWriteRequest), signal))
        return true
      case '/project-registry/git/apply-write':
        respond(await registry.applyGitWrite((await input(challenge)).id, signal))
        return true
      case '/project-registry/git/cancel-write':
        registry.cancelGitWrite((await input(challenge)).id)
        break
      case '/project-registry/git/file-conflict-view':
        respond(await registry.inspectConflictView(await input(FileConflictQuery),signal))
        return true
      case '/project-registry/git/stop-group-file-writer': {
        const selected=await input(GroupFileStop)
        if (!stopGroupWriter) throw new DaemonError('STOP_UNAVAILABLE','Group Stop is unavailable.',{statusCode:409})
        respond(await registry.stopGroupFileWriter(selected,stopGroupWriter,signal))
        return true
      }
      case '/project-registry/git/file-conflicts':
        respond(await registry.inspectFileConflicts(await input(GitWriteTarget), signal))
        return true
      case '/project-registry/git/inspect':
        respond(await registry.inspect(await input(GitInspection), signal))
        return true
      case '/project-registry/git/pull-requests': {
        const { projectId, refresh } = await input(PullRequestsRequest)
        respond(await registry.pullRequests(projectId, refresh, signal))
        return true
      }
      case '/project-registry/git/cancel':
        respond(registry.cancelInspection(await input(GitInspection)))
        return true
      case '/project-registry/system-terminal/challenge':
        respond(await registry.beginSystemTerminal((await input(ProjectKey)).projectId, signal))
        return true
      case '/project-registry/system-terminal/consume':
        respond(await registry.consumeSystemTerminal((await input(challenge)).id, signal))
        return true
      case '/project-registry/system-terminal/cancel':
        registry.cancelSystemTerminal((await input(challenge)).id)
        break
      case '/project-registry/trust/challenge':
        respond(await registry.beginConsent(await input(ProjectTarget), signal))
        return true
      case '/project-registry/trust/cancel':
        registry.cancelConsent((await input(challenge)).id)
        break
      case '/project-registry/trust/confirm': {
        const { id, mode } = await input(confirmation)
        await registry.confirmConsent(id, mode, signal)
        break
      }
      case '/project-registry/trust/revoke':
        registry.revoke((await input(ProjectKey)).projectId)
        break
      default:
        return false
    }
    respond(null)
    return true
  } finally {
    response.off('close', close)
  }
}
