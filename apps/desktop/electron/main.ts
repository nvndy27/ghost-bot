import { installedAgentClis, locateAgentCli } from './agent-cli.js'
import { openProjectSystemTerminal, selectSystemTerminal, systemTerminalInstalled } from './project-system-terminal.js'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { readNativeTerminalInstall, type NativeTerminalMode } from '@ghost-bot/shared-types/native-terminal-policy'
import { locateAntigravityCli, openAntigravityTerminal } from './antigravity-terminal.js'
import { addAccount, cancelSignIn, readIdentities, removeAccount, renameAccount, selectAccount, signInAgain } from './accounts.js'
import { readAccounts, type AccountsState } from '@ghost-bot/shared-types/accounts'
import { readTeamAvatarImage } from './team-avatar-image.js'
import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmod, constants as fsConstants, lstat, mkdtemp, open, realpath, rm } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, session, shell, net } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { configureV02Profile } from './v02-profile.js'
import { ANTIGRAVITY_CONNECT_MS, askAgainOnTimeout, DAEMON_TIMEOUT, encodeDaemonBody, RUN_REQUEST_MS, steerRequest } from './daemon-request.js'
import { locateWindowsCli, windowsCliFolders, windowsHostEnv } from '@ghost-bot/shared-types/windows-tools'
import { canSelfUpdate, pickUpdate, RELEASES_API, updaterPendingDir, type AvailableUpdate } from './update-check.js'
import { computeNextZoomLevel, resolveZoomShortcutAction } from './zoom.js'
import { readAgentUsage } from './agent-usage.js'
import { listAgentSessions } from './agent-sessions.js'
import { ProjectList } from '@ghost-bot/shared-types/project-registry'
import { CONFIRM_URL, MODE_QUESTIONS, questionBackground, questionHtml, removeProjectQuestion, removeWorktreeQuestion, type CommandMode, type Question } from './mode-confirm.js'
import { PERMISSION_LABELS, Permissions, readPermissions, skipsGitConfirm, toConfirm, writePermissions } from './permissions.js'
import { registerProjectHandlers } from './project-registry.js'
import * as gitCreate from './git-create.js'
import { readFilePreview } from './file-preview.js'
import { createTerminalFixtureRoot, terminalFixtureEnabled, TerminalFixtureController } from './terminal-fixture.js'
import { WorkspaceRuntimeCatalog } from '@ghost-bot/shared-types/cli-fixture'
import { ActivityAdvance, ActivityLane, ActivityProjection, ActivityReset } from '@ghost-bot/shared-types/activity'
import { createCliFixtureRoot, registerCliFixture } from './cli-fixture.js'
import { WorkspaceBrowserController } from './workspace-browser/controller.js'
import { parseBrowserUrl } from './workspace-browser/network.js'
import {
  AntigravityStatusSchema,
  ClaudePlanStatusSchema,
  AppearanceSettingsSchema,
  AppInfoResponseSchema,
  AppSettingsPatchSchema,
  AppSettingsSchema,
  BotIdParamsSchema,
  BotIdSchema,
  BotRecordSchema,
  BotsListResponseSchema,
  CancelRunResponseSchema,
  SteerRunResponseSchema,
  CreateBotInputSchema,
  CreateKnowledgeCollectionInputSchema,
  CreateMemoryIpcInputSchema,
  RememberCorrectionInputSchema, RememberCorrectionDecisionSchema, RememberCorrectionResponseSchema,
  CreateSessionInputSchema,
  DailySummaryResponseSchema, DailySummaryDismissSchema, DailySummaryDismissedSchema,
  DaemonHealthResponseSchema,
  DaemonStartupNoticeSchema,
  AccountIdentitiesSchema, AccountIdSchema, AccountProviderSchema, AccountsStateSchema, type AccountProviderDto,
  EmptyParamsSchema,
  GetMcpPromptInputSchema,
  GetMcpPromptResponseSchema,
  IPC_CHANNELS,
  CreateTeamIpcInputSchema,
  ListTeamMessagesIpcInputSchema,
  ListTeamsInputSchema,
  PreviewTeamPlanIpcInputSchema,
  GenerateTeamPlanInputSchema,
  RunLiveTeamPlanSchema, CancelLiveTeamPlanSchema, PreparedLiveTeamPlanSchema,
  ReviewGeneratedTeamPlanSchema,
  DiscardGeneratedTeamPlanSchema,
  GeneratedTeamPlanDtoSchema,
  GeneratedTeamPlanReviewDtoSchema,
  StartTeamRunIpcInputSchema,
  TeamIdParamSchema,
  TeamAvatarPickResponseSchema,
  TeamMemberRoutingKeySchema,
  CancelPrivateTaskInputSchema,
  CancelPrivateTaskResponseSchema,
  DelegateTeamTaskInputSchema,
  ListPrivateTasksInputSchema,
  ListPrivateTasksResponseSchema,
  PrivateTaskChatRecordSchema,
  TeamDiscussionCancelSchema,
  TeamDiscussionCancelResponseSchema,
  TeamDiscussionListSchema,
  TeamDiscussionSendSchema,
  TeamDiscussionPageSchema,
  TeamDiscussionTurnSchema,
  TeamMemberRoutingDtoSchema,
  SetTeamMemberRoutingSchema,
  TeamRecordDtoSchema,
  TeamRunIdParamSchema,
  TeamPlanPreviewDtoSchema,
  TeamRunDtoSchema,
  TeamTaskDtoSchema,
  TeamStartRunResponseDtoSchema,
  TeamDiagnosticsDtoSchema,
  TeamAggregateUsageDtoSchema,
  TeamRunApprovalDtoSchema,
  TeamMessageDtoSchema,
  UpdateTeamIpcInputSchema,
  UpdateTeamMembersIpcInputSchema,
  CreateRoutineIpcInputSchema,
  ImportRoutineIpcInputSchema,
  ListRoutineNotificationsIpcInputSchema,
  ListRoutinesIpcInputSchema,
  RoutineCountParamSchema,
  RoutineNotificationParamSchema,
  RoutineScopeParamSchema,
  RoutineTaskParamSchema,
  TriggerRoutineIpcInputSchema,
  UpdateRoutineIpcInputSchema,
  RoutineRecordDtoSchema,
  RoutineTaskDtoSchema,
  RoutineTriggerResponseDtoSchema,
  RoutinePreviewDtoSchema,
  RoutineDiagnosticsDtoSchema,
  RoutineSimulationDtoSchema,
  RoutineStatsDtoSchema,
  SidebarOrganizationSchema,
  UpdateSidebarOrganizationInputSchema,
  RoutineImportPreviewDtoSchema,
  RoutineImportCommitDtoSchema,
  RoutineExportBundleDtoSchema,
  RoutineNotificationDtoSchema,
  ComputerUseCapabilitiesDtoSchema,
  CreateComputerUseSessionInputSchema,
  ComputerUseSessionDtoSchema,
  ListComputerUseSessionsInputSchema,
  ComputerUseSessionIdParamSchema,
  ComputerUseSessionListParamSchema,
  ComputerUseObserveInputSchema,
  ComputerUseObservationDtoSchema,
  RequestComputerUseApprovalInputSchema,
  ComputerUseApprovalDtoSchema,
  ResolveComputerUseApprovalInputSchema,
  ExecuteComputerUseActionInputSchema,
  ExecuteComputerUseActionResultDtoSchema,
  ComputerUseLedgerEntryDtoSchema,
  ComputerUseEmergencyStopInputSchema,
  SecretStoreStatusDtoSchema,
  ListMcpServerSecretsResponseSchema,
  SetMcpServerSecretInputSchema,
  DeleteMcpServerSecretInputSchema,
  TerminalCapabilitiesDtoSchema,
  TerminalCommandDtoSchema,
  RequestTerminalCommandInputSchema,
  ResolveTerminalCommandInputSchema,
  TerminalCommandIdParamSchema,
  ListTerminalCommandsInputSchema,
  LocalSkillDtoSchema,
  DiscoverLocalSkillsInputSchema,
  SkillIdParamSchema,
  SetSkillEnabledInputSchema,
  OpenClawStatusDtoSchema,
  OllamaStatusDtoSchema,
  ClaudeStatusDtoSchema,
  SetClaudeCredentialInputSchema,
  SetClaudeAuthInputSchema,
  GeminiStatusDtoSchema,
  SetGeminiCredentialInputSchema,
  WorkspaceAuthorizeReadInputSchema,
  WorkspaceContextIpcResponseSchema,
  WorkspaceBrowserBoundsSchema,
  WorkspaceBrowserCommandSchema,
  WorkspaceCreateEntryIpcInputSchema,
  WorkspaceCreateEntryIpcResponseSchema,
  WorkspaceDeleteFileIpcInputSchema,
  WorkspaceDeleteFileIpcResponseSchema,
  WorkspaceGitInspectSchema,
  WorkspaceGitOperationSchema,
  WorkspaceGitResponseSchema,
  WorkspaceOutputCancelInputSchema,
  WorkspaceOutputCancelResponseSchema,
  WorkspaceOutputQuerySchema,
  WorkspaceOutputResponseSchema,
  WorkspaceRenameEntryIpcInputSchema,
  WorkspaceRenameEntryIpcResponseSchema,
  WorkspaceListDirectoryIpcInputSchema,
  WorkspaceListDirectoryIpcResponseSchema,
  WorkspaceReadFileIpcInputSchema,
  WorkspaceDiscoveryOperationSchema,
  WorkspacePreviewInputSchema,
  WorkspacePreviewResultSchema,
  WorkspaceSearchInputSchema,
  WorkspaceSearchResultSchema,
  WorkspaceReadFileIpcResponseSchema,
  WorkspaceSaveFileIpcInputSchema,
  WorkspaceSaveFileIpcResponseSchema,
  WorkspaceSelectorIpcSchema,
  SetGeminiAuthInputSchema,
  KimiStatusDtoSchema,
  LocalOpenAiCompatStatusDtoSchema,
  SetLocalCompatConfigInputSchema,
  OpenRouterStatusDtoSchema,
  SetOpenRouterCredentialInputSchema,
  SetOpenRouterAuthInputSchema,
  ImportAvatarSvgInputSchema,
  ImportAvatarSvgResponseSchema,
  IngestKnowledgeTextInputSchema,
  KnowledgeCollectionDtoSchema,
  KnowledgeDocumentDtoSchema,
  KnowledgeIdParamSchema,
  KnowledgeIpcIdSchema,
  ListKnowledgeCollectionsInputSchema,
  ListKnowledgeDocsInputSchema,
  ListKnowledgeDocsResponseSchema,
  ListMcpServersInputSchema,
  ListMcpServersResponseSchema,
  ListMemoriesIpcInputSchema,
  ListMemoriesResponseSchema,
  ListMessagesParamsSchema, ChatSearchRequestSchema, ChatSearchResponseSchema,
  ListRunEventsParamsSchema,
  AgentIdParamsSchema,
  DeleteArchivedSessionsResponseSchema,
  DeleteSessionResponseSchema,
  ListSessionsParamsSchema,
  McpCapabilitySnapshotDtoSchema,
  McpConnectionStatusDtoSchema,
  McpIpcIdSchema,
  McpServerDtoSchema,
  McpServerIdParamSchema,
  MemoryIpcIdSchema,
  MemoryIdParamSchema,
  MemoryRecordDtoSchema,
  MessagesListResponseSchema,
  PickAndIngestKnowledgeFileInputSchema,
  ProviderSummarySchema,
  ReadMcpResourceInputSchema,
  ReadMcpResourceResponseSchema,
  RegisterMcpServerIpcInputSchema,
  RenameSessionInputSchema,
  ReplaceKnowledgeDocTextInputSchema,
  ResolveApprovalInputSchema,
  ResolveApprovalResponseSchema,
  ResolveKnowledgeCitationInputSchema,
  ResolveKnowledgeCitationResponseSchema,
  RetryRunInputSchema,
  RunEventsResponseSchema,
  RunIdParamsSchema,
  RunRecordSchema,
  RuntimeSnapshotParamsSchema,
  SetMcpServerEnabledInputSchema,
  UpdateMcpServerIpcInputSchema,
  RuntimeSnapshotSchema,
  CodexVerifyResultSchema,
  SearchKnowledgeDocsInputSchema,
  SearchKnowledgeDocsResponseSchema,
  SearchMemoriesIpcInputSchema,
  SearchMemoriesResponseSchema,
  SessionIdParamsSchema,
  SessionIdSchema,
  SessionInspectionResponseSchema,
  SessionRecordSchema,
  SessionsListResponseSchema,
  SetActiveBotParamsSchema,
  SetActiveSessionInputSchema,
  StartRunInputSchema,
  StartRunResponseSchema,
  UpdateBotInputSchema,
  UpdateKnowledgeDocInputSchema,
  UpdateMemoryIpcInputSchema,
  WorkspacePickResponseSchema,
} from '@ghost-bot/shared-types/ipc'
import { z } from 'zod'
import {
  isAllowedNavigationUrl,
  isAuthorizedIpcContext,
  validateLoopbackDevUrl,
} from './security.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const appRoot = resolve(__dirname, '..')
const repoRoot = resolve(appRoot, '..', '..')
const devOrigin = validateLoopbackDevUrl(process.env.GHOST_BOT_DEV_URL ?? '')
const distIndexPath = join(appRoot, 'dist', 'index.html')
const distIndexUrl = pathToFileURL(distIndexPath).href

let mainWindow: BrowserWindow | null = null
let workspaceBrowser: WorkspaceBrowserController | null = null
let daemonChild: ChildProcessWithoutNullStreams | null = null
let runtimeDir = ''
let daemonSocketPath = ''
const windows = process.platform === 'win32'
// Terminals and the daemon inherit this; the person's own PATH still comes first.
if (windows) process.env.PATH = [process.env.PATH, ...windowsCliFolders(homedir())].join(';')
let windowsSmokeRoot: string | undefined
let daemonToken = ''
let quitting = false
let installingUpdate = false
const cliFixtureRequested = process.argv.includes('--ghost-v24-runtime-fixture')
const activityDemoRequested = process.argv.includes('--ghost-v26-activity-demo')
const workspaceFixtureRequested = activityDemoRequested || process.argv.includes('--ghost-v25-workspace-fixture')
if ((cliFixtureRequested || workspaceFixtureRequested) &&
    (process.env.GHOST_BOT_DEV_URL || terminalFixtureEnabled() || (cliFixtureRequested && workspaceFixtureRequested))) {
  throw new Error('Fixture requires its own local window')
}
if (windows && (cliFixtureRequested || workspaceFixtureRequested || terminalFixtureEnabled())) {
  throw new Error('Workspace fixtures run on Linux only.')
}
const cliFixtureRoot = cliFixtureRequested ? createCliFixtureRoot() : undefined
const terminalFixtureRoot = (terminalFixtureEnabled() || workspaceFixtureRequested) ? createTerminalFixtureRoot() : undefined
const fixtureRoot = cliFixtureRoot ?? terminalFixtureRoot
const activityDemoRoot = activityDemoRequested ? createCliFixtureRoot() : undefined
let terminalFixture: TerminalFixtureController | undefined
const workspaceTerminalReviewRequested = process.argv.includes('--ghost-native-terminal-review')
let workspaceTerminalRoot: string | undefined
let nativeTerminalMode: NativeTerminalMode | undefined
let terminalStopped = false
let fixtureQuit: Promise<void> | undefined

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('gtk-version', '3')
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto')
}

