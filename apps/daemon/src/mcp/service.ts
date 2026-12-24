import {
  assertServerTrustedForLaunch,
  buildCapabilityKey,
  buildMinimalChildEnv,
  computeLaunchBinaryDigestSync,
  createBorrowedMcpDatabaseHandle,
  MCP_LIMITS,
  McpAuthorizationError,
  McpCancelledError,
  McpConnectionManager,
  McpCredentialError,
  McpDuplicateError,
  McpError,
  McpNotFoundError,
  McpSecretRefSchema,
  McpTimeoutError,
  McpToolExecutionError,
  McpTransportError,
  McpTrustError,
  McpUnsafePathError,
  McpValidationError,
  SqliteMcpRegistry,
  validateMcpAuthContext,
  type McpAuthContext,
  type McpCapabilitySnapshot,
  type McpConnectionInfo,
  type McpDatabaseHandle,
  type McpScope,
  type McpServerConfig,
  type McpToolInvocationResult,
  type ParsedMcpAuthContext,
} from '@ghost-bot/mcp'
import {
  GetMcpPromptInputSchema,
  ListMcpServersInputSchema,
  McpServerIdParamSchema,
  ReadMcpResourceInputSchema,
  RegisterMcpServerIpcInputSchema,
  SetMcpServerEnabledInputSchema,
  UpdateMcpServerIpcInputSchema,
  type GetMcpPromptInput,
  type GetMcpPromptResponse,
  type ListMcpServersInput,
  type ListMcpServersResponse,
  type McpCapabilitySnapshotDto,
  type McpConnectionStatusDto,
  type McpScopeInput,
  type McpServerDto,
  type ReadMcpResourceInput,
  type ReadMcpResourceResponse,
  type RegisterMcpServerIpcInput,
  type SetMcpServerEnabledInput,
  type UpdateMcpServerIpcInput,
} from '@ghost-bot/shared-types/ipc'
import type { McpLaunch, PermissionMode } from '@ghost-bot/shared-types/runtime'
import type { DatabaseHandle } from '../db/client.ts'
import { DaemonError, redactSecrets } from '../errors.ts'
import { deriveWorkspaceId, LOCAL_USER_ID } from '../memory/service.ts'
import type { RuntimePolicyBroker } from '../runtime/policy-broker.ts'
import {
  createDefaultSecretStore,
  UnavailableSecretStore,
  type SecretStore,
  type SecretStoreStatus,
} from '../secrets/store.ts'
import type { SettingsRepository } from '../settings/repository.ts'

const DAEMON_MCP_ACTOR_ID = 'daemon_mcp'

export type McpSecretResolver = (server: McpServerConfig) => Record<string, string>

export function createDefaultMcpSecretResolver(secretStore?: SecretStore): McpSecretResolver {
  const store = secretStore ?? new UnavailableSecretStore('OS secret store is unavailable; cannot resolve MCP server secret references')
  return (server) => {
    if (server.transport.secretRefs.length === 0) {
      return {}
    }
    if (
      server.trustState !== 'trusted' ||
      !server.enabled ||
      server.trustedFingerprint !== server.configFingerprint
    ) {
      throw new McpCredentialError(
        'Cannot resolve secrets for untrusted, disabled, or revoked MCP server',
      )
    }
    const resolved: Record<string, string> = {}
    for (const ref of server.transport.secretRefs) {
      resolved[ref.envVar] = store.resolve({
        ownerId: server.scope.userId,
        serverId: server.id,
        refId: ref.refId,
      })
    }
    return resolved
  }
}

export interface McpServiceOptions {
  db: DatabaseHandle
  settingsRepo: SettingsRepository
  policyBroker: RuntimePolicyBroker
  secretStore?: SecretStore
  secretResolver?: McpSecretResolver
  hostEnv?: Record<string, string | undefined>
  gracefulShutdownMs?: number
}

function toScopeInput(scope: McpScope): McpScopeInput {
  if (scope.kind === 'user') return { kind: 'user' }
  if (scope.kind === 'bot') return { kind: 'bot', botId: scope.botId }
  return { kind: 'workspace', workspacePath: scope.workspaceId }
}

function toMcpScope(scope: McpScopeInput): McpScope {
  if (scope.kind === 'user') {
    return { kind: 'user', userId: LOCAL_USER_ID }
  }
  if (scope.kind === 'bot') {
    return { kind: 'bot', userId: LOCAL_USER_ID, botId: scope.botId }
  }
  return {
    kind: 'workspace',
    userId: LOCAL_USER_ID,
    workspaceId: deriveWorkspaceId(scope.workspacePath),
  }
}

function toServerDto(server: McpServerConfig, conn: McpConnectionInfo | null): McpServerDto {
  return {
    id: server.id,
    scope: toScopeInput(server.scope),
    displayName: server.displayName,
    description: server.description,
    transport: server.transport,
    enabled: server.enabled,
    trustState: server.trustState,
    configFingerprint: server.configFingerprint,
    trustedFingerprint: server.trustedFingerprint,
    trustedBinaryDigest: server.trustedBinaryDigest,
    connectTimeoutMs: server.connectTimeoutMs,
    requestTimeoutMs: server.requestTimeoutMs,
    createdAt: server.createdAt,
    updatedAt: server.updatedAt,
    connectionState: conn?.state ?? 'disconnected',
    lastError: conn?.lastError ?? null,
    pid: conn?.pid ?? null,
    generation: conn?.generation ?? 0,
  }
}

