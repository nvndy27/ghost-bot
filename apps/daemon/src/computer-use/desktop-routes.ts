import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { DaemonError } from '../errors.ts'
import { DesktopCommandSchema, RevokeAppSchema, StartDesktopSchema, type DesktopControlService } from './desktop-service.ts'

const WATCH_MS = 20_000
const empty = z.strictObject({})
const watch = z.strictObject({ after: z.number().int().min(-1) })
const history = z.strictObject({ botId: z.string().min(1).max(200), limit: z.number().int().min(1).max(100).optional() })

/** Called only after the daemon's token check. Every route is a POST under /desktop-control/. */
export async function handleDesktopRequest(
  service: DesktopControlService, request: IncomingMessage, response: ServerResponse, pathname: string,
  readJsonBody: (request: IncomingMessage) => Promise<unknown>,
  sendJson: (response: ServerResponse, status: number, body: unknown) => void,
): Promise<boolean> {
  if (request.method !== 'POST' || !pathname.startsWith('/desktop-control/')) return false
  const input = async <T>(schema: z.ZodType<T>): Promise<T> => {
    const parsed = schema.safeParse(await readJsonBody(request))
    if (!parsed.success) throw new DaemonError('VALIDATION_ERROR', 'Invalid Computer use request.', { statusCode: 400 })
    return parsed.data
  }
  switch (pathname) {
    case '/desktop-control/status':
      await input(empty)
      sendJson(response, 200, { available: service.available })
      return true
    case '/desktop-control/start':
      sendJson(response, 201, await service.start(await input(StartDesktopSchema)))
      return true
    case '/desktop-control/command':
      sendJson(response, 200, { accepted: service.command(await input(DesktopCommandSchema)) })
      return true
    case '/desktop-control/watch': {
      const { after } = await input(watch)
      const gone = new AbortController()
      const leave = () => gone.abort()
      response.once('close', leave)
      const answer = await service.watch(after, WATCH_MS, gone.signal)
      response.off('close', leave)
      if (!gone.signal.aborted) sendJson(response, 200, answer)
      return true
    }
    case '/desktop-control/grants':
      await input(empty)
      sendJson(response, 200, { grants: service.listGrants() })
      return true
    case '/desktop-control/grants/revoke':
      sendJson(response, 200, { revoked: service.revokeGrant(await input(RevokeAppSchema)) })
      return true
    case '/desktop-control/history': {
      const { botId, limit } = await input(history)
      sendJson(response, 200, { sessions: service.history(botId, limit) })
      return true
    }
  }
  return false
}