function buildCspHeader(): string {
  if (devOrigin) {
    const wsOrigin = devOrigin.replace(/^http:/, 'ws:')
    return [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline' ${devOrigin}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "media-src blob:",
      `connect-src 'self' ${devOrigin} ${wsOrigin}`,
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join('; ')
  }
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "media-src blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}

function isAuthorizedSender(event: IpcMainInvokeEvent): boolean {
  const win = mainWindow
  return isAuthorizedIpcContext(
    {
      senderMatchesWindow: Boolean(win && !win.isDestroyed() && event.sender === win.webContents),
      frameMatchesMainFrame: Boolean(
        win && !win.isDestroyed() && event.senderFrame === win.webContents.mainFrame,
      ),
      frameUrl: event.senderFrame?.url,
    },
    devOrigin,
    distIndexUrl,
  )
}

const hostHome = (!windows && process.env.HOME?.trim()) || homedir()
const hostXdgConfigHome = process.env.XDG_CONFIG_HOME?.trim()
const hostCodexHome = process.env.CODEX_HOME?.trim()
const hostCodexProfileDir = process.env.GHOST_BOT_CODEX_PROFILE_DIR?.trim()
const hostRuntimeMode = process.env.GHOST_BOT_RUNTIME_MODE
const hostSecretStoreMode = process.env.GHOST_SECRET_STORE_MODE

// Added accounts. Mock and fixture runs never see them.
const accountsRoot = fixtureRoot || nativeTerminalMode === 'review' || hostRuntimeMode === 'mock'
  ? undefined : join(hostHome, '.config', 'ghost-bot', 'accounts')
if (accountsRoot) process.env.GHOST_BOT_ACCOUNTS_DIR = accountsRoot
else delete process.env.GHOST_BOT_ACCOUNTS_DIR

const codexProfileDir = hostCodexProfileDir || hostCodexHome ||
  join(hostXdgConfigHome || join(hostHome, '.config'), 'ghost-bot', 'codex-profile')

const hostCli = (cli: 'claude' | 'antigravity', name: string) =>
  (windows && locateWindowsCli(cli, hostHome)) || join(hostHome, '.local', 'bin', windows ? name + '.exe' : name)

async function startDaemon(profile: ReturnType<typeof configureV02Profile>): Promise<void> {
  if (windows) {
    daemonSocketPath = '\\\\.\\pipe\\ghost-bot-' + randomBytes(16).toString('hex')
  } else {
    const baseRuntime = process.env.XDG_RUNTIME_DIR || tmpdir()
    runtimeDir = await mkdtemp(join(baseRuntime, 'ghost-v02-rt-'))
    await chmod(runtimeDir, 0o700)
    daemonSocketPath = join(runtimeDir, 'daemon.sock')
  }
  daemonToken = randomBytes(32).toString('hex')
  const daemonEntry = app.isPackaged
    ? join(process.resourcesPath, 'daemon', 'daemon.mjs')
    : join(repoRoot, 'apps', 'daemon', 'src', 'index.ts')
  const daemonCwd = app.isPackaged ? process.resourcesPath : repoRoot

  const runtimeMode = fixtureRoot || nativeTerminalMode === 'review' || hostRuntimeMode === 'mock' ? 'mock' : 'codex'
  const secretStoreMode =
    fixtureRoot || runtimeMode === 'mock' || hostSecretStoreMode === 'unavailable'
      ? 'unavailable'
      : hostSecretStoreMode
  const child = spawn(process.execPath, [daemonEntry], {
    cwd: daemonCwd,
    env: {
      ...(windows ? windowsHostEnv() : {}),
      PATH: process.env.PATH,
      HOME: profile.home,
      XDG_CONFIG_HOME: profile.config,
      XDG_DATA_HOME: profile.data,
      XDG_CACHE_HOME: profile.cache,
      GHOST_BOT_DATA_DIR: profile.data,
      DISPLAY: process.env.DISPLAY,
      WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
      DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
      ELECTRON_RUN_AS_NODE: '1',
      GHOST_BOT_DAEMON_TOKEN: daemonToken,
      GHOST_BOT_DAEMON_SOCKET: daemonSocketPath,
      GHOST_BOT_RUNTIME_MODE: runtimeMode,
      ...(secretStoreMode ? { GHOST_SECRET_STORE_MODE: secretStoreMode } : {}),
      ...(runtimeMode === 'codex'
        ? {
            GHOST_BOT_CODEX_PROFILE_DIR: codexProfileDir,
            GHOST_BOT_HOST_HOME: hostHome,
            ...(accountsRoot ? { GHOST_BOT_ACCOUNTS_DIR: accountsRoot } : {}),
            GHOST_BOT_ANTIGRAVITY_CLI: hostCli('antigravity', 'agy'),
            GHOST_BOT_CLAUDE_CLI: hostCli('claude', 'claude'),
          }
        : {}),
      ...(terminalFixtureRoot ? { GHOST_V23_PTY_ROOT: terminalFixtureRoot } : {}),
      ...(workspaceTerminalRoot && nativeTerminalMode ? {
        GHOST_WORKSPACE_PTY_ROOT: workspaceTerminalRoot,
        GHOST_WORKSPACE_PTY_MODE: nativeTerminalMode,
      } : {}),
      ...(activityDemoRoot ? { GHOST_V26_ACTIVITY_ROOT: activityDemoRoot } : {}),
      ...(cliFixtureRoot ? { GHOST_V24_FIXTURE_ROOT: cliFixtureRoot } : {}),
      ...(process.env.GHOST_CU_ENABLE_TEST_FIXTURE === '1'
        ? { GHOST_CU_ENABLE_TEST_FIXTURE: '1' }
        : {}),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  daemonChild = child
  // Only classified startup messages are relayed; drain legacy child diagnostics.
  child.stderr.resume()
  child.stdin.on('error', () => { /* child may exit before its IPC is closed */ })

  await new Promise<void>((resolveReady, rejectReady) => {
    const reasons = {
      'profile-in-use': 'Another Ghost Bot process is using this profile. Close the other Ghost Bot window, then try again.',
      'storage-unavailable': 'Ghost Bot could not open its local data. No profile reset was performed.',
      'socket-unavailable': 'Ghost Bot could not connect to its local background process.',
      unknown: 'The Ghost Bot background process could not initialize.',
    }
    const rl = createInterface({ input: child.stdout })
    const cleanup = () => {
      clearTimeout(timeout)
      rl.close()
      child.off('close', onClose)
      child.off('error', onError)
    }
    const onError = (error: Error) => { cleanup(); rejectReady(error) }
    const onClose = (code: number | null) => {
      cleanup()
      rejectReady(new Error(`Daemon exited before startup finished (code ${code ?? 'unknown'}).`))
    }
    const timeout = setTimeout(() => {
      cleanup()
      rejectReady(new Error('Daemon startup timed out.'))
    }, 10_000)
    child.once('close', onClose)
    child.once('error', onError)
    rl.on('line', line => {
      let value: unknown
      try { value = JSON.parse(line) } catch { return }
      const parsed = DaemonStartupNoticeSchema.safeParse(value)
      if (!parsed.success) return
      cleanup()
      if (parsed.data.event === 'daemon.failed') {
        rejectReady(new Error(reasons[parsed.data.reason]))
      } else if (parsed.data.address === daemonSocketPath) {
        resolveReady()
      } else {
        rejectReady(new Error('Daemon reported a different local endpoint.'))
      }
    })
  })

  child.on('exit', (code) => {
    if (!quitting) {
      console.error(`Daemon exited unexpectedly (code=${code ?? 'unknown'}); shutting down.`)
      quitting = true
      if (workspaceFixtureRequested) {
        daemonChild = null
        workspaceBrowser?.closeAll()
        void stopFixture().finally(() => app.exit(1))
      } else {
        app.exit(1)
      }
    }
  })
}

async function stopDaemon(): Promise<void> {
  const child = daemonChild
  daemonChild = null
  if (child && child.exitCode === null && child.signalCode === null) {
    await new Promise<void>((resolveStop) => {
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // ignore
        }
        resolveStop()
      }, 2000)

      child.once('close', () => {
        clearTimeout(killTimer)
        resolveStop()
      })

      try {
        // EOF is the daemon's graceful shutdown request; an immediate OS signal can
        // race the Electron-as-Node teardown. The watchdog above still bounds exit.
        child.stdin.end()
      } catch {
        clearTimeout(killTimer)
        resolveStop()
      }
    })
  }
  if (activityDemoRoot) await rm(activityDemoRoot, { recursive: true, force: true }).catch(() => undefined)
  if (runtimeDir) {
    const dir = runtimeDir
    runtimeDir = ''
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** A bot's browser: starting its worker, its session and its first tab may take 15 s each. Giving up sooner leaves one open that the window does not know. */
const BOT_BROWSER_MS = 60_000

function queryDaemon<T>(
  path: string,
  schema: z.ZodType<T>,
  options?: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown; timeoutMs?: number },
): Promise<T> {
  return new Promise((resolveReq, rejectReq) => {
    const payload = encodeDaemonBody(options?.body)
    const req = httpRequest(
      {
        socketPath: daemonSocketPath,
        // Desktop RPCs are short local calls; do not hold keep-alive sockets across quit.
        agent: false,
        path,
        method: options?.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${daemonToken}`,
          ...(payload !== undefined
            ? {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Length': Buffer.byteLength(payload, 'utf8'),
              }
            : {}),
        },
        timeout: options?.timeoutMs ?? 5000,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8')
          try {
            const parsed = JSON.parse(raw) as unknown
            if ((res.statusCode ?? 500) >= 400) {
              const errMsg =
                parsed &&
                typeof parsed === 'object' &&
                'message' in parsed &&
                typeof (parsed as { message?: unknown }).message === 'string'
                  ? (parsed as { message: string }).message
                  : `Daemon error ${res.statusCode}`
              rejectReq(new Error(errMsg))
              return
            }
            resolveReq(schema.parse(parsed))
          } catch (err) {
            rejectReq(err)
          }
        })
      },
    )
    req.on('error', rejectReq)
    req.on('timeout', () => {
      req.destroy(new Error(DAEMON_TIMEOUT))
    })
    if (payload !== undefined) req.write(payload)
    req.end()
  })
}

let projectNavigationEpoch = 0
function systemTerminalAvailable() {
  return !fixtureRoot && nativeTerminalMode !== 'review' && !devOrigin && !quitting && systemTerminalInstalled()
}

// Read on every use, so a change in Settings applies to the next action.
const permissionsFile = () => join(app.getPath('userData'), 'permissions.json')
const allowed = () => readPermissions(permissionsFile())
const preApproved = (response: number) => Promise.resolve({ response, checkboxChecked: false })

/** Asks in a window of Main's own: the page that asked for the action can never answer. */
async function askInOwnWindow(parent: BrowserWindow, question: Question) {
  // Only picks the colours; any other answer from the page means dark.
  const light = await parent.webContents.executeJavaScript('document.documentElement.dataset.theme').catch(() => '') === 'light'
  const [width, height] = question.size
  const box = new BrowserWindow({
    parent, modal: true, show: false, frame: false, width, height, useContentSize: true,
    resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    backgroundColor: questionBackground(light),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  return new Promise<boolean>(resolve => {
    let accepted = false
    box.on('closed', () => resolve(accepted))
    box.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    box.webContents.on('will-navigate', (event, url) => { event.preventDefault(); accepted = url === CONFIRM_URL; box.close() })
    box.webContents.on('before-input-event', (_event, input) => { if (input.key === 'Escape') box.close() })
    box.once('ready-to-show', () => box.show())
    void box.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(questionHtml(question, light))).catch(() => box.destroy())
  })
}
const asked = async (parent: BrowserWindow, question: Question) => ({ response: await askInOwnWindow(parent, question) ? 1 : 0, checkboxChecked: false })

function registerIpcHandlers(): void {
  ipcMain.handle('ghost:workspace:agent-usage', event => {
    if (!isAuthorizedSender(event) || quitting) throw new Error('Usage request unauthorized')
    // Automated mock runs must not call the person's real accounts.
    return process.env.GHOST_BOT_RUNTIME_MODE === 'mock' ? [] : readAgentUsage()
  })
  ipcMain.handle('ghost:workspace:agent-sessions', async (event, raw) => {
    if (!isAuthorizedSender(event) || quitting) throw new Error('Session request unauthorized')
    const { projectId, all } = z.strictObject({ projectId: z.string().min(1).max(128), all: z.boolean() }).parse(raw)
    // The folder comes from the registry, never from the window.
    const { projects } = await queryDaemon('/project-registry/list', ProjectList, { method: 'POST', body: {} })
    const project = projects.find(item => item.projectId === projectId)
    return project && process.env.GHOST_BOT_RUNTIME_MODE !== 'mock' ? listAgentSessions(all ? null : project.path) : []
  })
  ipcMain.handle('ghost:permissions:get', event => {
    if (!isAuthorizedSender(event) || quitting) throw new Error('Permission request unauthorized')
    const value = allowed()
    // Automated mock runs drive the app directly; a first-run modal would block them.
    const automated = process.env.GHOST_BOT_RUNTIME_MODE === 'mock' && !process.env.GHOST_BOT_FIRST_RUN
    return { value, ask: !value && !automated }
  })
  ipcMain.handle('ghost:permissions:set', async (event, params) => {
    if (!isAuthorizedSender(event) || quitting || !mainWindow) throw new Error('Permission request unauthorized')
    const next = Permissions.parse(params)
    const added = toConfirm(allowed(), next)
    if (added.length) {
      const answer = await dialog.showMessageBox(mainWindow, {
        type: 'warning', title: 'Allow without asking?', message: 'Stop asking before these actions?',
        detail: added.map(key => '• ' + PERMISSION_LABELS[key]).join('\n') + '\n\nGit push still asks every time.',
        buttons: ['Cancel', 'Allow'], defaultId: 0, cancelId: 0, noLink: true,
      })
      if (answer.response !== 1 || quitting || !isAuthorizedSender(event)) return false
    }
    writePermissions(permissionsFile(), next)
    return true
  })
  registerProjectHandlers({
    handle: (channel, listener) => ipcMain.handle(channel, listener),
    window: () => mainWindow,
    authorized: event => !quitting && isAuthorizedSender(event),
    epoch: () => projectNavigationEpoch,
    query: queryDaemon,
    choose: async (window, defaultPath, purpose) => {
      if (workspaceFixtureRequested) {
        const result = await dialog.showMessageBox(window, {
          title: 'Register a Disposable Project', message: 'Select a disposable fixture checkout.',
          buttons: ['Cancel', 'Primary checkout', 'Linked worktree'], defaultId: 0, cancelId: 0, noLink: true,
        })
        const name = result.response === 1 ? 'checkout-a' : result.response === 2 ? 'checkout-b' : null
        return name && terminalFixtureRoot
          ? { canceled: false, filePaths: [join(terminalFixtureRoot, 'checkouts', name)] }
          : { canceled: true, filePaths: [] }
      }
      return dialog.showOpenDialog(window, {
        ...(defaultPath ? { defaultPath } : {}),
        title: purpose === 'create' ? 'Where should the new project folder go?' : defaultPath && purpose !== 'add' ? 'Re-select the registered project folder' : 'Register a Project Directory',
        properties: ['openDirectory', 'createDirectory'],
      })
    },
    git: gitCreate,
    preview: readFilePreview,
    reveal: path => shell.showItemInFolder(path),
    picture: async url => {
      if (process.env.GHOST_BOT_RUNTIME_MODE === 'mock') return null
      const response = await net.fetch(url, { signal: AbortSignal.timeout(8000) })
      const type = response.headers.get('content-type') ?? ''
      if (!response.ok || !/^image\/(png|jpeg)/.test(type)) return null
      const body = Buffer.from(await response.arrayBuffer())
      return body.length > 100_000 ? null : `data:${type.split(';')[0]};base64,${body.toString('base64')}`
    },
    openLink: async (url) => { const link = webLink(url); if (link) await shell.openExternal(link) },
    confirmWorktree: (window, folder, branch) => allowed()?.commit ? preApproved(1) : dialog.showMessageBox(window, {
      type: 'question', title: 'Create worktree?', message: `Create a worktree for ${branch}?`,
      detail: `New folder: ${folder}\n\nRepository hooks are not run.`,
      buttons: ['Cancel', 'Create worktree'], defaultId: 1, cancelId: 0, noLink: true,
    }),
    confirmWorktreeRemoval: (window, folder) => asked(window, removeWorktreeQuestion(folder)),
    confirmOtherFolder: (window, before, after) => dialog.showMessageBox(window, {
      type: 'warning', title: 'Use a different folder?', message: 'This is not the folder the project had. Use it anyway?',
      detail: `Before: ${before}\nChosen: ${after}\n\nChoose it only if it is the same project, for example a copy on another disk or a new clone. The project's terminals, Git, files and bots will use this folder.`,
      buttons: ['Cancel', 'Use this folder'], defaultId: 0, cancelId: 0, noLink: true,
    }),
    removal: {
      confirm: (window, path) => asked(window, removeProjectQuestion(path)),
      stopSessions: (projectId, remove) => terminalFixture
        ? terminalFixture.withProjectClosed(projectId, remove)
        : remove(),
    },
    systemTerminal: {
      available: systemTerminalAvailable,
      choose: selectSystemTerminal,
      locateAgent: locateAgentCli,
      confirm: (window, path, terminal, agent) => agent && allowed()?.agent ? preApproved(1) : dialog.showMessageBox(window, agent ? {
        type: 'question',
        title: `Open ${agent.name}?`,
        message: `Open ${agent.name} in ${path}?`,
        detail: `${terminal.name} opens a separate window running ${agent.program}. It uses your own ${agent.name} account and can read or change files in this folder under its own permission rules. Ghost Bot sends it no prompt and cannot see the session.`,
        buttons: ['Cancel', `Open ${agent.name}`], defaultId: 0, cancelId: 0, noLink: true,
      } : {
        type: 'question',
        title: 'Open project in system terminal?',
        message: `Open ${terminal.name} in ${path}?`,
        detail: `${terminal.name} opens a separate window for you to type commands. This does not grant terminal or file access to Ghost Chat or an AI provider.`,
        buttons: ['Cancel', 'Open terminal'],
        defaultId: 0, cancelId: 0,
      }),
      open: openProjectSystemTerminal,
    },
    confirmGitWrite: (window, ticket) => {
      if (skipsGitConfirm(allowed(), ticket.operation)) return preApproved(1)
      const verb = { stage: 'Stage', 'stage-all': 'Stage all', unstage: 'Unstage', commit: 'Commit', push: 'Push' }[ticket.operation]
      const destination = ticket.remote
        ? `\nRemote: ${ticket.remote}\nRemote branch: ${ticket.branch}\nCurrent remote commit: ${ticket.remoteHead ?? 'Branch does not exist'}${ticket.outgoing ? `\nCommits to publish: ${ticket.outgoing.count}${ticket.outgoing.subjects.map(subject => `\n  • ${subject || '(no subject)'}`).join('')}${ticket.outgoing.count > ticket.outgoing.subjects.length ? '\n  …' : ''}` : ''}`
        : ''
      return dialog.showMessageBox(window, {
        type: ticket.operation === 'push' ? 'warning' : 'question',
        title: `Confirm Git ${verb.toLowerCase()}`,
        message: ticket.operation === 'push' ? 'Publish this commit to GitHub?' : `${verb} in this checkout?`,
        detail: `Folder: ${ticket.folder}\nBranch: ${ticket.branch ?? 'Detached HEAD'}\nLocal commit: ${ticket.head ?? 'No commits'}${destination}\n\n${ticket.description}`,
        buttons: ['Cancel', verb], defaultId: 0, cancelId: 0, noLink: true,
      })
    },
    confirmSharedRules: (window,preview,selected)=>dialog.showMessageBox(window,{
      type:'warning',message:`Write the previewed rules to ${selected}?`,detail:preview.root+'\n'+selected+' (update only)\n'+preview.files.filter(f=>f.file!==selected).map(f=>f.file+' (not written)').join('\n')+'\nNo Git commit or provider call is made.',
      buttons:['Cancel','Write'],defaultId:0,cancelId:0,noLink:true
    }),
    confirmFileSave: (window, root, relativePath) => allowed()?.save ? preApproved(1) : dialog.showMessageBox(window, {
      type: 'question',
      title: 'Save workspace file?',
      message: 'Save changes to this file?',
      detail: relativePath + '\nProject folder: ' + root + '\n\nThis saves this file only. It does not grant Ghost Chat or a provider any access.',
      buttons: ['Cancel', 'Save file'], defaultId: 0, cancelId: 0, noLink: true,
    }),
    consent: (window, path) => allowed()?.terminal ? preApproved(1) : dialog.showMessageBox(window, {
      type: 'warning',
      title: 'Trust Workspace for Human Shells',
      message: 'Allow manual terminals to start in this folder?',
      detail: path + '\n\nA terminal runs with your operating-system access. This permits manual shell startup in this folder only, not AI access. Remembering your choice applies while the folder identity can be verified; revoke it in Trusted Workspaces.',
      buttons: ['Cancel', 'Allow for This Session', 'Remember This Folder'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    }),
  })
  ipcMain.handle('ghost:workspace:runtime-catalog', (event, params) => {
    if (!isAuthorizedSender(event) || quitting) throw new Error('Workspace request unauthorized')
    EmptyParamsSchema.parse(params)
    return queryDaemon('/workspace/runtime-catalog', WorkspaceRuntimeCatalog)
  })
  // Windows draws <select> lists from the native theme, not CSS: keep it on the app's theme.
  ipcMain.handle('ghost:app:theme', (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const theme = (params as { theme?: unknown } | null)?.theme
    nativeTheme.themeSource = theme === 'light' || theme === 'system' ? theme : 'dark'
  })

  ipcMain.handle('ghost:workspace:window-maximized', (event, params) => {
    if (!isAuthorizedSender(event) || quitting) throw new Error('Window request unauthorized')
    EmptyParamsSchema.parse(params)
    return mainWindow?.isMaximized() ?? false
  })
  ipcMain.handle('ghost:workspace:window-action', (event, params) => {
    const win = mainWindow
    if (!win || !isAuthorizedSender(event) || quitting || !win.isFocused()) throw new Error('Window request unauthorized')
    const { action } = z.strictObject({ action: z.enum(['minimize', 'toggle-maximize', 'close']) }).parse(params)
    if (action === 'minimize') win.minimize()
    else if (action === 'close') win.close()
    else if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  let terminalPreviewPending = false
  let terminalPreviewProcess: ReturnType<typeof spawn> | undefined
  ipcMain.handle('ghost:workspace:terminal-preview', async (event, ...args: unknown[]) => {
    if (!isAuthorizedSender(event) || args.length !== 0) throw new Error('Unauthorized IPC request')
    if (process.platform !== 'linux' || app.isPackaged || fixtureRoot || devOrigin || quitting) {
      throw new Error('The disposable terminal preview is only available in the Linux development build.')
    }
    if (terminalPreviewPending || terminalPreviewProcess) return 'already-open'
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner || !owner.isFocused()) return 'cancelled'
    terminalPreviewPending = true
    try {
      const choice = await dialog.showMessageBox(owner, {
        type: 'question',
        title: 'Ghost Terminal preview',
        message: 'Open a disposable Ghost Terminal window?',
        detail: 'This opens an integrated shell in a test checkout only. No real project, chat or account is passed. The shell still has your normal Linux user permissions.',
        buttons: ['Cancel', 'Open preview'],
        defaultId: 0,
        cancelId: 0,
      })
      if (choice.response !== 1 || quitting || owner.isDestroyed() || !isAuthorizedSender(event)) return 'cancelled'
      const child = spawn('/usr/bin/dbus-run-session', ['--', process.execPath, fileURLToPath(import.meta.url), '--ghost-v23-terminal-fixture'], {
        cwd: appRoot,
        env: {
          PATH: '/usr/bin:/bin', HOME: hostHome, LANG: 'C.UTF-8',
          XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
          DISPLAY: process.env.DISPLAY, XAUTHORITY: process.env.XAUTHORITY,
        },
        detached: true,
        stdio: 'ignore',
        shell: false,
      })
      terminalPreviewProcess = child
      child.once('close', () => { if (terminalPreviewProcess === child) terminalPreviewProcess = undefined })
      await new Promise<void>((resolve, reject) => {
        child.once('error', () => {
          if (terminalPreviewProcess === child) terminalPreviewProcess = undefined
          reject(new Error('Could not start the disposable Ghost Terminal preview.'))
        })
        child.once('spawn', resolve)
      })
      child.unref()
      return 'started'
    } finally {
      terminalPreviewPending = false
    }
  })

  ipcMain.handle(IPC_CHANNELS.APP_INFO, (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    return AppInfoResponseSchema.parse({
      name: 'ghost-bot',
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      sandboxed: true,
      systemTerminalAvailable: systemTerminalAvailable(),
      agentClis: systemTerminalAvailable() || nativeTerminalMode === 'daily' ? installedAgentClis() : [],
      terminalPreviewAvailable: process.platform === 'linux' && !app.isPackaged && !fixtureRoot && !devOrigin,
    })
  })

  let availableUpdate: AvailableUpdate | null = null
  let downloadedUpdate: string | null = null
  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    if (!app.isPackaged) return null
    try {
      const response = await net.fetch(RELEASES_API, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10_000) })
      if (response.ok) availableUpdate = pickUpdate(await response.json(), app.getVersion(), process.platform)
    } catch { /* Offline or rate limited: keep the last answer. */ }
    return availableUpdate && { version: availableUpdate.version, ready: availableUpdate.version === downloadedUpdate }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_OPEN, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    const update = availableUpdate
    if (!update) return
    // The installed Windows app and the Fedora RPM replace themselves; anything else opens the release page.
    if (update.url === update.page || !canSelfUpdate(process.platform, process.resourcesPath, process.env)) return void await shell.openExternal(update.page)
    try {
      const { autoUpdater } = (await import('electron-updater')).default
      autoUpdater.autoDownload = false
      autoUpdater.autoInstallOnAppQuit = false
      if (downloadedUpdate !== update.version) {
        // latest.yml (latest-linux.yml for the RPM) sits beside the installer and carries the checksum the download is checked against.
        autoUpdater.setFeedURL({ provider: 'generic', url: new URL('.', update.url).href })
        await autoUpdater.checkForUpdates()
        await autoUpdater.downloadUpdate()
        downloadedUpdate = update.version
        return 'ready' as const
      }
      const answer = await dialog.showMessageBox({
        type: 'question', buttons: ['Restart and update', 'Later'], defaultId: 1, cancelId: 1,
        message: `Install Ghost Bot ${update.version} now?`, detail: 'Ghost Bot closes and opens again. Running terminals stop and unsaved files are lost.',
      })
      if (answer.response === 0) { installingUpdate = true; autoUpdater.quitAndInstall(true, true) }
      return 'ready' as const
    } catch (error) {
      console.error('Automatic update failed:', error instanceof Error ? error.message : error)
      await shell.openExternal(update.page)
    }
  })

  ipcMain.handle(IPC_CHANNELS.DAEMON_HEALTH, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    return queryDaemon('/health', DaemonHealthResponseSchema)
  })

  ipcMain.handle(IPC_CHANNELS.PROVIDERS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    return queryDaemon('/providers', z.array(ProviderSummarySchema), { timeoutMs: 15_000 })
  })

  ipcMain.handle(IPC_CHANNELS.BOTS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    return queryDaemon('/bots', BotsListResponseSchema)
  })

  // Auto is asked once and remembered; Skip permissions is asked every time it is turned on.
  async function confirmCommandMode(event: Electron.IpcMainInvokeEvent, mode: CommandMode) {
    if (mode === 'auto' && allowed()?.auto) return
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || !win.isFocused()) throw new Error('Focus Ghost Bot before choosing this permission mode.')
    if (!await askInOwnWindow(win, MODE_QUESTIONS[mode]) || !isAuthorizedSender(event)) throw new Error('Permission mode not changed.')
    const current = allowed()
    if (mode === 'auto' && current) writePermissions(permissionsFile(), { ...current, auto: true })
  }

  ipcMain.handle(IPC_CHANNELS.BOTS_CREATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const input = CreateBotInputSchema.parse(params)
    if (input.permission === 'auto' || input.permission === 'full-access') await confirmCommandMode(event, input.permission)
    return queryDaemon('/bots', BotRecordSchema, { method: 'POST', body: input })
  })

  ipcMain.handle(IPC_CHANNELS.BOTS_UPDATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const input = UpdateBotInputSchema.parse(params)
    const { patch, id } = input
    if (patch.permission !== undefined || patch.workspacePath !== undefined || patch.runtimeId !== undefined) {
      const bots = await queryDaemon('/bots', BotsListResponseSchema)
      const previous = bots.bots.find(bot => bot.id === id)
      const targetRuntime = patch.runtimeId ?? previous?.runtimeId
      const targetPermission = patch.permission ?? previous?.permission
      if ((targetPermission === 'auto' || targetPermission === 'full-access') &&
          (targetPermission !== previous?.permission || targetRuntime !== previous?.runtimeId)) {
        await confirmCommandMode(event, targetPermission)
      }
      if (targetRuntime === 'antigravity-acp' && targetPermission === 'workspace') {
        const workspace = patch.workspacePath ?? previous?.workspacePath
        if (!workspace) throw new Error('Set a project folder before choosing Accept edits.')
        const resolved = await realpath(workspace.startsWith('~/') ? join(hostHome, workspace.slice(2)) : workspace)
        const grant = { botId: id, workspace: resolved }
        const alreadyAllowed = await queryDaemon('/antigravity/check-workspace', z.boolean(), {
          method: 'POST', body: grant,
        })
        if (!alreadyAllowed) {
          const win = BrowserWindow.fromWebContents(event.sender)
          if (!win || !win.isFocused()) throw new Error('Focus Ghost Bot before allowing Accept edits.')
          const answer = await dialog.showMessageBox(win, {
            type: 'warning',
            title: 'Antigravity: Accept edits',
            message: `Allow automatic file edits in ${resolved}?`,
            detail: 'Antigravity can read, create, overwrite or remove ordinary files in this checkout without a prompt for each edit. Shell commands, web tools and MCP stay disabled. Use a version-controlled or backed-up folder. The grant lasts only for this Ghost Bot session.',
            buttons: ['Allow edits in this folder', 'Cancel'],
            defaultId: 1, cancelId: 1,
          })
          if (answer.response !== 0 || !isAuthorizedSender(event)) throw new Error('Accept edits was not allowed.')
          const authorized = await queryDaemon('/antigravity/authorize-workspace', z.boolean(), {
            method: 'POST', body: grant, timeoutMs: 35_000,
          })
          if (!authorized) throw new Error('The Accept edits sandbox is unavailable. Reconnect Antigravity or use Read only.')
        }
      } else if (previous?.runtimeId === 'antigravity-acp') {
        await queryDaemon('/antigravity/revoke-workspace', z.literal(true), {
          method: 'POST', body: { botId: id },
        })
      }
    }
    return queryDaemon(`/bots/${encodeURIComponent(id)}`, BotRecordSchema, {
      method: 'PATCH',
      body: patch,
    })
  })

  ipcMain.handle(IPC_CHANNELS.BOTS_DUPLICATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = BotIdParamsSchema.parse(params)
    return queryDaemon(`/bots/${encodeURIComponent(id)}/duplicate`, BotRecordSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.BOTS_DELETE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = BotIdParamsSchema.parse(params)
    return queryDaemon(
      `/bots/${encodeURIComponent(id)}`,
      z.object({ deletedId: BotIdSchema, activeBotId: BotIdSchema.nullable() }),
      { method: 'DELETE' },
    )
  })

  ipcMain.handle(IPC_CHANNELS.BOTS_SET_ACTIVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const body = SetActiveBotParamsSchema.parse(params)
    return queryDaemon(
      '/settings/active-bot',
      z.object({ activeBotId: BotIdSchema.nullable() }),
      { method: 'PUT', body },
    )
  })

  ipcMain.handle(IPC_CHANNELS.AVATAR_IMPORT_SVG, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const body = ImportAvatarSvgInputSchema.parse(params)
    return queryDaemon('/avatars/import-svg', ImportAvatarSvgResponseSchema, {
      method: 'POST',
      body,
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_PICK, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    if (!mainWindow || mainWindow.isDestroyed()) {
      return WorkspacePickResponseSchema.parse({ canceled: true, path: null })
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Bot Workspace Directory',
      properties: ['openDirectory', 'createDirectory'],
    })
    const chosen = !result.canceled && result.filePaths[0] ? result.filePaths[0] : null
    return WorkspacePickResponseSchema.parse({
      canceled: result.canceled || !chosen,
      path: chosen,
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_AUTHORIZE_READ, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { botId } = WorkspaceAuthorizeReadInputSchema.parse(params)
    const context = await queryDaemon('/workspace/context', WorkspaceContextIpcResponseSchema, {
      method: 'POST',
      body: { botId },
    })
    if (!mainWindow || !context.workspaceId || !context.canonicalRoot) {
      throw new Error(context.reason ?? 'Configure a bot workspace before authorizing access')
    }
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    // A folder inside a project the person added (chosen in the system dialog then) is not chosen again;
    // any other folder still needs a yes in a system box the window cannot answer for itself.
    const root = context.canonicalRoot
    // The registry answers "busy" while its few read slots are taken; wait a moment and ask again.
    let projects: z.infer<typeof ProjectList>['projects'] = []
    for (let attempt = 0; ; attempt++) {
      try { projects = (await queryDaemon('/project-registry/list', ProjectList, { method: 'POST', body: {} })).projects; break }
      catch (error) {
        if (attempt >= 20 || !(error instanceof Error) || !error.message.includes('busy')) throw error
        await new Promise(resolve => setTimeout(resolve, 250))
      }
    }
    const inProject = projects.some(project => {
      const inside = relative(project.path, root)
      return inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))
    })
    if (!inProject) {
      const answer = await dialog.showMessageBox(mainWindow, {
        type: 'question', title: 'Allow read access?', message: 'Let this bot read its folder?',
        detail: root, buttons: ['Cancel', 'Allow read access'], defaultId: 1, cancelId: 0, noLink: true,
      })
      if (answer.response !== 1) return false
    }
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/workspace/authorize-read', z.literal(true), {
      method: 'POST',
      body: { botId, workspaceId: context.workspaceId, selectedRoot: root },
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_RESOLVE_CONTEXT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = WorkspaceSelectorIpcSchema.parse(params)
    return queryDaemon('/workspace/context', WorkspaceContextIpcResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_LIST_DIR, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = WorkspaceListDirectoryIpcInputSchema.parse(params)
    return queryDaemon('/workspace/list', WorkspaceListDirectoryIpcResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_SEARCH, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/workspace/search', WorkspaceSearchResultSchema, {
      method: 'POST',
      body: WorkspaceSearchInputSchema.parse(params),
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_PREVIEW, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/workspace/preview', WorkspacePreviewResultSchema, {
      method: 'POST',
      body: WorkspacePreviewInputSchema.parse(params),
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_CANCEL_DISCOVERY, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/workspace/cancel-discovery', z.boolean(), {
      method: 'POST',
      body: WorkspaceDiscoveryOperationSchema.parse(params),
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_READ_FILE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = WorkspaceReadFileIpcInputSchema.parse(params)
    return queryDaemon('/workspace/read', WorkspaceReadFileIpcResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_BROWSER_COMMAND, async (event, input) => {
    if (!isAuthorizedSender(event) || !workspaceBrowser) throw new Error('Workspace browser is unavailable.')
    return workspaceBrowser.command(WorkspaceBrowserCommandSchema.parse(input))
  })
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_BROWSER_BOUNDS, (event, bounds) => {
    if (!isAuthorizedSender(event) || !workspaceBrowser) throw new Error('Workspace browser is unavailable.')
    workspaceBrowser.setBounds(WorkspaceBrowserBoundsSchema.parse(bounds))
  })
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_BROWSER_SCREENSHOT, async (event, id) => {
    if (!isAuthorizedSender(event) || !workspaceBrowser) throw new Error('Workspace browser is unavailable.')
    return workspaceBrowser.screenshot(z.uuid().parse(id))
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_GIT_INSPECT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const input = WorkspaceGitInspectSchema.parse(params)
    return queryDaemon('/workspace/git/inspect', WorkspaceGitResponseSchema, {
      method: 'POST',
      body: input,
      timeoutMs: 6500,
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_GIT_CANCEL, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const input = WorkspaceGitOperationSchema.parse(params)
    return queryDaemon('/workspace/git/cancel', z.boolean(), { method: 'POST', body: input })
  })

  ipcMain.handle('ghost:workspace:output-list', async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const input = WorkspaceOutputQuerySchema.parse(params)
    return queryDaemon('/workspace/output/list', WorkspaceOutputResponseSchema, {
      method: 'POST',
      body: input,
    })
  })

  ipcMain.handle('ghost:workspace:output-cancel', async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const input = WorkspaceOutputCancelInputSchema.parse(params)
    return queryDaemon('/workspace/output/cancel', WorkspaceOutputCancelResponseSchema, {
      method: 'POST',
      body: input,
    })
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_SAVE_FILE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = WorkspaceSaveFileIpcInputSchema.parse(params)
    return queryDaemon('/workspace/save', WorkspaceSaveFileIpcResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle('ghost:workspace:authorize-write', async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { botId } = z.object({ botId: BotIdSchema }).parse(params)
    const context = await queryDaemon('/workspace/context', WorkspaceContextIpcResponseSchema, {
      method: 'POST',
      body: { botId },
    })
    if (!context.authorized || !context.workspaceId || !context.authGeneration || !context.canonicalRoot) {
      return false
    }
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    if (!win) return false
    const promptRes = await dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Authorize workspace write access',
      message: `Allow ${context.ownerName || botId} to modify files in ${context.canonicalRoot}?`,
      detail: 'Allows saving text files, creating empty files, and creating folders for 30 minutes.',
      buttons: ['Allow write access', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    })
    if (promptRes.response !== 0 || !isAuthorizedSender(event)) return false
    return queryDaemon('/workspace/authorize-write', z.literal(true), {
      method: 'POST',
      body: {
        botId,
        workspaceId: context.workspaceId,
        authGeneration: context.authGeneration,
      },
    })
  })

  ipcMain.handle('ghost:workspace:revoke-write', async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { botId } = z.object({ botId: BotIdSchema }).parse(params)
    return queryDaemon('/workspace/revoke-write', z.literal(true), {
      method: 'POST',
      body: { botId },
    })
  })

  ipcMain.handle('ghost:workspace:create-entry', async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = WorkspaceCreateEntryIpcInputSchema.parse(params)
    return queryDaemon('/workspace/create', WorkspaceCreateEntryIpcResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle('ghost:workspace:rename-entry', async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = WorkspaceRenameEntryIpcInputSchema.parse(params)
    return queryDaemon('/workspace/rename', WorkspaceRenameEntryIpcResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle('ghost:workspace:delete-file', async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = WorkspaceDeleteFileIpcInputSchema.parse(params)
    return queryDaemon('/workspace/delete', WorkspaceDeleteFileIpcResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.DAILY_SUMMARY_GET, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    return queryDaemon('/daily-summary', DailySummaryResponseSchema)
  })
  ipcMain.handle(IPC_CHANNELS.DAILY_SUMMARY_DISMISS, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const body = DailySummaryDismissSchema.parse(params)
    return queryDaemon('/daily-summary/dismiss', DailySummaryDismissedSchema, { method: 'POST', body })
  })

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    return queryDaemon('/settings', AppSettingsSchema)
  })

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const patch = AppSettingsPatchSchema.parse(params)
    if (patch.permissions?.defaultPermissionMode === 'auto') await confirmCommandMode(event, 'auto')
    return queryDaemon('/settings', AppSettingsSchema, { method: 'PATCH', body: patch })
  })

  ipcMain.handle(IPC_CHANNELS.SETTINGS_RESET, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    return queryDaemon('/settings/reset', AppSettingsSchema, { method: 'POST' })
  })

  ipcMain.handle(IPC_CHANNELS.SETTINGS_MIGRATE_LOCAL, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const legacy = AppearanceSettingsSchema.partial().parse(params)
    return queryDaemon('/settings/migrate-local', AppSettingsSchema, {
      method: 'POST',
      body: legacy,
    })
  })

  ipcMain.handle(IPC_CHANNELS.RUNTIME_SNAPSHOT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = RuntimeSnapshotParamsSchema.parse(params)
    const path = parsed?.refresh ? '/runtime/snapshot?refresh=1' : '/runtime/snapshot'
    // The first snapshot starts Codex; on a busy machine that takes longer than the 5 s default.
    return queryDaemon(path, RuntimeSnapshotSchema, { timeoutMs: 25_000 })
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = ListSessionsParamsSchema.parse(params)
    const qs = new URLSearchParams({ agentId: parsed.agentId })
    if (parsed.limit !== undefined) qs.set('limit', String(parsed.limit))
    if (parsed.offset !== undefined) qs.set('offset', String(parsed.offset))
    if (parsed.archived) qs.set('archived', 'true')
    return queryDaemon(`/sessions?${qs.toString()}`, SessionsListResponseSchema)
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_CREATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = CreateSessionInputSchema.parse(params)
    return queryDaemon('/sessions', SessionRecordSchema, { method: 'POST', body: parsed })
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_RENAME, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = RenameSessionInputSchema.parse(params)
    return queryDaemon(`/sessions/${encodeURIComponent(parsed.sessionId)}`, SessionRecordSchema, {
      method: 'PATCH',
      body: { title: parsed.title },
    })
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_ARCHIVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { sessionId } = SessionIdParamsSchema.parse(params)
    return queryDaemon(
      `/sessions/${encodeURIComponent(sessionId)}/archive`,
      z.object({ archivedId: SessionIdSchema, activeSessionId: SessionIdSchema.nullable() }),
      { method: 'POST' },
    )
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_UNARCHIVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { sessionId } = SessionIdParamsSchema.parse(params)
    return queryDaemon(
      `/sessions/${encodeURIComponent(sessionId)}/unarchive`,
      z.object({ restoredId: SessionIdSchema }),
      { method: 'POST' },
    )
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_DELETE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { sessionId } = SessionIdParamsSchema.parse(params)
    return queryDaemon(`/sessions/${encodeURIComponent(sessionId)}`, DeleteSessionResponseSchema, { method: 'DELETE', timeoutMs: 30_000 })
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_DELETE_ARCHIVED, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = AgentIdParamsSchema.parse(params)
    return queryDaemon('/sessions/delete-archived', DeleteArchivedSessionsResponseSchema, { method: 'POST', body: parsed, timeoutMs: 60_000 })
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_SET_ACTIVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetActiveSessionInputSchema.parse(params)
    return queryDaemon(
      '/settings/active-session',
      z.object({ agentId: BotIdSchema, activeSessionId: SessionIdSchema.nullable() }),
      { method: 'PUT', body: parsed },
    )
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_MARK_READ, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { sessionId } = SessionIdParamsSchema.parse(params)
    return queryDaemon(
      `/sessions/${encodeURIComponent(sessionId)}/read`,
      z.object({ sessionId: SessionIdSchema, lastReadAt: z.string().min(1) }),
      { method: 'POST' },
    )
  })

  ipcMain.handle(IPC_CHANNELS.SIDEBAR_GET_ORGANIZATION, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/sidebar/organization', SidebarOrganizationSchema)
  })

  ipcMain.handle(IPC_CHANNELS.SIDEBAR_UPDATE_ORGANIZATION, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = UpdateSidebarOrganizationInputSchema.parse(params)
    return queryDaemon('/sidebar/organization', SidebarOrganizationSchema, {
      method: 'PUT',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.CHAT_SEARCH, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/chat/search', ChatSearchResponseSchema, { method: 'POST', body: ChatSearchRequestSchema.parse(input) })
  })

  ipcMain.handle(IPC_CHANNELS.MESSAGES_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = ListMessagesParamsSchema.parse(params)
    const qs = new URLSearchParams()
    if (parsed.limit !== undefined) qs.set('limit', String(parsed.limit))
    if (parsed.offset !== undefined) qs.set('offset', String(parsed.offset))
    if (parsed.aroundMessageId) qs.set('around', parsed.aroundMessageId)
    if (parsed.searchVisibleOnly) qs.set('searchVisibleOnly','1')
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return queryDaemon(
      `/sessions/${encodeURIComponent(parsed.sessionId)}/messages${suffix}`,
      MessagesListResponseSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.RUNS_START, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = StartRunInputSchema.parse(params)
    return askAgainOnTimeout(() => queryDaemon('/runs', StartRunResponseSchema, { method: 'POST', body: parsed, timeoutMs: RUN_REQUEST_MS }))
  })

  ipcMain.handle(IPC_CHANNELS.RUNS_GET, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { runId } = RunIdParamsSchema.parse(params)
    return queryDaemon(`/runs/${encodeURIComponent(runId)}`, RunRecordSchema)
  })

  ipcMain.handle(IPC_CHANNELS.RUNS_STEER, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { path, options } = steerRequest(params)
    return queryDaemon(path, SteerRunResponseSchema, options)
  })

  ipcMain.handle(IPC_CHANNELS.RUNS_CANCEL, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { runId } = RunIdParamsSchema.parse(params)
    return queryDaemon(`/runs/${encodeURIComponent(runId)}/cancel`, CancelRunResponseSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.RUNS_EVENTS, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = ListRunEventsParamsSchema.parse(params)
    const qs = new URLSearchParams()
    if (parsed.afterSeq !== undefined) qs.set('afterSeq', String(parsed.afterSeq))
    if (parsed.limit !== undefined) qs.set('limit', String(parsed.limit))
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return queryDaemon(
      `/runs/${encodeURIComponent(parsed.runId)}/events${suffix}`,
      RunEventsResponseSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.RUNS_RESOLVE_APPROVAL, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = ResolveApprovalInputSchema.parse(params)
    return queryDaemon(
      `/runs/${encodeURIComponent(parsed.runId)}/approval`,
      ResolveApprovalResponseSchema,
      {
        method: 'POST',
        body: {
          approvalId: parsed.approvalId,
          decision: parsed.decision,
          ...(parsed.argsHash ? { argsHash: parsed.argsHash } : {}),
        },
      },
    )
  })

  ipcMain.handle(IPC_CHANNELS.RUNTIME_RECONNECT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    return queryDaemon('/runtime/reconnect', RuntimeSnapshotSchema, {
      method: 'POST',
      timeoutMs: 25_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.RUNTIME_VERIFY_CODEX, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(params)
    // Five short Codex turns, one after another.
    return queryDaemon('/runtime/verify-codex', CodexVerifyResultSchema, { method: 'POST', timeoutMs: 300_000 })
  })

  ipcMain.handle(IPC_CHANNELS.SESSIONS_INSPECT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { sessionId } = SessionIdParamsSchema.parse(params)
    return queryDaemon(
      `/sessions/${encodeURIComponent(sessionId)}/inspect`,
      SessionInspectionResponseSchema,
      { timeoutMs: RUN_REQUEST_MS },
    )
  })

  ipcMain.handle(IPC_CHANNELS.RUNS_RETRY, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = RetryRunInputSchema.parse(params)
    return askAgainOnTimeout(() => queryDaemon(
      `/runs/${encodeURIComponent(parsed.runId)}/retry`,
      StartRunResponseSchema,
      {
        method: 'POST',
        timeoutMs: RUN_REQUEST_MS,
        body: {
          idempotencyKey: parsed.idempotencyKey,
          ...(parsed.confirmSideEffects !== undefined
            ? { confirmSideEffects: parsed.confirmSideEffects }
            : {}),
        },
      },
    ))
  })

  function assertBoundedMemoryIpcPayload(raw: unknown): void {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Invalid memory payload')
    }
    const rec = raw as Record<string, unknown>
    if (Array.isArray(rec.tags) && rec.tags.length > 32) {
      throw new Error('Memory tags array exceeds pre-validation limit')
    }
    if (typeof rec.content === 'string' && rec.content.length > 16_384) {
      throw new Error('Memory content exceeds pre-validation limit')
    }
    if (typeof rec.query === 'string' && rec.query.length > 1024) {
      throw new Error('Memory query exceeds pre-validation limit')
    }
  }

  ipcMain.handle(IPC_CHANNELS.MEMORY_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMemoryIpcPayload(params ?? {})
    const parsed = ListMemoriesIpcInputSchema.parse(params ?? {})
    const qs = new URLSearchParams()
    if (parsed.botId) qs.set('botId', parsed.botId)
    if (parsed.scopeKind) qs.set('scopeKind', parsed.scopeKind)
    if (parsed.includeUserWide) qs.set('includeUserWide', 'true')
    if (parsed.includeArchived) qs.set('includeArchived', 'true')
    if (parsed.category) qs.set('category', parsed.category)
    qs.set('limit', String(parsed.limit))
    qs.set('offset', String(parsed.offset))
    return queryDaemon(`/memories?${qs.toString()}`, ListMemoriesResponseSchema)
  })

  ipcMain.handle(IPC_CHANNELS.MEMORY_SEARCH, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMemoryIpcPayload(params)
    const parsed = SearchMemoriesIpcInputSchema.parse(params)
    return queryDaemon('/memories/search', SearchMemoriesResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle('ghost:memory:correction-get', async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/memory-correction/get', RememberCorrectionResponseSchema,{method:'POST',body:RememberCorrectionInputSchema.parse(params)})
  })
  ipcMain.handle('ghost:memory:correction-decide', async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/memory-correction/decide', z.object({ok:z.boolean()}),{method:'POST',body:RememberCorrectionDecisionSchema.parse(params)})
  })
  ipcMain.handle(IPC_CHANNELS.MEMORY_CREATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMemoryIpcPayload(params)
    const parsed = CreateMemoryIpcInputSchema.parse(params)
    return queryDaemon('/memories', MemoryRecordDtoSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.MEMORY_UPDATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMemoryIpcPayload(params)
    const parsed = UpdateMemoryIpcInputSchema.parse(params)
    const { id, ...patch } = parsed
    return queryDaemon(`/memories/${encodeURIComponent(id)}`, MemoryRecordDtoSchema, {
      method: 'PATCH',
      body: patch,
    })
  })

  ipcMain.handle(IPC_CHANNELS.MEMORY_ARCHIVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = MemoryIdParamSchema.parse(params)
    return queryDaemon(`/memories/${encodeURIComponent(id)}/archive`, MemoryRecordDtoSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.MEMORY_RESTORE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = MemoryIdParamSchema.parse(params)
    return queryDaemon(`/memories/${encodeURIComponent(id)}/restore`, MemoryRecordDtoSchema, { method: 'POST' })
  })

  ipcMain.handle(IPC_CHANNELS.MEMORY_DELETE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = MemoryIdParamSchema.parse(params)
    return queryDaemon(
      `/memories/${encodeURIComponent(id)}`,
      z.object({ deletedId: MemoryIpcIdSchema }),
      { method: 'DELETE' },
    )
  })

  function assertBoundedKnowledgeIpcPayload(raw: unknown): void {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Invalid knowledge payload')
    }
    const rec = raw as Record<string, unknown>
    if (Array.isArray(rec.tags) && rec.tags.length > 32) {
      throw new Error('Knowledge tags array exceeds pre-validation limit')
    }
    if (typeof rec.text === 'string' && rec.text.length > 524_288) {
      throw new Error('Knowledge text exceeds pre-validation limit')
    }
    if (typeof rec.query === 'string' && rec.query.length > 1024) {
      throw new Error('Knowledge query exceeds pre-validation limit')
    }
  }

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_COLLECTIONS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedKnowledgeIpcPayload(params ?? {})
    const parsed = ListKnowledgeCollectionsInputSchema.parse(params ?? {})
    const qs = new URLSearchParams()
    if (parsed.botId) qs.set('botId', parsed.botId)
    if (parsed.scopeKind) qs.set('scopeKind', parsed.scopeKind)
    if (parsed.includeUserWide) qs.set('includeUserWide', 'true')
    return queryDaemon(
      `/knowledge/collections?${qs.toString()}`,
      z.object({ collections: z.array(KnowledgeCollectionDtoSchema) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_COLLECTIONS_CREATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedKnowledgeIpcPayload(params)
    const parsed = CreateKnowledgeCollectionInputSchema.parse(params)
    return queryDaemon('/knowledge/collections', KnowledgeCollectionDtoSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedKnowledgeIpcPayload(params ?? {})
    const parsed = ListKnowledgeDocsInputSchema.parse(params ?? {})
    const qs = new URLSearchParams()
    if (parsed.botId) qs.set('botId', parsed.botId)
    if (parsed.scopeKind) qs.set('scopeKind', parsed.scopeKind)
    if (parsed.collectionId) qs.set('collectionId', parsed.collectionId)
    if (parsed.includeUserWide) qs.set('includeUserWide', 'true')
    if (parsed.includeArchived) qs.set('includeArchived', 'true')
    qs.set('limit', String(parsed.limit))
    qs.set('offset', String(parsed.offset))
    return queryDaemon(`/knowledge/documents?${qs.toString()}`, ListKnowledgeDocsResponseSchema)
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_SEARCH, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedKnowledgeIpcPayload(params)
    const parsed = SearchKnowledgeDocsInputSchema.parse(params)
    return queryDaemon('/knowledge/documents/search', SearchKnowledgeDocsResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_INGEST_TEXT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedKnowledgeIpcPayload(params)
    const parsed = IngestKnowledgeTextInputSchema.parse(params)
    return queryDaemon('/knowledge/documents/ingest-text', KnowledgeDocumentDtoSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_PICK_AND_INGEST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedKnowledgeIpcPayload(params)
    const parsed = PickAndIngestKnowledgeFileInputSchema.parse(params)
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const result = await dialog.showOpenDialog(win ?? BrowserWindow.getAllWindows()[0], {
      title: 'Import Knowledge Document (UTF-8 TXT or Markdown)',
      properties: ['openFile'],
      filters: [{ name: 'Text & Markdown', extensions: ['txt', 'md', 'markdown'] }],
    })
    const chosen = !result.canceled && result.filePaths[0] ? result.filePaths[0] : null
    if (!chosen) {
      return { canceled: true, document: null }
    }
    const realChosen = await realpath(chosen)
    const st = await lstat(realChosen)
    if (!st.isFile() || st.isSymbolicLink() || st.nlink > 1) {
      throw new Error('Selected file must be a regular non-hardlinked file')
    }
    if (st.size <= 0 || st.size > 2 * 1024 * 1024) {
      throw new Error('Selected file must be between 1 byte and 2 MiB')
    }
    const fh = await open(realChosen, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW)
    let fileBytes: Buffer
    try {
      const fdStat = await fh.stat()
      if (!fdStat.isFile() || fdStat.nlink > 1 || fdStat.size > 2 * 1024 * 1024) {
        throw new Error('Selected file failed file-descriptor safety check')
      }
      fileBytes = await fh.readFile()
    } finally {
      await fh.close()
    }
    const doc = await queryDaemon('/knowledge/documents/ingest-bytes', KnowledgeDocumentDtoSchema, {
      method: 'POST',
      body: {
        scope: parsed.scope,
        collectionId: parsed.collectionId,
        displayFilename: basename(realChosen),
        bytesBase64: fileBytes.toString('base64'),
        tags: parsed.tags,
      },
    })
    return { canceled: false, document: doc }
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_UPDATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedKnowledgeIpcPayload(params)
    const parsed = UpdateKnowledgeDocInputSchema.parse(params)
    const { id, ...patch } = parsed
    return queryDaemon(`/knowledge/documents/${encodeURIComponent(id)}`, KnowledgeDocumentDtoSchema, {
      method: 'PATCH',
      body: patch,
    })
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_REPLACE_TEXT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedKnowledgeIpcPayload(params)
    const parsed = ReplaceKnowledgeDocTextInputSchema.parse(params)
    const { id, ...body } = parsed
    return queryDaemon(
      `/knowledge/documents/${encodeURIComponent(id)}/replace-text`,
      KnowledgeDocumentDtoSchema,
      {
        method: 'POST',
        body,
      },
    )
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_ARCHIVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = KnowledgeIdParamSchema.parse(params)
    return queryDaemon(
      `/knowledge/documents/${encodeURIComponent(id)}/archive`,
      KnowledgeDocumentDtoSchema,
      { method: 'POST' },
    )
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_RESTORE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = KnowledgeIdParamSchema.parse(params)
    return queryDaemon(`/knowledge/documents/${encodeURIComponent(id)}/restore`, KnowledgeDocumentDtoSchema, { method: 'POST' })
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_TEXT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = KnowledgeIdParamSchema.parse(params)
    return queryDaemon(`/knowledge/documents/${encodeURIComponent(id)}/text`, z.object({ text: z.string(), truncated: z.boolean() }))
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_DOCS_DELETE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = KnowledgeIdParamSchema.parse(params)
    return queryDaemon(
      `/knowledge/documents/${encodeURIComponent(id)}`,
      z.object({ deletedId: KnowledgeIpcIdSchema }),
      { method: 'DELETE' },
    )
  })

  ipcMain.handle(IPC_CHANNELS.KNOWLEDGE_CITATIONS_RESOLVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedKnowledgeIpcPayload(params)
    const parsed = ResolveKnowledgeCitationInputSchema.parse(params)
    return queryDaemon('/knowledge/citations/resolve', ResolveKnowledgeCitationResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  function assertBoundedMcpIpcPayload(raw: unknown): void {
    if (raw === undefined || raw === null) return
    const serialized = JSON.stringify(raw)
    if (serialized === undefined || Buffer.byteLength(serialized, 'utf8') > 64 * 1024) {
      throw new Error('MCP IPC payload exceeds maximum size')
    }
    const checkShape = (val: unknown, depth: number): void => {
      if (depth > 12) throw new Error('MCP IPC payload exceeds maximum nesting depth')
      if (Array.isArray(val)) {
        if (val.length > 256) throw new Error('MCP IPC payload array exceeds maximum length')
        for (const item of val) checkShape(item, depth + 1)
      } else if (val && typeof val === 'object') {
        const entries = Object.entries(val as Record<string, unknown>)
        if (entries.length > 128) throw new Error('MCP IPC payload object exceeds maximum keys')
        for (const [, v] of entries) checkShape(v, depth + 1)
      }
    }
    checkShape(raw, 0)
  }

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = ListMcpServersInputSchema.parse(params ?? {})
    const qs = new URLSearchParams()
    if (parsed.scopeKinds?.length) qs.set('scopeKinds', parsed.scopeKinds.join(','))
    if (parsed.botId) qs.set('botId', parsed.botId)
    qs.set('includeUserWide', String(parsed.includeUserWide))
    qs.set('enabledOnly', String(parsed.enabledOnly))
    qs.set('limit', String(parsed.limit))
    qs.set('offset', String(parsed.offset))
    return queryDaemon(`/mcp/servers?${qs.toString()}`, ListMcpServersResponseSchema)
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_REGISTER, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = RegisterMcpServerIpcInputSchema.parse(params)
    return queryDaemon('/mcp/servers', McpServerDtoSchema, { method: 'POST', body: parsed })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_UPDATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = UpdateMcpServerIpcInputSchema.parse(params)
    const { id, ...body } = parsed
    return queryDaemon(`/mcp/servers/${encodeURIComponent(id)}`, McpServerDtoSchema, {
      method: 'PATCH',
      body,
    })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_APPROVE_TRUST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = McpServerIdParamSchema.parse(params)
    return queryDaemon(`/mcp/servers/${encodeURIComponent(id)}/trust`, McpServerDtoSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_REVOKE_TRUST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = McpServerIdParamSchema.parse(params)
    return queryDaemon(`/mcp/servers/${encodeURIComponent(id)}/revoke-trust`, McpServerDtoSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_SET_ENABLED, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetMcpServerEnabledInputSchema.parse(params)
    return queryDaemon(`/mcp/servers/${encodeURIComponent(parsed.id)}/enabled`, McpServerDtoSchema, {
      method: 'POST',
      body: { enabled: parsed.enabled },
    })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_DELETE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = McpServerIdParamSchema.parse(params)
    return queryDaemon(`/mcp/servers/${encodeURIComponent(id)}`, z.object({ deletedId: McpIpcIdSchema }), {
      method: 'DELETE',
    })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_CONNECT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = McpServerIdParamSchema.parse(params)
    return queryDaemon(`/mcp/servers/${encodeURIComponent(id)}/connect`, McpConnectionStatusDtoSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_DISCONNECT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = McpServerIdParamSchema.parse(params)
    return queryDaemon(`/mcp/servers/${encodeURIComponent(id)}/disconnect`, McpConnectionStatusDtoSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_CAPABILITIES, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = McpServerIdParamSchema.parse(params)
    return queryDaemon(
      `/mcp/servers/${encodeURIComponent(id)}/capabilities`,
      McpCapabilitySnapshotDtoSchema.nullable(),
    )
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_READ_RESOURCE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = ReadMcpResourceInputSchema.parse(params)
    return queryDaemon('/mcp/resources/read', ReadMcpResourceResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVERS_GET_PROMPT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = GetMcpPromptInputSchema.parse(params)
    return queryDaemon('/mcp/prompts/get', GetMcpPromptResponseSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SECRET_STORE_STATUS, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/secrets/status', SecretStoreStatusDtoSchema)
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVER_SECRETS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { id } = McpServerIdParamSchema.parse(params)
    return queryDaemon(
      `/mcp/servers/${encodeURIComponent(id)}/secrets`,
      ListMcpServerSecretsResponseSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVER_SECRETS_SET, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = SetMcpServerSecretInputSchema.parse(params)
    return queryDaemon(
      `/mcp/servers/${encodeURIComponent(parsed.serverId)}/secrets`,
      McpServerDtoSchema,
      {
        method: 'PUT',
        body: parsed,
      },
    )
  })

  ipcMain.handle(IPC_CHANNELS.MCP_SERVER_SECRETS_DELETE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = DeleteMcpServerSecretInputSchema.parse(params)
    return queryDaemon(
      `/mcp/servers/${encodeURIComponent(parsed.serverId)}/secrets/${encodeURIComponent(parsed.refId)}`,
      McpServerDtoSchema,
      {
        method: 'DELETE',
      },
    )
  })

  ipcMain.handle(IPC_CHANNELS.TERMINAL_CAPABILITIES, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/terminal/capabilities', TerminalCapabilitiesDtoSchema)
  })

  ipcMain.handle(IPC_CHANNELS.TERMINAL_COMMANDS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = ListTerminalCommandsInputSchema.parse(params ?? {})
    const qs = new URLSearchParams()
    if (parsed.botId) qs.set('botId', parsed.botId)
    if (parsed.limit !== undefined) qs.set('limit', String(parsed.limit))
    return queryDaemon(
      `/terminal/commands?${qs.toString()}`,
      z.object({ commands: z.array(TerminalCommandDtoSchema) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.TERMINAL_COMMAND_REQUEST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = RequestTerminalCommandInputSchema.parse(params)
    return queryDaemon('/terminal/commands/request', TerminalCommandDtoSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.TERMINAL_COMMAND_RESOLVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = ResolveTerminalCommandInputSchema.parse(params)
    return queryDaemon(
      `/terminal/commands/${encodeURIComponent(parsed.commandId)}/resolve`,
      TerminalCommandDtoSchema,
      {
        method: 'POST',
        body: parsed,
      },
    )
  })

  ipcMain.handle(IPC_CHANNELS.TERMINAL_COMMAND_CANCEL, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { commandId } = TerminalCommandIdParamSchema.parse(params)
    return queryDaemon(
      `/terminal/commands/${encodeURIComponent(commandId)}/cancel`,
      TerminalCommandDtoSchema,
      { method: 'POST' },
    )
  })

  ipcMain.handle(IPC_CHANNELS.SKILLS_LIST, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/skills', z.object({ skills: z.array(LocalSkillDtoSchema) }))
  })

  ipcMain.handle(IPC_CHANNELS.SKILLS_DISCOVER, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedMcpIpcPayload(params)
    const parsed = DiscoverLocalSkillsInputSchema.parse(params)
    return queryDaemon('/skills/discover', z.object({ skills: z.array(LocalSkillDtoSchema) }), {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.SKILLS_APPROVE_TRUST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { skillId } = SkillIdParamSchema.parse(params)
    return queryDaemon(`/skills/${encodeURIComponent(skillId)}/trust`, LocalSkillDtoSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.SKILLS_REVOKE_TRUST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const { skillId } = SkillIdParamSchema.parse(params)
    return queryDaemon(`/skills/${encodeURIComponent(skillId)}/revoke-trust`, LocalSkillDtoSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.SKILLS_SET_ENABLED, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetSkillEnabledInputSchema.parse(params)
    return queryDaemon(
      `/skills/${encodeURIComponent(parsed.skillId)}/enabled`,
      LocalSkillDtoSchema,
      {
        method: 'POST',
        body: { enabled: parsed.enabled },
      },
    )
  })

  ipcMain.handle(IPC_CHANNELS.OPENCLAW_STATUS, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/openclaw/status', OpenClawStatusDtoSchema, { timeoutMs: 12_000 })
  })

  ipcMain.handle(IPC_CHANNELS.OLLAMA_STATUS, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/ollama/status', OllamaStatusDtoSchema, { timeoutMs: 12_000 })
  })

  ipcMain.handle(IPC_CHANNELS.CLAUDE_STATUS, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/claude/status', ClaudeStatusDtoSchema, { timeoutMs: 12_000 })
  })

  ipcMain.handle(IPC_CHANNELS.CLAUDE_CREDENTIAL_SET, async (event, rawInput) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetClaudeCredentialInputSchema.parse(rawInput)
    return queryDaemon('/claude/credential', ClaudeStatusDtoSchema, {
      method: 'PUT',
      body: parsed,
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.CLAUDE_CREDENTIAL_DELETE, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/claude/credential', ClaudeStatusDtoSchema, {
      method: 'DELETE',
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.CLAUDE_AUTH_SET, async (event, rawInput) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetClaudeAuthInputSchema.parse(rawInput)
    return queryDaemon('/claude/authorization', ClaudeStatusDtoSchema, {
      method: 'PUT',
      body: parsed,
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle('ghost:claude-plan:status', async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/claude-plan/status', ClaudePlanStatusSchema, { timeoutMs: 20_000 })
  })
  ipcMain.handle('ghost:antigravity:status', async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/antigravity/status', AntigravityStatusSchema, { timeoutMs: ANTIGRAVITY_CONNECT_MS })
  })
  ipcMain.handle('ghost:antigravity:connect', async (event, ...args: unknown[]) => {
    if (!isAuthorizedSender(event) || args.length !== 0) throw new Error('Unauthorized IPC request')
    return queryDaemon('/antigravity/connect', AntigravityStatusSchema, { method: 'POST', timeoutMs: ANTIGRAVITY_CONNECT_MS })
  })
  const AccountRef = z.strictObject({ provider: AccountProviderSchema, id: AccountIdSchema })
  const accountHandler = <T>(channel: string, schema: z.ZodType<T>, run: (root: string, input: T, owner: BrowserWindow) => Promise<AccountsState>) =>
    ipcMain.handle(channel, async (event, params: unknown) => {
      const owner = BrowserWindow.fromWebContents(event.sender)
      if (!owner || !isAuthorizedSender(event) || quitting) throw new Error('Unauthorized IPC request')
      if (!accountsRoot) throw new Error('Accounts are unavailable in mock mode.')
      return AccountsStateSchema.parse(await run(accountsRoot, schema.parse(params), owner))
    })
  // The daemon drops what it holds for the old account; a CLI started after this uses the new one.
  const accountChanged = async (provider: AccountProviderDto, state: AccountsState) => {
    await queryDaemon('/accounts/changed', z.literal(true), { method: 'POST', body: { provider }, timeoutMs: 60_000 })
    return state
  }
  ipcMain.handle('ghost:accounts:list', event => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    if (!accountsRoot) throw new Error('Accounts are unavailable in mock mode.')
    return AccountsStateSchema.parse(readAccounts(accountsRoot))
  })
  ipcMain.handle('ghost:accounts:identities', async (event, params: unknown) => {
    if (!isAuthorizedSender(event) || !accountsRoot) throw new Error('Unauthorized IPC sender')
    const { provider } = z.strictObject({ provider: AccountProviderSchema }).parse(params)
    // Codex keeps two usual sign-ins: Ghost Chat's own profile and the one its terminals use.
    const usual = provider === 'codex' ? { chat: codexProfileDir, terminal: hostCodexHome || join(hostHome, '.codex') } : null
    return AccountIdentitiesSchema.parse(await readIdentities(accountsRoot, provider, usual))
  })
  accountHandler('ghost:accounts:add', z.strictObject({ provider: AccountProviderSchema }),
    async (root, { provider }) => accountChanged(provider, await addAccount(root, provider)))
  accountHandler('ghost:accounts:sign-in', AccountRef,
    async (root, { provider, id }) => accountChanged(provider, await signInAgain(root, provider, id)))
  accountHandler('ghost:accounts:select', z.strictObject({ provider: AccountProviderSchema, id: AccountIdSchema.nullable() }),
    async (root, { provider, id }) => accountChanged(provider, selectAccount(root, provider, id)))
  accountHandler('ghost:accounts:rename', AccountRef.extend({ label: z.string().trim().min(1).max(80) }),
    async (root, { provider, id, label }) => renameAccount(root, provider, id, label))
  accountHandler('ghost:accounts:remove', AccountRef, async (root, { provider, id }, owner) => {
    const account = readAccounts(root)[provider].added.find(item => item.id === id)
    if (!account) throw new Error('Unknown account.')
    const answer = await dialog.showMessageBox(owner, {
      type: 'warning', title: 'Remove account?', message: `Remove ${account.label}?`,
      detail: 'Its sign-in and the sessions saved under it on this computer are deleted. Your plan and your other accounts are not touched.',
      buttons: ['Cancel', 'Remove account'], defaultId: 0, cancelId: 0, noLink: true,
    })
    return answer.response === 1 ? accountChanged(provider, await removeAccount(root, provider, id)) : readAccounts(root)
  })
  ipcMain.handle('ghost:accounts:cancel', event => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    cancelSignIn()
  })
  app.once('will-quit', cancelSignIn)
  let antigravityLaunchPending = false
  ipcMain.handle('ghost:antigravity:open-terminal', async (event, ...args: unknown[]) => {
    if (!isAuthorizedSender(event) || args.length !== 0) throw new Error('Unauthorized IPC request')
    if (fixtureRoot || process.env.GHOST_BOT_RUNTIME_MODE === 'mock') {
      throw new Error('External Antigravity is disabled in mock and fixture modes.')
    }
    if (antigravityLaunchPending) return 'cancelled'
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner || !owner.isFocused()) return 'cancelled'
    antigravityLaunchPending = true
    try {
      const cli = await locateAntigravityCli()
      const result = await dialog.showMessageBox(owner, {
        type: 'question',
        title: 'Open Google Antigravity?',
        message: 'Open the official Antigravity CLI in a separate terminal?',
        detail: 'Use your personal Google subscription and check the account shown before sending a prompt. Google handles sign-in and its own tool permissions. No Ghost Bot project or prompt is passed.',
        buttons: ['Cancel', 'Open Antigravity'],
        defaultId: 0,
        cancelId: 0,
      })
      if (result.response !== 1 || owner.isDestroyed() || !isAuthorizedSender(event)) return 'cancelled'
      await openAntigravityTerminal(cli)
      return 'started'
    } finally {
      antigravityLaunchPending = false
    }
  })

  ipcMain.handle(IPC_CHANNELS.GEMINI_STATUS, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/gemini/status', GeminiStatusDtoSchema, { timeoutMs: 12_000 })
  })

  ipcMain.handle(IPC_CHANNELS.GEMINI_CREDENTIAL_SET, async (event, rawInput) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetGeminiCredentialInputSchema.parse(rawInput)
    return queryDaemon('/gemini/credential', GeminiStatusDtoSchema, {
      method: 'PUT',
      body: parsed,
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.GEMINI_CREDENTIAL_DELETE, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/gemini/credential', GeminiStatusDtoSchema, {
      method: 'DELETE',
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.GEMINI_AUTH_SET, async (event, rawInput) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetGeminiAuthInputSchema.parse(rawInput)
    return queryDaemon('/gemini/authorization', GeminiStatusDtoSchema, {
      method: 'PUT',
      body: parsed,
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.KIMI_STATUS, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/kimi/status', KimiStatusDtoSchema, { timeoutMs: 12_000 })
  })

  ipcMain.handle(IPC_CHANNELS.LMSTUDIO_STATUS, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/lmstudio/status', LocalOpenAiCompatStatusDtoSchema, { timeoutMs: 12_000 })
  })

  ipcMain.handle(IPC_CHANNELS.LMSTUDIO_CONFIG_SET, async (event, rawInput) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetLocalCompatConfigInputSchema.parse(rawInput)
    return queryDaemon('/lmstudio/config', LocalOpenAiCompatStatusDtoSchema, {
      method: 'PUT',
      body: parsed,
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.LLAMACPP_STATUS, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/llamacpp/status', LocalOpenAiCompatStatusDtoSchema, { timeoutMs: 12_000 })
  })

  ipcMain.handle(IPC_CHANNELS.LLAMACPP_CONFIG_SET, async (event, rawInput) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetLocalCompatConfigInputSchema.parse(rawInput)
    return queryDaemon('/llamacpp/config', LocalOpenAiCompatStatusDtoSchema, {
      method: 'PUT',
      body: parsed,
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.OPENROUTER_STATUS, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/openrouter/status', OpenRouterStatusDtoSchema, { timeoutMs: 12_000 })
  })

  ipcMain.handle(IPC_CHANNELS.OPENROUTER_CREDENTIAL_SET, async (event, rawInput) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetOpenRouterCredentialInputSchema.parse(rawInput)
    return queryDaemon('/openrouter/credential', OpenRouterStatusDtoSchema, {
      method: 'PUT',
      body: parsed,
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.OPENROUTER_CREDENTIAL_DELETE, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/openrouter/credential', OpenRouterStatusDtoSchema, {
      method: 'DELETE',
      timeoutMs: 12_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.OPENROUTER_AUTH_SET, async (event, rawInput) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const parsed = SetOpenRouterAuthInputSchema.parse(rawInput)
    return queryDaemon('/openrouter/authorization', OpenRouterStatusDtoSchema, {
      method: 'PUT',
      body: parsed,
      timeoutMs: 12_000,
    })
  })

  function assertBoundedTeamsIpcPayload(raw: unknown): void {
    if (raw === undefined || raw === null) return
    const serialized = JSON.stringify(raw)
    if (serialized === undefined || Buffer.byteLength(serialized, 'utf8') > 256 * 1024) {
      throw new Error('Teams IPC payload exceeds maximum size')
    }
    const checkShape = (val: unknown, depth: number): void => {
      if (depth > 12) throw new Error('Teams IPC payload exceeds maximum nesting depth')
      if (Array.isArray(val)) {
        if (val.length > 200) throw new Error('Teams IPC payload array exceeds maximum length')
        for (const item of val) checkShape(item, depth + 1)
      } else if (val && typeof val === 'object') {
        const entries = Object.entries(val as Record<string, unknown>)
        if (entries.length > 64) throw new Error('Teams IPC payload object exceeds maximum keys')
        for (const [, v] of entries) checkShape(v, depth + 1)
      }
    }
    checkShape(raw, 0)
  }

  ipcMain.handle(IPC_CHANNELS.TEAM_DISCUSSION_LIST, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/teams/discussion/list', TeamDiscussionPageSchema, {
      method: 'POST',
      body: TeamDiscussionListSchema.parse(input),
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAM_DISCUSSION_SEND, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/teams/discussion/send', TeamDiscussionTurnSchema, {
      method: 'POST',
      body: TeamDiscussionSendSchema.parse(input),
      // Longer than the daemon's own ten-minute limit on a turn.
      timeoutMs: 610_000,
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAM_DISCUSSION_CANCEL, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/teams/discussion/cancel', TeamDiscussionCancelResponseSchema, {
      method: 'POST',
      body: TeamDiscussionCancelSchema.parse(input),
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAM_TASKS_DELEGATE, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/teams/tasks/delegate', PrivateTaskChatRecordSchema, {
      timeoutMs: 60_000,
      method: 'POST',
      body: DelegateTeamTaskInputSchema.parse(input),
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAM_TASKS_LIST_PRIVATE, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/teams/tasks/list-private', ListPrivateTasksResponseSchema, {
      method: 'POST',
      body: ListPrivateTasksInputSchema.parse(input ?? {}),
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAM_TASKS_CANCEL_PRIVATE, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/teams/tasks/cancel-private', CancelPrivateTaskResponseSchema, {
      timeoutMs: 60_000,
      method: 'POST',
      body: CancelPrivateTaskInputSchema.parse(input),
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAM_MEMBER_ROUTING_GET, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/teams/member-routing/get', TeamMemberRoutingDtoSchema, {
      timeoutMs: 60_000,
      method: 'POST',
      body: TeamMemberRoutingKeySchema.parse(input),
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAM_MEMBER_ROUTING_SET, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/teams/member-routing/set', TeamMemberRoutingDtoSchema, {
      timeoutMs: 60_000,
      method: 'POST',
      body: SetTeamMemberRoutingSchema.parse(input),
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAM_AVATAR_PICK, async (event, input) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    EmptyParamsSchema.parse(input)
    if (!mainWindow || mainWindow.isDestroyed()) return null
    const picked = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [{ name: 'Group avatar image', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    })
    if (picked.canceled || !picked.filePaths[0]) return null
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return TeamAvatarPickResponseSchema.parse(await readTeamAvatarImage(picked.filePaths[0]))
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const parsed = ListTeamsInputSchema.parse(params ?? {})
    const qs = new URLSearchParams()
    if (parsed.limit !== undefined) qs.set('limit', String(parsed.limit))
    if (parsed.offset !== undefined) qs.set('offset', String(parsed.offset))
    if (parsed.includeArchived !== undefined) qs.set('includeArchived', String(parsed.includeArchived))
    return queryDaemon(
      `/teams?${qs.toString()}`,
      z.object({ teams: z.array(TeamRecordDtoSchema), total: z.number() }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_CREATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const parsed = CreateTeamIpcInputSchema.parse(params)
    return queryDaemon('/teams', TeamRecordDtoSchema, { method: 'POST', body: parsed })
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_UPDATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const parsed = UpdateTeamIpcInputSchema.parse(params)
    const { teamId, ...body } = parsed
    return queryDaemon(`/teams/${encodeURIComponent(teamId)}`, TeamRecordDtoSchema, {
      method: 'PATCH',
      body,
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_UPDATE_MEMBERS, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const parsed = UpdateTeamMembersIpcInputSchema.parse(params)
    return queryDaemon(`/teams/${encodeURIComponent(parsed.teamId)}/members`, TeamRecordDtoSchema, {
      method: 'PATCH',
      body: { memberBotIds: parsed.memberBotIds },
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_ARCHIVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamId } = TeamIdParamSchema.parse(params)
    return queryDaemon(`/teams/${encodeURIComponent(teamId)}/archive`, TeamRecordDtoSchema, {
      method: 'POST',
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_RESTORE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamId } = TeamIdParamSchema.parse(params)
    return queryDaemon(`/teams/${encodeURIComponent(teamId)}/restore`, TeamRecordDtoSchema, { method: 'POST' })
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_DELETE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamId } = TeamIdParamSchema.parse(params)
    return queryDaemon(`/teams/${encodeURIComponent(teamId)}/delete`, z.object({ deletedId: z.string() }), { method: 'POST' })
  })

  const livePlannerReceipts=new Map<string,{teamId:string;goal:string;preview:z.infer<typeof PreparedLiveTeamPlanSchema>;inFlight?:boolean}>()
  const generatedDraftReceipts=new Map<string,{teamId:string;goal:string;source:'offline-mock'|'manual-live';expires:number;review?:z.infer<typeof GeneratedTeamPlanReviewDtoSchema>;reviewTail?:Promise<unknown>;reviewEpoch?:number}>()
  const rememberDraft=(input:{teamId:string;goal:string},draft:z.infer<typeof GeneratedTeamPlanDtoSchema>)=>{
    for(const [id,entry] of generatedDraftReceipts)if(entry.expires<=Date.now())generatedDraftReceipts.delete(id)
    if(generatedDraftReceipts.size>=64)throw Error('Too many plan drafts. Discard an old draft.')
    generatedDraftReceipts.set(draft.draftId,{...input,source:draft.source,expires:Date.now()+10*60_000})
    return draft
  }
  ipcMain.handle(IPC_CHANNELS.TEAMS_DISCARD_GENERATED_PLAN, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    const body=DiscardGeneratedTeamPlanSchema.parse(params)
    if(generatedDraftReceipts.get(body.draftId)?.teamId===body.teamId)generatedDraftReceipts.delete(body.draftId)
    return queryDaemon('/teams/plan/discard', z.object({ discarded: z.boolean() }), {method:'POST',body})
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_PREPARE_LIVE_PLAN,async(event,params)=>{
    if(!isAuthorizedSender(event))throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const body=GenerateTeamPlanInputSchema.parse(params)
    const preview=await queryDaemon('/teams/plan/prepare-live',PreparedLiveTeamPlanSchema,{method:'POST',body,timeoutMs:60_000})
    for(const [id,entry] of livePlannerReceipts)if(entry.preview.expiresAt<=Date.now())livePlannerReceipts.delete(id)
    if(!isAuthorizedSender(event)||livePlannerReceipts.size>=64){await queryDaemon('/teams/plan/cancel-live',z.object({cancelled:z.boolean()}),{method:'POST',body:{teamId:body.teamId,consentId:preview.consentId}}).catch(()=>{});throw Error('Planner review is no longer current.')}
    livePlannerReceipts.set(preview.consentId,{...body,preview})
    return preview
  })
  ipcMain.handle(IPC_CHANNELS.TEAMS_RUN_LIVE_PLAN,async(event,params)=>{
    if(!isAuthorizedSender(event))throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const body=RunLiveTeamPlanSchema.parse(params),entry=livePlannerReceipts.get(body.consentId),owner=BrowserWindow.fromWebContents(event.sender)
    if(!entry||entry.inFlight||entry.teamId!==body.teamId||entry.goal!==body.goal||entry.preview.expiresAt<=Date.now()||!owner)throw Error('Review planner cost again.')
    entry.inFlight=true
    try{
      const choice=await dialog.showMessageBox(owner,{type:'question',message:'Run the read-only planner?',detail:`${entry.preview.providerLabel} · 1 estimated bot reply, max 1 planner attempt.\nGoal:\n${entry.goal.trim()}\nOnly the listed code files (read only):\n${entry.preview.files.join('\n')}\nEligible read-only workers: ${entry.preview.eligibleWorkers.join(', ')||'none'}.\n${entry.preview.workerReady?'Only reviewed read-only workers can run after separate confirmation; no edits or commands.':'Draft only: real worker Run is currently unavailable.'}`,buttons:['Cancel','Run planner'],defaultId:0,cancelId:0,noLink:true})
      if(choice.response!==1||!isAuthorizedSender(event)||livePlannerReceipts.get(body.consentId)!==entry||entry.preview.expiresAt<=Date.now())throw Error('Planner cancelled.')
      livePlannerReceipts.delete(body.consentId)
      const draft=await queryDaemon('/teams/plan/run-live',GeneratedTeamPlanDtoSchema,{method:'POST',body,timeoutMs:300_000})
      return rememberDraft(body,draft)
    }catch(error){
      if(livePlannerReceipts.get(body.consentId)===entry)livePlannerReceipts.delete(body.consentId)
      await queryDaemon('/teams/plan/cancel-live',z.object({cancelled:z.boolean()}),{method:'POST',body:{teamId:body.teamId,consentId:body.consentId}}).catch(()=>{})
      throw error
    }
  })
  ipcMain.handle(IPC_CHANNELS.TEAMS_CANCEL_LIVE_PLAN,async(event,params)=>{
    if(!isAuthorizedSender(event))throw new Error('Unauthorized IPC sender')
    const body=CancelLiveTeamPlanSchema.parse(params)
    if(livePlannerReceipts.get(body.consentId)?.teamId===body.teamId)livePlannerReceipts.delete(body.consentId)
    return queryDaemon('/teams/plan/cancel-live',z.object({cancelled:z.boolean()}).strict(),{method:'POST',body})
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_GENERATE_PLAN, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const body=GenerateTeamPlanInputSchema.parse(params)
    return rememberDraft(body,await queryDaemon('/teams/plan/generate', GeneratedTeamPlanDtoSchema,{method:'POST',body}))
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_REVIEW_GENERATED_PLAN, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const body=ReviewGeneratedTeamPlanSchema.parse(params),entry=generatedDraftReceipts.get(body.draftId)
    if(!entry||entry.teamId!==body.teamId||entry.goal!==body.goal||entry.expires<=Date.now())throw Error('Review a fresh plan.')
    delete entry.review
    const epoch=(entry.reviewEpoch??0)+1
    entry.reviewEpoch=epoch
    const prior=entry.reviewTail
    const operation=(async()=>{
      await prior?.catch(()=>{})
      if(generatedDraftReceipts.get(body.draftId)!==entry||!isAuthorizedSender(event)||entry.reviewEpoch!==epoch)throw Error('Plan review superseded.')
      const result=await queryDaemon('/teams/plan/review',GeneratedTeamPlanReviewDtoSchema,{method:'POST',body})
      if(generatedDraftReceipts.get(body.draftId)!==entry||!isAuthorizedSender(event)||entry.reviewEpoch!==epoch)throw Error('Plan review superseded.')
      entry.review=result
      return result
    })()
    entry.reviewTail=operation
    return operation
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_PREVIEW_PLAN, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const parsed = PreviewTeamPlanIpcInputSchema.parse(params)
    return queryDaemon(`/teams/${encodeURIComponent(parsed.teamId)}/preview`, TeamPlanPreviewDtoSchema, {
      method: 'POST',
      body: { plan: parsed.plan },
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_RUN_START, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const parsed = StartTeamRunIpcInputSchema.parse(params)
    if(parsed.generatedConfirmation){
      const g=parsed.generatedConfirmation,entry=generatedDraftReceipts.get(g.draftId)
      if(!entry||entry.teamId!==parsed.teamId||entry.goal!==parsed.goal||entry.expires<=Date.now()||entry.review?.confirmationId!==g.confirmationId||JSON.stringify(entry.review.plan)!==JSON.stringify(parsed.plan))throw Error('Review the exact changed plan first.')
      if(entry.source==='manual-live'){
        const owner=BrowserWindow.fromWebContents(event.sender)
        if(!owner)throw Error('Run confirmation unavailable.')
        const reviewed=entry.review,reviewEpoch=entry.reviewEpoch
        delete entry.review
        const answer=await dialog.showMessageBox(owner,{type:'question',message:'Run the reviewed plan with real bots?',detail:`${reviewed.estimatedReplies} estimated bot replies; maximum ${reviewed.maxReplyAttempts} native step attempts. Provider quota can differ. Only the verified read-only isolated workers may reply; the previously reviewed bounded code is sent to each step. No file edits, commands or reused approvals.`,buttons:['Cancel','Run'],defaultId:0,cancelId:0,noLink:true})
        if(answer.response!==1||!isAuthorizedSender(event)||generatedDraftReceipts.get(g.draftId)!==entry||entry.reviewEpoch!==reviewEpoch||entry.review)throw Error('Group Run cancelled.')
      }
      generatedDraftReceipts.delete(g.draftId)
    }
    return queryDaemon(`/teams/${encodeURIComponent(parsed.teamId)}/runs`, TeamStartRunResponseDtoSchema, {
      timeoutMs: 60_000,
      method: 'POST',
      body: {
        goal: parsed.goal,
        idempotencyKey: parsed.idempotencyKey,
        plan: parsed.plan,
        autoExecute: parsed.autoExecute,
        generatedConfirmation: parsed.generatedConfirmation,
      },
    })
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_RUN_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamId } = TeamIdParamSchema.parse(params)
    return queryDaemon(
      `/teams/${encodeURIComponent(teamId)}/runs`,
      z.object({ runs: z.array(TeamRunDtoSchema) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_RUN_GET, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamRunId } = TeamRunIdParamSchema.parse(params)
    return queryDaemon(`/teams/runs/${encodeURIComponent(teamRunId)}`, TeamRunDtoSchema)
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_RUN_CANCEL, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamRunId } = TeamRunIdParamSchema.parse(params)
    return queryDaemon(
      `/teams/runs/${encodeURIComponent(teamRunId)}/cancel`,
      z.object({ run: TeamRunDtoSchema }).or(TeamRunDtoSchema),
      { method: 'POST' },
    )
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_RUN_TASKS, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamRunId } = TeamRunIdParamSchema.parse(params)
    return queryDaemon(
      `/teams/runs/${encodeURIComponent(teamRunId)}/tasks`,
      z.object({ tasks: z.array(TeamTaskDtoSchema) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_RUN_DIAGNOSTICS, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamRunId } = TeamRunIdParamSchema.parse(params)
    return queryDaemon(`/teams/runs/${encodeURIComponent(teamRunId)}/diagnostics`, TeamDiagnosticsDtoSchema)
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_RUN_USAGE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamRunId } = TeamRunIdParamSchema.parse(params)
    return queryDaemon(`/teams/runs/${encodeURIComponent(teamRunId)}/usage`, TeamAggregateUsageDtoSchema)
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_RUN_APPROVALS, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const { teamRunId } = TeamRunIdParamSchema.parse(params)
    return queryDaemon(
      `/teams/runs/${encodeURIComponent(teamRunId)}/approvals`,
      z.object({ approvals: z.array(TeamRunApprovalDtoSchema) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.TEAMS_MESSAGES_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedTeamsIpcPayload(params)
    const parsed = ListTeamMessagesIpcInputSchema.parse(params)
    const qs = new URLSearchParams()
    if (parsed.teamRunId) qs.set('teamRunId', parsed.teamRunId)
    if (parsed.viewerBotId) qs.set('viewerBotId', parsed.viewerBotId)
    if(parsed.searchAnchorMessageId)qs.set('searchAnchorMessageId',parsed.searchAnchorMessageId)
    if (parsed.afterSeq !== undefined) qs.set('afterSeq', String(parsed.afterSeq))
    if (parsed.limit !== undefined) qs.set('limit', String(parsed.limit))
    return queryDaemon(
      `/teams/${encodeURIComponent(parsed.teamId)}/messages?${qs.toString()}`,
      z.object({ messages: z.array(TeamMessageDtoSchema) }),
    )
  })

  function assertBoundedRoutinesIpcPayload(raw: unknown): void {
    if (raw === undefined || raw === null) return
    const serialized = JSON.stringify(raw)
    if (serialized === undefined || Buffer.byteLength(serialized, 'utf8') > 256 * 1024) {
      throw new Error('Routines IPC payload exceeds maximum size')
    }
    const checkShape = (val: unknown, depth: number): void => {
      if (depth > 12) throw new Error('Routines IPC payload exceeds maximum nesting depth')
      if (Array.isArray(val)) {
        if (val.length > 200) throw new Error('Routines IPC payload array exceeds maximum length')
        for (const item of val) checkShape(item, depth + 1)
      } else if (val && typeof val === 'object') {
        const entries = Object.entries(val as Record<string, unknown>)
        if (entries.length > 64) throw new Error('Routines IPC payload object exceeds maximum keys')
        for (const [, v] of entries) checkShape(v, depth + 1)
      }
    }
    checkShape(raw, 0)
  }

  ipcMain.handle(IPC_CHANNELS.ROUTINES_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const parsed = ListRoutinesIpcInputSchema.parse(params ?? {})
    const qs = new URLSearchParams()
    if (parsed.botId) qs.set('botId', parsed.botId)
    if (parsed.includeArchived) qs.set('includeArchived', 'true')
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return queryDaemon(`/routines${suffix}`, z.object({ routines: z.array(RoutineRecordDtoSchema) }))
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_GET, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId } = RoutineScopeParamSchema.parse(params)
    return queryDaemon(
      `/routines/${encodeURIComponent(routineId)}?botId=${encodeURIComponent(botId)}`,
      RoutineRecordDtoSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_CREATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const parsed = CreateRoutineIpcInputSchema.parse(params)
    return queryDaemon('/routines', RoutineRecordDtoSchema, { method: 'POST', body: parsed })
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_UPDATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const parsed = UpdateRoutineIpcInputSchema.parse(params)
    return queryDaemon(
      `/routines/${encodeURIComponent(parsed.routineId)}`,
      RoutineRecordDtoSchema,
      { method: 'PATCH', body: parsed },
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_ENABLE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId } = RoutineScopeParamSchema.parse(params)
    return queryDaemon(
      `/routines/${encodeURIComponent(routineId)}/enable`,
      RoutineRecordDtoSchema,
      { method: 'POST', body: { botId } },
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_DISABLE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId } = RoutineScopeParamSchema.parse(params)
    return queryDaemon(
      `/routines/${encodeURIComponent(routineId)}/disable`,
      RoutineRecordDtoSchema,
      { method: 'POST', body: { botId } },
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_RESTORE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId } = RoutineScopeParamSchema.parse(params)
    return queryDaemon(`/routines/${encodeURIComponent(routineId)}/restore`, RoutineRecordDtoSchema, { method: 'POST', body: { botId } })
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_ARCHIVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId } = RoutineScopeParamSchema.parse(params)
    return queryDaemon(
      `/routines/${encodeURIComponent(routineId)}/archive`,
      RoutineRecordDtoSchema,
      { method: 'POST', body: { botId } },
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_TRIGGER, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const parsed = TriggerRoutineIpcInputSchema.parse(params)
    return queryDaemon(
      `/routines/${encodeURIComponent(parsed.routineId)}/trigger`,
      RoutineTriggerResponseDtoSchema,
      { method: 'POST', body: parsed },
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_TASK_GET, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { taskId, botId } = RoutineTaskParamSchema.parse(params)
    return queryDaemon(
      `/routines/tasks/${encodeURIComponent(taskId)}?botId=${encodeURIComponent(botId)}`,
      RoutineTaskDtoSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_TASK_CANCEL, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { taskId, botId } = RoutineTaskParamSchema.parse(params)
    return queryDaemon(
      `/routines/tasks/${encodeURIComponent(taskId)}/cancel`,
      RoutineTaskDtoSchema,
      { method: 'POST', body: { botId } },
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_PREVIEW, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId, count } = RoutineCountParamSchema.parse(params)
    const qs = new URLSearchParams({ botId })
    if (count !== undefined) qs.set('count', String(count))
    return queryDaemon(
      `/routines/${encodeURIComponent(routineId)}/preview?${qs.toString()}`,
      RoutinePreviewDtoSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_DIAGNOSE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId } = RoutineScopeParamSchema.parse(params)
    return queryDaemon(
      `/routines/${encodeURIComponent(routineId)}/diagnose?botId=${encodeURIComponent(botId)}`,
      RoutineDiagnosticsDtoSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_SIMULATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId, count } = RoutineCountParamSchema.parse(params)
    const qs = new URLSearchParams({ botId })
    if (count !== undefined) qs.set('count', String(count))
    return queryDaemon(
      `/routines/${encodeURIComponent(routineId)}/simulate?${qs.toString()}`,
      RoutineSimulationDtoSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_IMPORT_PREVIEW, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const parsed = ImportRoutineIpcInputSchema.parse(params)
    return queryDaemon('/routines/import-preview', RoutineImportPreviewDtoSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_IMPORT_COMMIT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const parsed = ImportRoutineIpcInputSchema.parse(params)
    return queryDaemon('/routines/import-commit', RoutineImportCommitDtoSchema, {
      method: 'POST',
      body: parsed,
    })
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_EXPORT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { botId } = z.object({ botId: BotIdSchema }).strict().parse(params)
    return queryDaemon(`/routines/export?botId=${encodeURIComponent(botId)}`, RoutineExportBundleDtoSchema)
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_STATS, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId } = RoutineScopeParamSchema.parse(params)
    return queryDaemon(
      `/routines/${encodeURIComponent(routineId)}/stats?botId=${encodeURIComponent(botId)}`,
      RoutineStatsDtoSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINES_HISTORY, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { routineId, botId, count } = RoutineCountParamSchema.parse(params)
    const qs = new URLSearchParams({ botId })
    if (count !== undefined) qs.set('count', String(count))
    return queryDaemon(
      `/routines/${encodeURIComponent(routineId)}/history?${qs.toString()}`,
      z.object({ tasks: z.array(RoutineTaskDtoSchema) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINE_NOTIFICATIONS_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const parsed = ListRoutineNotificationsIpcInputSchema.parse(params)
    const qs = new URLSearchParams({ botId: parsed.botId })
    if (parsed.unreadOnly) qs.set('unreadOnly', 'true')
    if (parsed.limit !== undefined) qs.set('limit', String(parsed.limit))
    return queryDaemon(
      `/routine-notifications?${qs.toString()}`,
      z.object({ notifications: z.array(RoutineNotificationDtoSchema) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINE_NOTIFICATIONS_UNREAD_COUNT, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { botId } = z.object({ botId: BotIdSchema }).strict().parse(params)
    return queryDaemon(
      `/routine-notifications/unread-count?botId=${encodeURIComponent(botId)}`,
      z.object({ unreadCount: z.number().int().nonnegative() }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINE_NOTIFICATIONS_MARK_READ, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { notificationId, botId } = RoutineNotificationParamSchema.parse(params)
    return queryDaemon(
      `/routine-notifications/${encodeURIComponent(notificationId)}/mark-read`,
      RoutineNotificationDtoSchema,
      { method: 'POST', body: { botId } },
    )
  })

  ipcMain.handle(IPC_CHANNELS.ROUTINE_NOTIFICATIONS_DISMISS, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedRoutinesIpcPayload(params)
    const { notificationId, botId } = RoutineNotificationParamSchema.parse(params)
    return queryDaemon(
      `/routine-notifications/${encodeURIComponent(notificationId)}/dismiss`,
      RoutineNotificationDtoSchema,
      { method: 'POST', body: { botId } },
    )
  })

  // ── Computer Use IPC Handlers (CU.4) ──────────────────────────────────────
  const assertBoundedComputerUseIpcPayload = (raw: unknown): void => {
    assertBoundedRoutinesIpcPayload(raw)
  }

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_CAPABILITIES, async (event) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    return queryDaemon('/computer-use/capabilities', ComputerUseCapabilitiesDtoSchema)
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_SESSION_CREATE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const parsed = CreateComputerUseSessionInputSchema.parse(params)
    return queryDaemon('/computer-use/sessions', ComputerUseSessionDtoSchema, {
      method: 'POST',
      body: parsed,
      timeoutMs: BOT_BROWSER_MS,
    })
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_SESSION_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const parsed = ListComputerUseSessionsInputSchema.parse(params ?? {})
    const qs = new URLSearchParams()
    if (parsed.botId) qs.set('botId', parsed.botId)
    if (parsed.limit !== undefined) qs.set('limit', String(parsed.limit))
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return queryDaemon(
      `/computer-use/sessions${suffix}`,
      z.object({ sessions: z.array(ComputerUseSessionDtoSchema).max(100) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_SESSION_GET, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const { sessionId } = ComputerUseSessionIdParamSchema.parse(params)
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(sessionId)}`,
      ComputerUseSessionDtoSchema,
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_OBSERVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const { sessionId, tabId } = ComputerUseObserveInputSchema.parse(params)
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(sessionId)}/observe`,
      ComputerUseObservationDtoSchema,
      { method: 'POST', body: tabId ? { tabId } : {}, timeoutMs: BOT_BROWSER_MS },
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_APPROVAL_REQUEST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const parsed = RequestComputerUseApprovalInputSchema.parse(params)
    const { sessionId, ...body } = parsed
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(sessionId)}/approvals`,
      ComputerUseApprovalDtoSchema,
      { method: 'POST', body },
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_APPROVAL_RESOLVE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const { sessionId, approvalId, decision } = ResolveComputerUseApprovalInputSchema.parse(params)
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(sessionId)}/approvals/${encodeURIComponent(approvalId)}/resolve`,
      ComputerUseApprovalDtoSchema,
      { method: 'POST', body: { decision } },
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_APPROVAL_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const { sessionId, limit } = ComputerUseSessionListParamSchema.parse(params)
    const qs = limit !== undefined ? `?limit=${limit}` : ''
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(sessionId)}/approvals${qs}`,
      z.object({ approvals: z.array(ComputerUseApprovalDtoSchema).max(100) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_ACTION_EXECUTE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const parsed = ExecuteComputerUseActionInputSchema.parse(params)
    const { sessionId, ...body } = parsed
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(sessionId)}/actions`,
      ExecuteComputerUseActionResultDtoSchema,
      { method: 'POST', body, timeoutMs: BOT_BROWSER_MS },
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_LEDGER_LIST, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const { sessionId, limit } = ComputerUseSessionListParamSchema.parse(params)
    const qs = limit !== undefined ? `?limit=${limit}` : ''
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(sessionId)}/ledger${qs}`,
      z.object({ entries: z.array(ComputerUseLedgerEntryDtoSchema).max(100) }),
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_SESSION_CLOSE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const { sessionId } = ComputerUseSessionIdParamSchema.parse(params)
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(sessionId)}/close`,
      ComputerUseSessionDtoSchema,
      { method: 'POST', body: {}, timeoutMs: BOT_BROWSER_MS },
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_EMERGENCY_STOP, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    assertBoundedComputerUseIpcPayload(params)
    const { sessionId, reason } = ComputerUseEmergencyStopInputSchema.parse(params)
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(sessionId)}/emergency-stop`,
      z.object({ session: ComputerUseSessionDtoSchema, confirmed: z.boolean() }),
      { method: 'POST', body: reason ? { reason } : {}, timeoutMs: BOT_BROWSER_MS },
    )
  })

  ipcMain.handle(IPC_CHANNELS.COMPUTER_USE_TEST_FIXTURE, async (event, params) => {
    if (!isAuthorizedSender(event)) throw new Error('Unauthorized IPC sender')
    if (process.env.GHOST_CU_ENABLE_TEST_FIXTURE !== '1') {
      throw new Error('Test fixture endpoint is disabled')
    }
    assertBoundedComputerUseIpcPayload(params)
    const parsed = z
      .object({
        sessionId: z.string().min(1).max(128),
        routes: z.record(z.string().max(128), z.string().max(16_384)),
        port: z.number().int().min(0).max(65535).optional(),
      })
      .strict()
      .parse(params)
    return queryDaemon(
      `/computer-use/sessions/${encodeURIComponent(parsed.sessionId)}/test-fixture`,
      z.object({ baseUrl: z.string().url() }),
      { method: 'POST', body: { routes: parsed.routes, port: parsed.port ?? 0 }, timeoutMs: BOT_BROWSER_MS },
    )
  })
}

/** An http(s) link the chat may open; null for anything else. */
function webLink(raw: string) {
  try { return parseBrowserUrl(raw).href } catch { return null }
}

// A link opens in the in-app Browser; the system browser only when chosen from the right-click menu.
async function openInAppBrowser(url: string) {
  const browser = workspaceBrowser
  if (!browser || !mainWindow) return
  const { tabs, active } = await browser.command({ kind: 'state' })
  // The same page again, else an empty tab, else a new one, else (all four used) the current one.
  let tabId = (tabs.find(tab => tab.url === url) ?? tabs.find(tab => !tab.url))?.id
  if (!tabId && tabs.length < 4) tabId = (await browser.command({ kind: 'new' })).active ?? undefined
  tabId ??= active ?? undefined
  if (!tabId) return
  mainWindow.webContents.send('ghost:workspace:show-browser')
  await browser.command({ kind: 'select', tabId })
  if (tabs.find(tab => tab.id === tabId)?.url !== url) await browser.command({ kind: 'navigate', tabId, url })
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: app.getName(),
    frame: Boolean(cliFixtureRoot || (terminalFixtureRoot && !workspaceFixtureRequested)),
    backgroundColor: '#181818',
    webPreferences: {
      preload: join(__dirname, cliFixtureRoot ? 'cli-fixture-preload.cjs' : activityDemoRequested ? 'activity-demo-preload.cjs' : workspaceFixtureRequested ? 'workspace-fixture-preload.cjs' : terminalFixtureRoot ? 'terminal-fixture-preload.cjs'
        : nativeTerminalMode === 'review' ? 'workspace-terminal-review-preload.cjs'
        : nativeTerminalMode === 'daily' ? 'workspace-terminal-preload.cjs' : 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  })

  const publishWindowState = () => {
    if (!win.webContents.isDestroyed()) win.webContents.send('ghost:workspace:window-state', win.isMaximized())
  }
  win.on('maximize', publishWindowState)
  win.on('unmaximize', publishWindowState)
  win.webContents.on('before-input-event', (event, input) => {
    const action = resolveZoomShortcutAction(input)
    if (!action) return
    event.preventDefault()
    win.webContents.setZoomLevel(computeNextZoomLevel(win.webContents.getZoomLevel(), action))
  })
  win.webContents.on('will-prevent-unload', event => {
    if (installingUpdate) return event.preventDefault() // Already confirmed.
    const answer = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Close', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'Close Ghost Bot?', detail: 'Terminals are still open, files are not saved, or diff notes are not in a chat yet. Closing stops the terminals and loses the unsaved changes and notes.',
    })
    if (answer === 0) event.preventDefault()
    else quitting = false
  })
  // No window is ever opened; a clicked web link goes to the in-app Browser.
  win.webContents.setWindowOpenHandler(details => {
    const url = webLink(details.url)
    if (url) void openInAppBrowser(url).catch(() => {})
    return { action: 'deny' }
  })
  win.webContents.on('context-menu', (_event, params) => {
    const url = webLink(params.linkURL)
    if (!url) return
    Menu.buildFromTemplate([
      { label: 'Open in app browser', click: () => void openInAppBrowser(url).catch(() => {}) },
      { label: 'Open in system browser', click: () => void shell.openExternal(url).catch(() => {}) },
      { type: 'separator' },
      { label: 'Copy link address', click: () => clipboard.writeText(url) },
    ]).popup({ window: win })
  })
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedNavigationUrl(targetUrl, devOrigin, distIndexUrl)) {
      event.preventDefault()
    }
  })

  if (devOrigin) {
    void win.loadURL(devOrigin)
  } else {
    void win.loadFile(distIndexPath)
  }

  return win
}

// Both modes require the reviewed, system-owned packaged build. The regular profile
// stays unchanged unless the administrator separately accepted provider coexistence.
const nativeLaunchEligible = app.isPackaged && !fixtureRoot && !devOrigin &&
  !app.commandLine.hasSwitch('no-sandbox') && process.env.GHOST_BOT_SMOKE_EXIT !== '1' &&
  (process.platform === 'linux' || windows) && process.arch === 'x64'
if (workspaceTerminalReviewRequested) {
  if (!nativeLaunchEligible || !readNativeTerminalInstall()) {
    throw new Error('Native terminal review requires the system-owned Fedora RPM and no fixture or development flags.')
  }
  nativeTerminalMode = 'review'
  workspaceTerminalRoot = mkdtempSync(join(realpathSync(tmpdir()), 'ghost-native-'))
  mkdirSync(join(workspaceTerminalRoot, 'state'), { mode: 0o700 })
}
const isolatedTerminalProfile = fixtureRoot ?? (nativeTerminalMode === 'review' ? workspaceTerminalRoot : undefined)
if (isolatedTerminalProfile) {
  process.env.GHOST_BOT_DATA_DIR = join(isolatedTerminalProfile, 'state')
  process.env.GHOST_BOT_RUNTIME_MODE = 'mock'
  app.setPath('appData', isolatedTerminalProfile)
}
if (windows && process.env.GHOST_BOT_SMOKE_EXIT === '1') {
  windowsSmokeRoot = mkdtempSync(join(realpathSync(tmpdir()), 'ghost-win-smoke-'))
}
const developmentProfile = configureV02Profile(windowsSmokeRoot)
const ownsDesktopProfile = app.requestSingleInstanceLock()
if (!ownsDesktopProfile) app.quit()
else app.on('second-instance', () => {
  if (quitting || !mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
})

app.whenReady().then(async () => {
  // Electron's default menu closes the window on Ctrl+W and reloads it on Ctrl+R, losing what was typed.
  if (app.isPackaged) Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []), { role: 'editMenu' },
  ]))
  if (!ownsDesktopProfile) return
  // The downloaded installer is not kept: installed, or declined and fetched again on the next update.
  // On Windows the installer may still be closing; what it holds is removed at the next start.
  const pendingUpdate = app.isPackaged ? updaterPendingDir(process.platform, process.resourcesPath, process.env, homedir()) : null
  if (pendingUpdate) void rm(pendingUpdate, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [buildCspHeader()],
      },
    })
  })

  try {
    if (!workspaceTerminalReviewRequested && nativeLaunchEligible && hostRuntimeMode !== 'mock' &&
        readNativeTerminalInstall()) {
      workspaceTerminalRoot = mkdtempSync(join(realpathSync(tmpdir()), 'ghost-native-'))
      nativeTerminalMode = 'daily'
    }
    await startDaemon(developmentProfile)
    const terminalRoot = terminalFixtureRoot ?? workspaceTerminalRoot
    if (terminalRoot) {
      terminalFixture = new TerminalFixtureController({
        root: terminalRoot, production: Boolean(workspaceTerminalRoot), userShells: nativeTerminalMode === 'daily',
        resources: app.isPackaged ? join(process.resourcesPath, 'native-pty') : join(appRoot, 'dist-native'),
        assetManifest: join(__dirname, 'native-pty', 'asset-digests.json'),
        authorized: isAuthorizedSender, epoch: () => projectNavigationEpoch, window: () => mainWindow,
        query: queryDaemon,
      })
      await terminalFixture.initialize()
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'The Ghost Bot background process did not start.'
    console.error('Failed to start daemon:', message)
    await stopFixture()
    if (!quitting && !fixtureRoot && nativeTerminalMode !== 'review' && process.env.GHOST_BOT_SMOKE_EXIT !== '1') {
      dialog.showErrorBox('Ghost Bot could not start', message)
    }
    app.exit(1)
    return
  }

  if (cliFixtureRoot) {
    registerCliFixture(queryDaemon, isAuthorizedSender, () => projectNavigationEpoch,
      () => !quitting && mainWindow?.isFocused() === true)
  } else {
    registerIpcHandlers()
    if (activityDemoRoot) {
      for (const action of ['read', 'reset', 'next'] as const) {
        ipcMain.handle('v26:activity-demo:' + action, async (event, raw) => {
          const authorized = () => !quitting && isAuthorizedSender(event) &&
            (action === 'read' || mainWindow?.isFocused() === true)
          if (!authorized()) throw Error('Activity demo request unauthorized')
          const epoch = projectNavigationEpoch
          const body = (action === 'reset' ? ActivityReset : action === 'next' ? ActivityAdvance : ActivityLane).parse(raw)
          const result = await queryDaemon('/activity-demo/' + action,
            action === 'read' ? ActivityProjection.nullable() : ActivityProjection, { method: 'POST', body, timeoutMs: 9000 })
          if (!authorized() || epoch !== projectNavigationEpoch) throw Error('Activity demo request stale')
          return result
        })
      }
    }
  }
  mainWindow = createMainWindow()
  workspaceBrowser = new WorkspaceBrowserController(mainWindow)
  mainWindow.webContents.on('did-start-navigation', (event) => {
    if (event.isMainFrame && !event.isSameDocument) {
      projectNavigationEpoch++
      terminalFixture?.detachAll()
      workspaceBrowser?.closeAll()
    }
  })
  mainWindow.webContents.on('render-process-gone', () => {
    projectNavigationEpoch++
    terminalFixture?.detachAll()
  })

  if (process.env.GHOST_BOT_SMOKE_EXIT === '1') {
    const consoleErrors: string[] = []
    mainWindow.webContents.on('console-message', (event) => {
      if (event.level === 'error') consoleErrors.push(event.message)
    })
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        void mainWindow?.webContents
          .executeJavaScript(`(async () => {
            if (!window.ghostBot) throw new Error('Missing preload bridge');
            const info = await window.ghostBot.getAppInfo();
            const health = await window.ghostBot.getDaemonHealth();
            const providers = await window.ghostBot.listProviders();
            const rootText = document.getElementById('root')?.innerText ?? '';
            return { info, health, providersCount: providers.length, hasRoot: rootText.length > 0 };
          })()`)
          .then((res: { info: { sandboxed: boolean }; health: { ok: boolean }; providersCount: number; hasRoot: boolean }) => {
            if (!res.info.sandboxed || !res.health.ok || res.providersCount < 1 || !res.hasRoot || consoleErrors.length > 0) {
              console.error('Smoke verification failed:', JSON.stringify({ res, consoleErrors }))
              quitting = true
              void stopDaemon().finally(() => app.exit(1))
              return
            }
            console.log('Smoke verification passed:', JSON.stringify(res))
            quitting = true
            void stopDaemon().finally(() => app.exit(0))
          })
          .catch((err: unknown) => {
            console.error('Smoke script error:', err)
            quitting = true
            void stopDaemon().finally(() => app.exit(1))
          })
      }, 400)
    })
  }
})

function stopFixture() {
  fixtureQuit ??= (terminalFixture?.stop() ?? Promise.resolve(true)).then(clean => {
    if (!clean) console.error('Terminal fixture shutdown could not confirm every process scope')
    return clean
  }).catch(() => {
    console.error('Terminal shutdown failed')
    return false
  }).then(async clean => {
    await stopDaemon()
    if (clean && workspaceTerminalRoot) await rm(workspaceTerminalRoot, { recursive: true, force: true })
  }).finally(() => {
    terminalStopped = true
  })
  return fixtureQuit
}

function quitWithFixture() {
  if ((!terminalFixture && !cliFixtureRoot) || terminalStopped) return false
  quitting = true
  if (!fixtureQuit) void stopFixture().then(() => app.quit())
  return true
}

let daemonQuit: Promise<void> | undefined
let retiredDaemonOnQuit = false
app.on('before-quit', (event) => {
  workspaceBrowser?.closeAll()
  quitting = true
  if (quitWithFixture()) { event.preventDefault(); return }
  if (!retiredDaemonOnQuit && (daemonQuit || daemonChild || runtimeDir)) {
    event.preventDefault()
    daemonQuit ??= stopDaemon().finally(() => {
      retiredDaemonOnQuit = true
      app.quit()
    })
  }
})

app.on('window-all-closed', () => {
  if (quitWithFixture()) return
  quitting = true
  void stopDaemon().finally(() => {
    app.quit()
  })
})

process.on('SIGINT', () => {
  if (quitWithFixture()) return
  quitting = true
  void stopDaemon().finally(() => app.quit())
})

process.on('SIGTERM', () => {
  if (quitWithFixture()) return
  quitting = true
  void stopDaemon().finally(() => app.quit())
})