function toConnectionStatusDto(serverId: string, conn: McpConnectionInfo | null, fallbackFingerprint = ''): McpConnectionStatusDto {
  return {
    serverId,
    state: conn?.state ?? 'disconnected',
    generation: conn?.generation ?? 0,
    configFingerprint: conn?.configFingerprint ?? fallbackFingerprint,
    pid: conn?.pid ?? null,
    lastError: conn?.lastError ?? null,
    hasCapabilities: conn?.hasCapabilities ?? false,
  }
}

function toCapabilityDto(snapshot: McpCapabilitySnapshot): McpCapabilitySnapshotDto {
  return {
    serverId: snapshot.serverId,
    discoveredAt: snapshot.discoveredAt,
    configFingerprint: snapshot.configFingerprint,
    tools: snapshot.tools,
    resources: snapshot.resources,
    resourceTemplates: snapshot.resourceTemplates,
    prompts: snapshot.prompts,
  }
}

function mapMcpError(err: unknown): DaemonError {
  if (err instanceof DaemonError) return err
  if (err instanceof McpNotFoundError) {
    return new DaemonError('MCP_NOT_FOUND', redactSecrets(err.message), { statusCode: 404 })
  }
  if (err instanceof McpDuplicateError) {
    return new DaemonError('MCP_DUPLICATE', redactSecrets(err.message), { statusCode: 409 })
  }
  if (err instanceof McpAuthorizationError) {
    return new DaemonError('MCP_FORBIDDEN', redactSecrets(err.message), { statusCode: 403 })
  }
  if (err instanceof McpTrustError) {
    return new DaemonError('MCP_UNTRUSTED', redactSecrets(err.message), { statusCode: 403 })
  }
  if (err instanceof McpCredentialError) {
    return new DaemonError('MCP_SECRET_UNAVAILABLE', redactSecrets(err.message), { statusCode: 400 })
  }
  if (err instanceof McpUnsafePathError || err instanceof McpValidationError) {
    return new DaemonError('VALIDATION_ERROR', redactSecrets(err.message), { statusCode: 400 })
  }
  if (err instanceof McpTimeoutError) {
    return new DaemonError('MCP_TIMEOUT', redactSecrets(err.message), { statusCode: 504 })
  }
  if (err instanceof McpCancelledError) {
    return new DaemonError('MCP_CANCELLED', redactSecrets(err.message), { statusCode: 499 })
  }
  if (err instanceof McpToolExecutionError || err instanceof McpTransportError || err instanceof McpError) {
    return new DaemonError('MCP_EXECUTION_ERROR', redactSecrets(err.message), { statusCode: 502 })
  }
  return new DaemonError(
    'MCP_INTERNAL_ERROR',
    redactSecrets(err instanceof Error ? err.message : 'Unexpected MCP error'),
    { statusCode: 500 },
  )
}

export class McpService {
  private readonly db: DatabaseHandle
  private readonly settingsRepo: SettingsRepository
  private readonly policyBroker: RuntimePolicyBroker
  private readonly mcpHandle: McpDatabaseHandle
  private readonly registry: SqliteMcpRegistry
  private readonly secretStore: SecretStore
  private readonly connectionManager: McpConnectionManager
  private readonly capabilitiesCache = new Map<string, McpCapabilitySnapshot>()
  private readonly activeRunPermissionByServer = new Map<string, PermissionMode>()
  private readonly resolveSecrets: McpSecretResolver
  private readonly hostEnv: Record<string, string | undefined>

  constructor(options: McpServiceOptions) {
    this.db = options.db
    this.settingsRepo = options.settingsRepo
    this.policyBroker = options.policyBroker
    this.mcpHandle = createBorrowedMcpDatabaseHandle(options.db.sqlite)
    this.registry = new SqliteMcpRegistry(this.mcpHandle)
    this.secretStore = options.secretStore ?? createDefaultSecretStore()

    const resolveSecrets = options.secretResolver ?? createDefaultMcpSecretResolver(this.secretStore)
    this.resolveSecrets = resolveSecrets
    this.hostEnv = options.hostEnv ?? {}
    this.connectionManager = new McpConnectionManager({
      registry: this.registry,
      hostEnv: this.hostEnv,
      resolveSecrets,
      gracefulShutdownMs: options.gracefulShutdownMs,
      hostPolicy: {
        evaluateLaunch: (auth, server) => this.evaluateHostPolicy('launch', server),
        evaluateToolInvocation: (auth, server) => this.evaluateHostPolicy('tool', server),
      },
    })
  }

  private evaluateHostPolicy(action: 'launch' | 'tool', server: McpServerConfig) {
    if (!this.settingsRepo.getSettings().mcp.enabled) {
      return { allowed: false, reason: 'MCP integration is disabled in settings' }
    }
    const mode = this.resolveEffectivePermissionMode(server)
    const adapter = this.policyBroker.createMcpPolicyAdapter(mode)
    const parsedAuth = validateMcpAuthContext(this.buildAuthForServer(server))
    return action === 'launch'
      ? adapter.evaluateLaunch(parsedAuth, server)
      : adapter.evaluateToolInvocation(parsedAuth, server, '')
  }

