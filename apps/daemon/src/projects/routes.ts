import type { IncomingMessage, ServerResponse } from 'node:http'
import { GitInspection, ProjectKey, ProjectRename, ProjectTarget, TrustMode } from '@ghost-bot/shared-types/project-registry'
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
  readJsonBody: (request: IncomingMessage) => Promise<unknown>,
  sendJson: (response: ServerResponse, status: number, body: unknown) => void,
) {
  if (request.method !== 'POST' || !pathname.startsWith('/project-registry/')) return false
  const controller = new AbortController()
  const close = () => controller.abort(new DaemonError('PROJECT_STALE', 'Project request disconnected.', { statusCode: 409 }))
  response.once('close', close)
  const { signal } = controller
  const input = async <T>(schema: z.ZodType<T>) => {
    const result = schema.safeParse(await readJsonBody(request))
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
      case '/project-registry/git/inspect':
        respond(await registry.inspect(await input(GitInspection), signal))
        return true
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