  private resolveEffectivePermissionMode(server: McpServerConfig, explicitBotId?: string): PermissionMode {
    const runOverride = this.activeRunPermissionByServer.get(server.id)
    if (runOverride) return runOverride

    const targetBotId = server.scope.kind === 'bot' ? server.scope.botId : explicitBotId
    if (targetBotId) {
      const row = this.db.sqlite
        .prepare('SELECT permission_mode, archived_at FROM agents WHERE id = ?')
        .get(targetBotId) as { permission_mode?: string; archived_at?: string | null } | undefined
      if (!row || row.archived_at !== null) {
        return 'read-only'
      }
      if (row.permission_mode) {
        return row.permission_mode as PermissionMode
      }
    }

    return 'ask-approval'
  }

  private assertMcpEnabled(): void {
    if (!this.settingsRepo.getSettings().mcp.enabled) {
      throw new DaemonError('MCP_DISABLED', 'MCP integration is disabled in settings', { statusCode: 403 })
    }
  }

  private assertBotExists(botId: string): void {
    const row = this.db.sqlite
      .prepare('SELECT id FROM agents WHERE id = ? AND archived_at IS NULL')
      .get(botId) as { id?: string } | undefined
    if (!row?.id) {
      throw new DaemonError('NOT_FOUND', `Active bot "${botId}" not found`, { statusCode: 404 })
    }
  }

  private buildManagementAuth(options?: {
    botId?: string
    workspacePath?: string
    allowedTools?: string[]
    allowedToolHashes?: Record<string, string>
    allowedResources?: string[]
    allowedPrompts?: string[]
  }): McpAuthContext {
    return {
      host: {
        userId: LOCAL_USER_ID,
        actorId: DAEMON_MCP_ACTOR_ID,
        allowUserWideRead: true,
        allowUserWideWrite: true,
        ...(options?.botId ? { botId: options.botId } : {}),
        ...(options?.workspacePath ? { workspaceId: deriveWorkspaceId(options.workspacePath) } : {}),
      },
      permissions: {
        canReadConfig: true,
        canManageConfig: true,
        canLaunch: true,
        canDiscover: true,
        allowedTools: options?.allowedTools ?? [],
        ...(options?.allowedToolHashes ? { allowedToolHashes: options.allowedToolHashes } : {}),
        allowedResources: options?.allowedResources ?? [],
        allowedPrompts: options?.allowedPrompts ?? [],
      },
    }
  }

  private getServerUnscopedForDaemon(serverId: string): McpServerConfig {
    const parsedId = McpServerIdParamSchema.parse({ id: serverId })
    const row = this.db.sqlite
      .prepare('SELECT scope_kind, bot_id, workspace_id FROM mcp_servers WHERE id = ?')
      .get(parsedId.id) as { scope_kind?: string; bot_id?: string | null; workspace_id?: string | null } | undefined
    if (!row) {
      throw new DaemonError('MCP_NOT_FOUND', 'MCP server not found', { statusCode: 404 })
    }
    const auth = this.buildManagementAuth({
      botId: row.bot_id ?? undefined,
    })
    if (row.scope_kind === 'workspace' && row.workspace_id) {
      auth.host.workspaceId = row.workspace_id
    }
    const server = this.registry.getById(auth, parsedId.id, { includeUserWide: true })
    if (!server) {
      throw new DaemonError('MCP_NOT_FOUND', 'MCP server not found', { statusCode: 404 })
    }
    return server
  }

  private buildAuthForServer(
    server: McpServerConfig,
    overrides?: {
      allowedTools?: string[]
      allowedToolHashes?: Record<string, string>
      allowedResources?: string[]
      allowedPrompts?: string[]
    },
  ): McpAuthContext {
    return {
      host: {
        userId: LOCAL_USER_ID,
        actorId: DAEMON_MCP_ACTOR_ID,
        allowUserWideRead: true,
        allowUserWideWrite: true,
        ...(server.scope.kind === 'bot' ? { botId: server.scope.botId } : {}),
        ...(server.scope.kind === 'workspace' ? { workspaceId: server.scope.workspaceId } : {}),
      },
      permissions: {
        canReadConfig: true,
        canManageConfig: true,
        canLaunch: true,
        canDiscover: true,
        allowedTools: overrides?.allowedTools ?? [],
        ...(overrides?.allowedToolHashes ? { allowedToolHashes: overrides.allowedToolHashes } : {}),
        allowedResources: overrides?.allowedResources ?? [],
        allowedPrompts: overrides?.allowedPrompts ?? [],
      },
    }
  }

  listServers(rawInput: Partial<ListMcpServersInput> = {}): ListMcpServersResponse {
    try {
      const input = ListMcpServersInputSchema.parse(rawInput)
      const rows = this.db.sqlite
        .prepare('SELECT id, scope_kind, bot_id, workspace_id FROM mcp_servers WHERE user_id = ? ORDER BY updated_at DESC, id ASC')
        .all(LOCAL_USER_ID) as Array<{ id: string; scope_kind: string; bot_id: string | null; workspace_id: string | null }>

      const servers: McpServerDto[] = []
      for (const row of rows) {
        if (input.scopeKinds && !input.scopeKinds.includes(row.scope_kind as 'user' | 'bot' | 'workspace')) {
          continue
        }
        if (row.scope_kind === 'user' && !input.includeUserWide) {
          continue
        }
        if (input.botId && row.scope_kind === 'bot' && row.bot_id !== input.botId) {
          continue
        }
        const server = this.getServerUnscopedForDaemon(row.id)
        if (input.enabledOnly && !server.enabled) continue
        servers.push(toServerDto(server, this.connectionManager.getConnectionInfo(server.id)))
      }

      return {
        servers: servers.slice(input.offset, input.offset + input.limit),
        total: servers.length,
      }
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  getServerById(id: string): McpServerDto {
    try {
      const server = this.getServerUnscopedForDaemon(id)
      return toServerDto(server, this.connectionManager.getConnectionInfo(server.id))
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  registerServer(rawInput: RegisterMcpServerIpcInput): McpServerDto {
    try {
      const input = RegisterMcpServerIpcInputSchema.parse(rawInput)
      if (input.scope.kind === 'bot') {
        this.assertBotExists(input.scope.botId)
      }
      const scope = toMcpScope(input.scope)
      const auth: McpAuthContext = {
        host: {
          userId: LOCAL_USER_ID,
          actorId: DAEMON_MCP_ACTOR_ID,
          allowUserWideRead: true,
          allowUserWideWrite: true,
          ...(scope.kind === 'bot' ? { botId: scope.botId } : {}),
          ...(scope.kind === 'workspace' ? { workspaceId: scope.workspaceId } : {}),
        },
        permissions: {
          canReadConfig: true,
          canManageConfig: true,
          canLaunch: true,
          canDiscover: true,
          allowedTools: [],
          allowedResources: [],
          allowedPrompts: [],
        },
      }
      const created = this.registry.register(auth, {
        ...(input.id ? { id: input.id } : {}),
        scope,
        displayName: input.displayName,
        description: input.description,
        transport: input.transport,
        ...(input.connectTimeoutMs !== undefined ? { connectTimeoutMs: input.connectTimeoutMs } : {}),
        ...(input.requestTimeoutMs !== undefined ? { requestTimeoutMs: input.requestTimeoutMs } : {}),
      })
      return toServerDto(created, this.connectionManager.getConnectionInfo(created.id))
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  updateServer(rawInput: UpdateMcpServerIpcInput): McpServerDto {
    try {
      const input = UpdateMcpServerIpcInputSchema.parse(rawInput)
      const existing = this.getServerUnscopedForDaemon(input.id)
      const auth = this.buildAuthForServer(existing)
      const updated = this.registry.update(auth, input.id, {
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.transport !== undefined ? { transport: input.transport } : {}),
        ...(input.connectTimeoutMs !== undefined ? { connectTimeoutMs: input.connectTimeoutMs } : {}),
        ...(input.requestTimeoutMs !== undefined ? { requestTimeoutMs: input.requestTimeoutMs } : {}),
      })
      this.capabilitiesCache.delete(input.id)
      return toServerDto(updated, this.connectionManager.getConnectionInfo(updated.id))
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  approveTrust(id: string): McpServerDto {
    try {
      const existing = this.getServerUnscopedForDaemon(id)
      const auth = this.buildAuthForServer(existing)
      const updated = this.registry.approveTrust(auth, existing.id)
      return toServerDto(updated, this.connectionManager.getConnectionInfo(updated.id))
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  async revokeTrust(id: string): Promise<McpServerDto> {
    try {
      const existing = this.getServerUnscopedForDaemon(id)
      const auth = this.buildAuthForServer(existing)
      const updated = this.registry.revokeTrust(auth, existing.id)
      this.capabilitiesCache.delete(existing.id)
      await this.connectionManager.disconnect(existing.id)
      return toServerDto(updated, this.connectionManager.getConnectionInfo(updated.id))
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  async setEnabled(rawInput: SetMcpServerEnabledInput): Promise<McpServerDto> {
    try {
      const input = SetMcpServerEnabledInputSchema.parse(rawInput)
      const existing = this.getServerUnscopedForDaemon(input.id)
      const auth = this.buildAuthForServer(existing)
      const updated = input.enabled
        ? this.registry.enable(auth, input.id)
        : this.registry.disable(auth, input.id)
      if (!input.enabled) {
        this.capabilitiesCache.delete(input.id)
        await this.connectionManager.disconnect(input.id)
      }
      return toServerDto(updated, this.connectionManager.getConnectionInfo(updated.id))
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  async deleteServer(id: string): Promise<{ deletedId: string }> {
    try {
      const existing = this.getServerUnscopedForDaemon(id)
      const auth = this.buildAuthForServer(existing)
      this.capabilitiesCache.delete(existing.id)
      await this.connectionManager.disconnect(existing.id)
      const now = new Date().toISOString()
      const deleted = this.db.transaction(() => {
        this.db.sqlite
          .prepare(
            `UPDATE approvals
             SET status = 'revoked', resolved_at = ?, decision_meta_json = ?
             WHERE id IN (SELECT approval_id FROM mcp_approval_bindings WHERE server_id = ?)
               AND status IN ('pending', 'resolving')`,
          )
          .run(now, JSON.stringify({ reason: 'mcp_server_deleted' }), existing.id)
        return this.registry.delete(auth, existing.id)
      })
      if (!deleted) {
        throw new DaemonError('MCP_NOT_FOUND', 'MCP server not found', { statusCode: 404 })
      }
      for (const ref of existing.transport.secretRefs) {
        try {
          this.secretStore.delete({
            ownerId: existing.scope.userId,
            serverId: existing.id,
            refId: ref.refId,
          })
        } catch {
          // Best-effort cleanup if keyring is locked during server deletion
        }
      }
      return { deletedId: existing.id }
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  getSecretStoreStatus(): SecretStoreStatus {
    return this.secretStore.getStatus()
  }

  listServerSecretRefs(serverId: string): {
    status: SecretStoreStatus
    refs: Array<{ envVar: string; refId: string; label?: string; hasStoredSecret: boolean }>
  } {
    try {
      const server = this.getServerUnscopedForDaemon(serverId)
      const status = this.secretStore.getStatus()
      return {
        status,
        refs: server.transport.secretRefs.map((ref) => ({
          envVar: ref.envVar,
          refId: ref.refId,
          ...(ref.label ? { label: ref.label } : {}),
          hasStoredSecret: status.available
            ? this.secretStore.exists({
                ownerId: server.scope.userId,
                serverId: server.id,
                refId: ref.refId,
              })
            : false,
        })),
      }
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  setServerSecretRef(rawInput: {
    serverId: string
    envVar: string
    refId: string
    label?: string
    secretValue: string
  }): McpServerDto {
    try {
      const server = this.getServerUnscopedForDaemon(rawInput.serverId)
      const parsedRef = McpSecretRefSchema.parse({
        envVar: rawInput.envVar,
        refId: rawInput.refId,
        ...(rawInput.label?.trim() ? { label: rawInput.label.trim() } : {}),
      })
      const existingRefs = [...server.transport.secretRefs]
      const existingIdx = existingRefs.findIndex((r) => r.refId === parsedRef.refId)
      const duplicateEnv = existingRefs.some(
        (r, idx) => idx !== existingIdx && r.envVar === parsedRef.envVar,
      )
      if (duplicateEnv) {
        throw new McpCredentialError(
          `Environment variable "${parsedRef.envVar}" is already bound to another secret reference`,
        )
      }
      if (existingIdx === -1 && existingRefs.length >= MCP_LIMITS.maxSecretRefsCount) {
        throw new McpValidationError(
          `Cannot exceed ${MCP_LIMITS.maxSecretRefsCount} secret references per MCP server`,
        )
      }

      const nextRefs =
        existingIdx >= 0
          ? existingRefs.map((r, idx) => (idx === existingIdx ? parsedRef : r))
          : [...existingRefs, parsedRef]

      const status = this.secretStore.getStatus()
      if (!status.available) {
        throw new McpCredentialError(
          status.reason ?? 'OS Secret Service is unavailable or locked',
        )
      }

      const auth = this.buildAuthForServer(server)
      const existingSameMetadata =
        existingIdx >= 0 &&
        existingRefs[existingIdx]!.envVar === parsedRef.envVar &&
        (existingRefs[existingIdx]!.label ?? undefined) === (parsedRef.label ?? undefined)

      const updated = existingSameMetadata
        ? server
        : this.registry.update(auth, server.id, {
            transport: {
              ...server.transport,
              secretRefs: nextRefs,
            },
          })

      try {
        this.secretStore.store(
          {
            ownerId: server.scope.userId,
            serverId: server.id,
            refId: parsedRef.refId,
          },
          parsedRef.label ?? `Ghost Bot MCP (${server.displayName}:${parsedRef.envVar})`,
          rawInput.secretValue,
        )
      } catch (storeErr) {
        if (!existingSameMetadata) {
          try {
            this.registry.update(auth, server.id, {
              transport: {
                ...server.transport,
                secretRefs: existingRefs,
              },
            })
          } catch {
            // Best-effort rollback
          }
        }
        throw storeErr
      }

      if (!existingSameMetadata) {
        this.capabilitiesCache.delete(server.id)
      }
      return toServerDto(updated, this.connectionManager.getConnectionInfo(updated.id))
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  async deleteServerSecretRef(rawInput: {
    serverId: string
    refId: string
  }): Promise<McpServerDto> {
    try {
      const server = this.getServerUnscopedForDaemon(rawInput.serverId)
      const target = server.transport.secretRefs.find((r) => r.refId === rawInput.refId)
      if (!target) {
        throw new McpNotFoundError(`Secret reference "${rawInput.refId}" not found on server`)
      }

      this.secretStore.delete({
        ownerId: server.scope.userId,
        serverId: server.id,
        refId: target.refId,
      })

      const auth = this.buildAuthForServer(server)
      const nextRefs = server.transport.secretRefs.filter((r) => r.refId !== target.refId)
      const updated = this.registry.update(auth, server.id, {
        transport: {
          ...server.transport,
          secretRefs: nextRefs,
        },
      })
      this.capabilitiesCache.delete(server.id)
      await this.connectionManager.disconnect(server.id)
      return toServerDto(updated, this.connectionManager.getConnectionInfo(updated.id))
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  async connectServer(id: string, signal?: AbortSignal): Promise<McpConnectionStatusDto> {
    try {
      this.assertMcpEnabled()
      const existing = this.getServerUnscopedForDaemon(id)
      const auth = this.buildAuthForServer(existing)
      const info = await this.connectionManager.connect(auth, existing.id, signal)
      const snapshot = await this.connectionManager.discover(auth, existing.id, signal)
      this.capabilitiesCache.set(existing.id, snapshot)
      return toConnectionStatusDto(existing.id, this.connectionManager.getConnectionInfo(existing.id) ?? info, existing.configFingerprint)
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  async disconnectServer(id: string): Promise<McpConnectionStatusDto> {
    try {
      const existing = this.getServerUnscopedForDaemon(id)
      this.capabilitiesCache.delete(existing.id)
      await this.connectionManager.disconnect(existing.id)
      return toConnectionStatusDto(existing.id, this.connectionManager.getConnectionInfo(existing.id), existing.configFingerprint)
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  getCapabilities(id: string): McpCapabilitySnapshotDto | null {
    try {
      const existing = this.getServerUnscopedForDaemon(id)
      const info = this.connectionManager.getConnectionInfo(existing.id)
      if (!info || info.state !== 'ready' || info.configFingerprint !== existing.configFingerprint) {
        return null
      }
      const cached = this.capabilitiesCache.get(existing.id)
      if (!cached || cached.configFingerprint !== existing.configFingerprint || cached.connectionGeneration !== info.generation) {
        return null
      }
      return toCapabilityDto(cached)
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  private assertResourceOrPromptAuthorized(server: McpServerConfig, botId?: string): void {
    if (botId) {
      this.assertBotExists(botId)
      if (server.scope.kind === 'bot' && server.scope.botId !== botId) {
        throw new DaemonError('MCP_FORBIDDEN', 'MCP server is outside the requested bot scope', { statusCode: 403 })
      }
    } else if (server.scope.kind === 'bot') {
      this.assertBotExists(server.scope.botId)
    }
    const mode = this.resolveEffectivePermissionMode(server, botId)
    const parsedAuth = validateMcpAuthContext(this.buildAuthForServer(server))
    const decision = this.policyBroker.createMcpPolicyAdapter(mode).evaluateLaunch(parsedAuth, server)
    if (!decision.allowed) {
      throw new DaemonError('MCP_FORBIDDEN', decision.reason ?? 'Host policy denied MCP access', { statusCode: 403 })
    }
  }

  async readResource(rawInput: ReadMcpResourceInput, signal?: AbortSignal): Promise<ReadMcpResourceResponse> {
    try {
      this.assertMcpEnabled()
      const input = ReadMcpResourceInputSchema.parse(rawInput)
      const existing = this.getServerUnscopedForDaemon(input.serverId)
      this.assertResourceOrPromptAuthorized(existing, input.botId)
      const auth = this.buildAuthForServer(existing, { allowedResources: [input.uri] })
      const info = this.connectionManager.getConnectionInfo(existing.id)
      if (!info || info.state !== 'ready') {
        await this.connectServer(existing.id, signal)
      }
      const result = await this.connectionManager.readResource(auth, existing.id, {
        uri: input.uri,
        signal,
      })
      return {
        serverId: existing.id,
        uri: input.uri,
        contents: [...result.contents],
      }
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  async getPrompt(rawInput: GetMcpPromptInput, signal?: AbortSignal): Promise<GetMcpPromptResponse> {
    try {
      this.assertMcpEnabled()
      const input = GetMcpPromptInputSchema.parse(rawInput)
      const existing = this.getServerUnscopedForDaemon(input.serverId)
      this.assertResourceOrPromptAuthorized(existing, input.botId)
      const capKey = buildCapabilityKey(existing.id, input.name)
      const auth = this.buildAuthForServer(existing, { allowedPrompts: [capKey] })
      const info = this.connectionManager.getConnectionInfo(existing.id)
      if (!info || info.state !== 'ready') {
        await this.connectServer(existing.id, signal)
      }
      const result = await this.connectionManager.getPrompt(auth, existing.id, {
        name: input.name,
        arguments: input.args,
        signal,
      })
      return {
        serverId: existing.id,
        name: input.name,
        ...(result.description ? { description: result.description } : {}),
        messages: result.messages.map((msg) => ({
          role: msg.reportedRole,
          content: {
            type: 'text',
            text: msg.text,
          },
        })),
      }
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  /**
   * Lists enabled + trusted MCP servers and their discovered tools that belong to a run's scope.
   */
  listAuthorizedToolsForRun(params: {
    botId: string
    workspacePath?: string | null
  }): Array<{ server: McpServerConfig; connection: McpConnectionInfo | null; capabilities: McpCapabilitySnapshot | null }> {
    if (!this.settingsRepo.getSettings().mcp.enabled) return []
    const workspaceId = params.workspacePath ? deriveWorkspaceId(params.workspacePath) : null
    const rows = this.db.sqlite
      .prepare('SELECT id, scope_kind, bot_id, workspace_id FROM mcp_servers WHERE user_id = ? AND enabled = 1 AND trust_state = ?')
      .all(LOCAL_USER_ID, 'trusted') as Array<{
      id: string
      scope_kind: string
      bot_id: string | null
      workspace_id: string | null
    }>

    const results: Array<{
      server: McpServerConfig
      connection: McpConnectionInfo | null
      capabilities: McpCapabilitySnapshot | null
    }> = []

    for (const row of rows) {
      const inScope =
        row.scope_kind === 'user' ||
        (row.scope_kind === 'bot' && row.bot_id === params.botId) ||
        (row.scope_kind === 'workspace' && workspaceId !== null && row.workspace_id === workspaceId)
      if (!inScope) continue
      const server = this.getServerUnscopedForDaemon(row.id)
      const connection = this.connectionManager.getConnectionInfo(server.id)
      const capabilities = this.capabilitiesCache.get(server.id) ?? null
      results.push({ server, connection, capabilities })
    }

    return results
  }

  /**
   * Servers a provider CLI may start itself for one run, with the same gates as a daemon launch:
   * trusted and unchanged config, unchanged binary, in scope, and allowed for the bot's permission mode.
   * A server that fails any gate is left out, never started.
   */
  launchSpecsForRun(params: { botId: string; workspacePath?: string | null; permission: PermissionMode }): McpLaunch[] {
    const policy = this.policyBroker.createMcpPolicyAdapter(params.permission)
    const used = new Set<string>()
    const specs: McpLaunch[] = []
    for (const { server } of this.listAuthorizedToolsForRun(params)) {
      try {
        assertServerTrustedForLaunch(server)
        if (server.trustedFingerprint !== server.configFingerprint) continue
        const { executablePath, args, cwd, envAllowlist, secretRefs } = server.transport
        if (server.trustedBinaryDigest !== null && computeLaunchBinaryDigestSync(executablePath, args) !== server.trustedBinaryDigest) continue
        if (!policy.evaluateLaunch(validateMcpAuthContext(this.buildAuthForServer(server)), server).allowed) continue
        const declared = new Set(secretRefs.map(ref => ref.envVar))
        const secrets = Object.fromEntries(Object.entries(this.resolveSecrets(server)).filter(([key]) => declared.has(key)))
        // Claude Code names tools mcp__<name>__<tool>: keep the name to those characters and unique.
        const base = server.displayName.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'server'
        let name = base
        for (let n = 2; used.has(name); n++) name = `${base}_${n}`
        used.add(name)
        specs.push({ name, command: executablePath, args: [...args], cwd, env: buildMinimalChildEnv(envAllowlist, this.hostEnv, secrets) })
      } catch {
        continue
      }
    }
    return specs
  }

  /**
   * Prepares an approved MCP tool call by ensuring the server is connected, discovered,
   * policy-allowed, and returns exact binding metadata for durable approval.
   */
  async prepareToolCallForRun(params: {
    serverId: string
    toolName: string
    botId: string
    workspacePath?: string | null
    permissionMode: PermissionMode
    signal?: AbortSignal
  }): Promise<{
    server: McpServerConfig
    definitionHash: string
    connectionGeneration: number
    configFingerprint: string
  }> {
    try {
      this.assertMcpEnabled()
      const server = this.getServerUnscopedForDaemon(params.serverId)
      const parsedAuth: ParsedMcpAuthContext = validateMcpAuthContext(
        this.buildManagementAuth({ botId: params.botId, workspacePath: params.workspacePath ?? undefined }),
      )
      const policyDecision = this.policyBroker
        .createMcpPolicyAdapter(params.permissionMode)
        .evaluateToolInvocation(parsedAuth, server, params.toolName)
      if (!policyDecision.allowed) {
        throw new DaemonError('MCP_FORBIDDEN', policyDecision.reason ?? 'Host policy denied MCP tool invocation', {
          statusCode: 403,
        })
      }

      this.assertServerInRunScope(server, params.botId, params.workspacePath ?? null)
      if (!server.enabled || server.trustState !== 'trusted') {
        throw new DaemonError('MCP_UNTRUSTED', 'MCP server must be enabled and trusted before execution', {
          statusCode: 403,
        })
      }

      this.activeRunPermissionByServer.set(server.id, params.permissionMode)
      try {
        let info = this.connectionManager.getConnectionInfo(server.id)
        let snapshot = this.capabilitiesCache.get(server.id)
        if (!info || info.state !== 'ready' || info.configFingerprint !== server.configFingerprint || !snapshot || snapshot.connectionGeneration !== info.generation) {
          const auth = this.buildAuthForServer(server)
          info = await this.connectionManager.connect(auth, server.id, params.signal)
          snapshot = await this.connectionManager.discover(auth, server.id, params.signal)
          this.capabilitiesCache.set(server.id, snapshot)
        }
        const tool = snapshot.tools.find((t) => t.name === params.toolName)
        if (!tool) {
          throw new DaemonError('MCP_NOT_FOUND', `MCP tool "${params.toolName}" not found on server "${server.id}"`, {
            statusCode: 404,
          })
        }
        return {
          server,
          definitionHash: tool.definitionHash,
          connectionGeneration: info.generation,
          configFingerprint: server.configFingerprint,
        }
      } finally {
        this.activeRunPermissionByServer.delete(server.id)
      }
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  /**
   * Executes a previously approved MCP tool call, enforcing config fingerprint,
   * capability definition hash, connection generation, and host policy.
   */
  async invokeApprovedTool(params: {
    serverId: string
    toolName: string
    args: Record<string, unknown>
    botId: string
    workspacePath?: string | null
    permissionMode: PermissionMode
    expectedConfigFingerprint: string
    expectedDefinitionHash: string
    expectedConnectionGeneration: number
    signal?: AbortSignal
  }): Promise<McpToolInvocationResult> {
    try {
      this.assertMcpEnabled()
      const server = this.getServerUnscopedForDaemon(params.serverId)
      this.assertServerInRunScope(server, params.botId, params.workspacePath ?? null)

      if (!server.enabled || server.trustState !== 'trusted') {
        throw new DaemonError('MCP_UNTRUSTED', 'MCP server is no longer enabled and trusted', { statusCode: 403 })
      }
      if (server.configFingerprint !== params.expectedConfigFingerprint) {
        throw new DaemonError('MCP_STALE_APPROVAL', 'MCP server configuration changed since approval', {
          statusCode: 409,
        })
      }

      const parsedAuth: ParsedMcpAuthContext = validateMcpAuthContext(
        this.buildManagementAuth({ botId: params.botId, workspacePath: params.workspacePath ?? undefined }),
      )
      const policyDecision = this.policyBroker
        .createMcpPolicyAdapter(params.permissionMode)
        .evaluateToolInvocation(parsedAuth, server, params.toolName)
      if (!policyDecision.allowed) {
        throw new DaemonError('MCP_FORBIDDEN', policyDecision.reason ?? 'Host policy denied MCP tool invocation', {
          statusCode: 403,
        })
      }

      const info = this.connectionManager.getConnectionInfo(server.id)
      const snapshot = this.capabilitiesCache.get(server.id)
      if (!info || info.state !== 'ready' || info.generation !== params.expectedConnectionGeneration || !snapshot) {
        throw new DaemonError(
          'MCP_STALE_APPROVAL',
          'MCP server connection generation changed or disconnected since approval',
          { statusCode: 409 },
        )
      }

      const tool = snapshot.tools.find((t) => t.name === params.toolName)
      if (!tool || tool.definitionHash !== params.expectedDefinitionHash) {
        throw new DaemonError('MCP_STALE_APPROVAL', 'MCP tool definition changed since approval', {
          statusCode: 409,
        })
      }

      const capKey = buildCapabilityKey(server.id, params.toolName)
      const auth = this.buildAuthForServer(server, {
        allowedTools: [capKey],
        allowedToolHashes: { [capKey]: params.expectedDefinitionHash },
      })

      this.activeRunPermissionByServer.set(server.id, params.permissionMode)
      try {
        return await this.connectionManager.invokeTool(auth, server.id, {
          toolName: params.toolName,
          args: params.args,
          signal: params.signal,
        })
      } finally {
        this.activeRunPermissionByServer.delete(server.id)
      }
    } catch (err) {
      throw mapMcpError(err)
    }
  }

  private assertServerInRunScope(server: McpServerConfig, botId: string, workspacePath: string | null): void {
    if (server.scope.kind === 'user') return
    if (server.scope.kind === 'bot' && server.scope.botId === botId) return
    if (server.scope.kind === 'workspace' && workspacePath && server.scope.workspaceId === deriveWorkspaceId(workspacePath)) {
      return
    }
    throw new DaemonError('MCP_FORBIDDEN', 'MCP server is outside the current bot/workspace scope', {
      statusCode: 403,
    })
  }

  /**
   * Runs inside the DELETE /bots/:id SQLite transaction to remove bot-scoped MCP servers.
   * Returns affected server IDs so connections can be torn down after commit.
   */
  archiveMcpForBotInTx(botId: string): string[] {
    const rows = this.db.sqlite
      .prepare("SELECT id FROM mcp_servers WHERE scope_kind = 'bot' AND bot_id = ?")
      .all(botId) as Array<{ id: string }>
    if (rows.length === 0) return []
    const now = new Date().toISOString()
    this.db.sqlite
      .prepare(
        `UPDATE approvals
         SET status = 'revoked', resolved_at = ?, decision_meta_json = ?
         WHERE id IN (
           SELECT b.approval_id
           FROM mcp_approval_bindings b
           JOIN mcp_servers s ON s.id = b.server_id
           WHERE s.scope_kind = 'bot' AND s.bot_id = ?
         ) AND status IN ('pending', 'resolving')`,
      )
      .run(now, JSON.stringify({ reason: 'bot_archived' }), botId)
    this.db.sqlite
      .prepare("DELETE FROM mcp_servers WHERE scope_kind = 'bot' AND bot_id = ?")
      .run(botId)
    return rows.map((r) => r.id)
  }

  async invalidateBotConnections(serverIds: string[]): Promise<void> {
    for (const id of serverIds) {
      this.capabilitiesCache.delete(id)
      await this.connectionManager.disconnect(id)
    }
  }

  async close(): Promise<void> {
    this.capabilitiesCache.clear()
    await this.connectionManager.close()
    this.mcpHandle.close()
  }
}
