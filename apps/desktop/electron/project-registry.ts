import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import {
  SharedRulesInput, SharedRulesWriteInput, SharedRulesPreview, SharedRulesFile, SharedRulesResult, DIFFERENT_FOLDER, GitInspection, ProjectFile, ProjectFileInput, ProjectFileList, ProjectFileListInput, ProjectFileSaved, ProjectFileSaveInput, ProjectFileSaveTicket, projectFileLimit, ProjectGitStatus, ProjectKey, ProjectList, ProjectRegistration, ProjectRename, ProjectTarget, RegistrationResult,
  TrustChallenge, WorktreeInventory, SystemTerminalChallenge, SystemTerminalDirectory, OpenSystemTerminal, AGENT_CLI_LABELS,
  FileConflictQuery, FileConflictResult, GroupFileStop, GitWriteTarget, GitWriteRequest, GitWriteState, GitWriteTicket, GitWriteResult, PullRequestsRequest, PullRequestList, OpenPullRequest,
} from '@ghost-bot/shared-types/project-registry'
import type { FilePreview } from '@ghost-bot/shared-types/file-preview'
import type { IpcMainInvokeEvent, BrowserWindow } from 'electron'
import { z } from 'zod'
import type { AgentCli, SystemTerminalDirectory as TerminalDirectory } from '@ghost-bot/shared-types/project-registry'
import type { SystemTerminal } from './system-terminal-choice.js'
import type * as GitCreate from './git-create.js'
import type * as RealAppCheck from './real-app-check.js'

type MainEvent = IpcMainInvokeEvent
type Query = <T>(path: string, schema: z.ZodType<T>, options: {
  method: 'POST'; body: unknown; timeoutMs: number
}) => Promise<T>

interface ProjectMainDependencies {
  handle: (channel: string, listener: (event: MainEvent, raw: unknown) => Promise<unknown>) => void
  window: () => BrowserWindow | null
  authorized: (event: MainEvent) => boolean
  epoch: () => number
  query: Query
  choose: (window: BrowserWindow, defaultPath?: string, purpose?: 'add' | 'create') => Promise<Electron.OpenDialogReturnValue>
  systemTerminal?: {
    available: () => boolean
    /** The reviewed terminal the user's desktop configuration selects; null when none can be used. */
    choose: () => SystemTerminal | null
    /** Absolute path of an installed official CLI; null when it is missing. */
    locateAgent: (agent: AgentCli) => string | null
    confirm: (window: BrowserWindow, path: string, terminal: SystemTerminal, agent?: { name: string; program: string }) => Promise<Electron.MessageBoxReturnValue>
    open: (directory: TerminalDirectory, guard: () => void, terminal: SystemTerminal, program?: string) => Promise<void>
  }
  removal?: {
    confirm: (window: BrowserWindow, path: string) => Promise<Electron.MessageBoxReturnValue>
    stopSessions: (projectId: string, remove: () => Promise<void>) => Promise<void>
  }
  confirmGitWrite?: (window: BrowserWindow, ticket: z.infer<typeof GitWriteTicket>) => Promise<Electron.MessageBoxReturnValue>
  confirmSharedRules?: (window:BrowserWindow, preview:SharedRulesPreview,selected:SharedRulesFile)=>Promise<Electron.MessageBoxReturnValue>
  confirmFileSave?: (window: BrowserWindow, root: string, relativePath: string) => Promise<Electron.MessageBoxReturnValue>
  /** The chosen folder is not the one the project had. */
  confirmOtherFolder?: (window: BrowserWindow, before: string, after: string) => Promise<Electron.MessageBoxReturnValue>
  consent: (window: BrowserWindow, path: string) => Promise<Electron.MessageBoxReturnValue>
  /** Opens a checked web address in the system browser. */
  openLink?: (url: string) => Promise<void>
  picture?: (url: string) => Promise<string | null>
  /** Injected, so this module stays loadable without a build. */
  git?: typeof GitCreate
  preview?: (root: string, path: string) => Promise<FilePreview>
  /** Where real-app checks keep their runs, one folder per project. */
  checks?: typeof RealAppCheck & { root: string }
  /** Shows a file in the system's file manager. */
  reveal?: (path: string) => void
  confirmWorktree?: (window: BrowserWindow, folder: string, branch: string) => Promise<Electron.MessageBoxReturnValue>
  confirmWorktreeRemoval?: (window: BrowserWindow, folder: string) => Promise<Electron.MessageBoxReturnValue>
}

/** Main is the only component with both the native dialog and the authenticated daemon transport. */
export function registerProjectHandlers(deps: ProjectMainDependencies) {
  const empty = z.strictObject({})
  const query = <T>(path: string, schema: z.ZodType<T>, body: unknown, timeoutMs = 6500) =>
    deps.query('/project-registry/' + path, schema, { method: 'POST', body, timeoutMs })
  /** The daemon refuses a look while two background reads run; what a click needs waits for its turn. */
  const look = async <T>(path: string, schema: z.ZodType<T>, body: unknown): Promise<T> => {
    for (const wait of [150, 400, 900]) {
      try { return await query(path, schema, body) } catch (error) {
        if (!(error instanceof Error) || !error.message.includes('Project inspection is busy')) throw error
      }
      await new Promise(resolve => setTimeout(resolve, wait))
    }
    return query(path, schema, body)
  }
  let dialogActive = false
  const register = <T>(
    suffix: string, schema: z.ZodType<T>,
    action: (body: T, guard: () => void) => Promise<unknown>,
  ) => {
    deps.handle('ghost:project-registry:' + suffix, async (event, raw) => {
      const epoch = deps.epoch()
      const guard = () => {
        if (!deps.authorized(event) || epoch !== deps.epoch()) throw new Error('Unauthorized or stale project request')
      }
      guard()
      return await action(schema.parse(raw), guard)
    })
  }
  const withDialog = async <T>(use: (window: BrowserWindow) => Promise<T>) => {
    const window = deps.window()
    if (!window || window.isDestroyed() || !window.isFocused() || dialogActive) {
      throw new Error('An active application window is required for workspace authorization')
    }
    dialogActive = true
    try { return await use(window) } finally { dialogActive = false }
  }

  // No file path or executable is accepted. Check the window again after asynchronous inspection.
  deps.handle('ghost:project:conflicts', async (event, raw) => {
    const epoch = deps.epoch()
    const guard = () => { if (!deps.authorized(event) || deps.epoch() !== epoch) throw new Error('Unauthorized or stale conflict request') }
    guard()
    const body = FileConflictQuery.parse(raw)
    const result = await query('git/file-conflict-view', FileConflictResult, body, 13_000)
    guard()
    return result
  })
  register('git:stop-group-file-writer',GroupFileStop, async (body,guard) => {
    guard()
    if (!deps.window()?.isFocused()) throw new Error('An active application window is required to stop a writer')
    const response=await query('git/stop-group-file-writer',z.strictObject({requested:z.literal(true)}),body,13_000)
    guard()
    return response
  })
  register('list', empty, (body) => look('list', ProjectList, body))
  register('add', z.strictObject({ near: ProjectKey.shape.projectId.optional() }), ({ near }, guard) => withDialog(async (window) => {
    // Only a registered id crosses from the renderer; Main resolves the folder the chooser opens in.
    const from = near && (await look('list', ProjectList, {})).projects.find(item => item.projectId === near)?.path
    guard()
    const selection = await deps.choose(window, from, 'add')
    guard()
    if (selection.canceled || selection.filePaths.length !== 1) return null
    return await query('register-selected', RegistrationResult, { path: selection.filePaths[0] })
  }))
  // The folder comes from the registry or a native chooser; the window only ever names things.
  const registered = async (projectId: string) =>
    (await look('list', ProjectList, {})).projects.find(item => item.projectId === projectId && item.availability === 'available')
  register('branches', ProjectKey, async ({ projectId }) => {
    const project = await registered(projectId)
    return project && deps.git ? await deps.git.listBranches(project.path).catch(() => []) : []
  })
  // Only the account name leaves the computer, to GitHub, for its public picture.
  register('icon', ProjectKey, async ({ projectId }) => {
    const project = await registered(projectId)
    const owner = project && deps.picture && deps.git ? await deps.git.repositoryOwner(project.path) : null
    return owner ? await deps.picture!(`https://github.com/${owner}.png?size=40`).catch(() => null) : null
  })
  register('add-worktree', ProjectKey.extend({ branch: z.string().min(1).max(120), from: z.string().max(200).optional() }),
    ({ projectId, branch, from }, guard) => withDialog(async (window) => {
      const project = await registered(projectId)
      const git = deps.git
      if (!project || !git || !deps.confirmWorktree) return null
      if ((await deps.confirmWorktree(window, git.worktreeFolder(project.path, branch), branch)).response !== 1) return null
      guard()
      const folder = await git.addWorktree(project.path, branch, from)
      guard()
      return await query('register-selected', RegistrationResult, { path: folder })
    }))
  register('remove-worktree', ProjectKey, (body, guard) => withDialog(async window => {
    const project = await registered(body.projectId)
    const { git, removal } = deps
    if (!project || !git || !removal || !deps.confirmWorktreeRemoval) return false
    const remove = await git.removableWorktree(project.path)
    guard()
    if ((await deps.confirmWorktreeRemoval(window, project.path)).response !== 1) return false
    guard()
    await removal.stopSessions(body.projectId, async () => {
      guard()
      await remove()
      await query('remove', z.null(), body)
    })
    return true
  }))
  register('create', z.strictObject({ name: z.string().regex(/^[\p{L}\p{N}_][\p{L}\p{N}_ .-]{0,63}$/u) }), ({ name }, guard) => withDialog(async (window) => {
    const selection = await deps.choose(window, undefined, 'create')
    guard()
    if (!deps.git || selection.canceled || selection.filePaths.length !== 1) return null
    const folder = await deps.git.createRepository(selection.filePaths[0]!, name)
    guard()
    return await query('register-selected', RegistrationResult, { path: folder })
  }))
  register('clone', z.strictObject({ address: z.string().max(200) }), ({ address }, guard) => withDialog(async (window) => {
    if (!deps.git?.githubRepository(address)) throw new Error('Not a GitHub repository address')
    const selection = await deps.choose(window, undefined, 'create')
    guard()
    if (selection.canceled || selection.filePaths.length !== 1) return null
    const folder = await deps.git.cloneRepository(selection.filePaths[0]!, address)
    guard()
    return await query('register-selected', RegistrationResult, { path: folder })
  }))
  // A worktree git already lists for a registered project: the window names it, git says where it is.
  register('open-worktree', ProjectKey.extend({ worktreeId: z.string().max(200) }), async ({ projectId, worktreeId }, guard) => {
    const inventory = await look('worktrees', WorktreeInventory, { projectId })
    const entry = inventory.kind === 'git' ? inventory.worktrees.find(item => item.worktreeId === worktreeId) : undefined
    guard()
    return entry ? await query('register-selected', RegistrationResult, { path: entry.path }) : null
  })
  register('repair', ProjectKey, (body, guard) => withDialog(async window => {
    const registry = await look('list', ProjectList, {})
    const project = registry.projects.find(item => item.projectId === body.projectId)
    if (!project) return false
    guard()
    const selection = await deps.choose(window, project.path)
    guard()
    if (selection.canceled || selection.filePaths.length !== 1) return false
    // The same folder is checked again; another one is where the folder went after a move or rename.
    const path = selection.filePaths[0]!
    const relocate = (different: boolean) => query('relocate', RegistrationResult, { projectId: project.projectId, path, different })
    const result = path === project.path ? await query('register-selected', RegistrationResult, { path })
      : await relocate(false).catch(async (error: unknown) => {
        if (!(error instanceof Error) || error.message !== DIFFERENT_FOLDER || !deps.confirmOtherFolder) throw error
        const answer = await deps.confirmOtherFolder(window, project.path, path)
        guard()
        return answer.response === 1 ? await relocate(true) : null
      })
    if (!result) return false
    return result.projectId === project.projectId
  }))
  register('open-system-terminal', OpenSystemTerminal, ({ agent, ...body }, guard) => withDialog(async window => {
    const system = deps.systemTerminal
    const terminal = system?.available() ? system.choose() : null
    if (!system || !terminal) throw new Error('The system terminal is unavailable on this desktop.')
    const program = agent && system.locateAgent(agent)
    if (agent && !program) throw new Error(`${AGENT_CLI_LABELS[agent]} is not installed in ~/.local/bin, /usr/local/bin or /usr/bin.`)
    const pending = await query('system-terminal/challenge', SystemTerminalChallenge, body)
    try {
      guard()
      if (!window.isFocused()) throw new Error('A foreground confirmation is required.')
      const answer = await system.confirm(window, pending.path, terminal,
        agent && program ? { name: AGENT_CLI_LABELS[agent], program } : undefined)
      guard()
      if (answer.response !== 1) return false
      const directory = await query('system-terminal/consume', SystemTerminalDirectory, { id: pending.id })
      guard()
      if (directory.path !== pending.path) throw new Error('The project directory changed after confirmation.')
      await system.open(directory, guard, terminal, program || undefined)
      return true
    } finally {
      await query('system-terminal/cancel', z.null(), { id: pending.id }).catch(() => {})
    }
  }))
  register('select', ProjectKey, (body) => query('select', z.null(), body))
  register('rename', ProjectRename, (body) => query('rename', z.null(), body))
  register('remove', ProjectKey, (body, guard) => withDialog(async window => {
    const removal = deps.removal
    if (!removal) throw new Error('Workspace removal is unavailable')
    const project = await query('registration', ProjectRegistration, body)
    guard()
    if (!window.isFocused()) throw new Error('Workspace removal requires a foreground confirmation')
    const decision = await removal.confirm(window, project.path)
    guard()
    if (decision.response !== 1) return false
    await removal.stopSessions(body.projectId, async () => {
      guard()
      await query('remove', z.null(), body)
    })
    return true
  }))
  register('files:list', ProjectFileListInput, async (body, guard) => {
    const result = await query('files/list', ProjectFileList, body)
    guard()
    return result
  })
  register('files:read', ProjectFileInput, async (body, guard) => {
    const result = await query('files/read', ProjectFile, body)
    guard()
    return result
  })
  // The window names a registered project; the folder itself comes from the registry.
  // One at a time: a reply with many files would otherwise use up the registry's few slots.
  let previews: Promise<unknown> = Promise.resolve()
  register('files:preview', ProjectKey.extend({ path: z.string().min(1).max(4096).regex(/^[^\p{Cc}]+$/u) }), ({ projectId, path }, guard) => {
    const read = async (): Promise<FilePreview> => {
      guard()
      const project = await registered(projectId)
      if (!project || !deps.preview) return { error: 'The project folder is not available.' }
      const result = await deps.preview(project.path, path)
      guard()
      return result
    }
    const turn = previews.then(read)
    previews = turn.catch(() => {})
    return turn
  })
  // The folder comes from the registry; the window only names a path inside it.
  register('files:reveal', ProjectFileInput, async ({ projectId, relativePath }, guard) => {
    const project = await registered(projectId)
    guard()
    if (!project || !deps.reveal) return false
    const full = resolve(project.path, relativePath)
    const inside = relative(project.path, full)
    if (!inside || inside.startsWith('..') || isAbsolute(inside) || !existsSync(full)) return false
    deps.reveal(full)
    return true
  })
  // Real-app check: the project's own `real-app-check` script, only in a project whose shell is allowed.
  const checking = new Map<string, ChildProcess>()
  const checks = deps.checks
  const checksOf = (projectId: string) => checks && join(checks.root, projectId)
  register('check:runs', ProjectKey, async ({ projectId }) => {
    const project = await registered(projectId)
    const base = checksOf(projectId)
    if (!project || !base || !checks) return { available: false, running: false, runs: [] }
    const running = checking.has(projectId)
    return { available: await checks.hasCheck(project.path), running, runs: checks.settle(await checks.listRuns(base), running) }
  })
  register('check:run', ProjectKey, async ({ projectId }, guard) => {
    const project = await registered(projectId)
    const base = checksOf(projectId)
    guard()
    if (!project || !base || !checks) return { started: false, reason: 'The project folder is not available.' }
    if (project.trust !== 'remembered' && project.trust !== 'session') return { started: false, reason: 'Allow the shell for this project first.' }
    if (!await checks.hasCheck(project.path)) return { started: false, reason: 'This project has no real-app-check script.' }
    if (checking.has(projectId)) return { started: true }
    checking.set(projectId, checks.startCheck(project.path, base, () => checking.delete(projectId)))
    return { started: true }
  })
  register('check:stop', ProjectKey, async ({ projectId }) => {
    const child = checking.get(projectId)
    if (child) checks?.stopCheck(child)
    return { stopped: Boolean(child) }
  })
  register('check:shot', ProjectKey.extend({ run: z.string().max(40), shot: z.string().max(20) }), async ({ projectId, run, shot }) => {
    const base = checksOf(projectId)
    return base && checks ? await checks.readShot(base, run, shot) ?? null : null
  })
  const rulesPreviews=new Map<string,{preview:SharedRulesPreview;epoch:number;expires:number}>()
  register('rules:preview',SharedRulesInput,async(body,guard)=>{
    const epoch=deps.epoch(),preview=await query('rules/preview',SharedRulesPreview,body)
    guard()
    const now=Date.now()
    for(const [id,entry] of rulesPreviews)if(entry.expires<=now)rulesPreviews.delete(id)
    if(rulesPreviews.size>=32)throw Error('Too many rule previews.')
    rulesPreviews.set(preview.id,{preview,epoch,expires:now+90000})
    return preview
  })
  register('rules:write',SharedRulesWriteInput,(body,guard)=>withDialog(async window=>{
    try {
      if(!deps.confirmSharedRules)throw Error('Shared rules confirmation is unavailable.')
      const entry=rulesPreviews.get(body.id)
      rulesPreviews.delete(body.id)
      if(!entry||entry.epoch!==deps.epoch()||entry.expires<=Date.now()||!entry.preview.files.find(file=>file.file===body.file)?.canWrite)throw Error('Rule preview is no longer writable.')
      const decision=await deps.confirmSharedRules(window,entry.preview,body.file)
      guard()
      if(decision.response!==1)return {status:'cancelled' as const}
      return await query('rules/write',SharedRulesResult,body)
    }finally{await query('rules/cancel',z.null(),{id:body.id}).catch(()=>{})}
  }))
  register('files:save', ProjectFileSaveInput, (body, guard) => withDialog(async (window) => {
    const confirm = deps.confirmFileSave
    if (!confirm) throw new Error('Project file editing is unavailable.')
    const { content, ...target } = body
    if (Buffer.byteLength(content, 'utf8') > projectFileLimit) throw new Error('Text exceeds the 1 MiB edit limit.')
    const pending = await query('files/prepare-save', ProjectFileSaveTicket, {
      ...target, digest: createHash('sha256').update(content, 'utf8').digest('hex'),
    })
    try {
      guard()
      if (!window.isFocused()) throw new Error('Saving requires a foreground confirmation.')
      const decision = await confirm(window, pending.root, pending.relativePath)
      guard()
      if (decision.response !== 1) return { status: 'cancelled' as const }
      return await query('files/commit-save', ProjectFileSaved, { id: pending.id, content })
    } finally {
      await query('files/cancel-save', z.null(), { id: pending.id }).catch(() => {})
    }
  }))
  register('worktrees', ProjectKey, (body) => query('worktrees', WorktreeInventory, body))
  // The folder comes from the registry; the window only names the worktree and the chat's provider and model.
  register('git:ai-message', ProjectKey.extend({
    worktreeId: z.string().max(200), agent: z.enum(['claude', 'codex', 'antigravity']),
    model: z.string().max(120).regex(/^[A-Za-z0-9._:[\]/-]*$/).optional(),
  }), async ({ projectId, worktreeId, agent, model }) => {
    if (process.env.GHOST_BOT_RUNTIME_MODE === 'mock') throw new Error('Writing with AI is off in offline preview.')
    const inventory = await look('worktrees', WorktreeInventory, { projectId })
    const entry = inventory.kind === 'git' ? inventory.worktrees.find(item => item.worktreeId === worktreeId) : undefined
    if (!entry) throw new Error('That worktree is not registered.')
    // Loaded on use, so this module stays importable on its own (tests load it without the CLI helpers).
    const { writeCommitMessage } = await import('./commit-message.js')
    return writeCommitMessage(entry.path, agent, model || undefined)
  })
  register('git:write-status', GitWriteTarget, async (body, guard) => {
    if (!deps.confirmGitWrite) return { kind: 'unavailable' }
    const result = await query('git/write-status', GitWriteState, body, 16_000)
    guard()
    return result
  })
  register('git:write', GitWriteRequest, (body, guard) => withDialog(async window => {
    const confirm = deps.confirmGitWrite
    if (!confirm) throw new Error('Git actions are unavailable on this build.')
    const pending = await query('git/prepare-write', GitWriteTicket, body, 50_000)
    try {
      guard()
      if (!window.isFocused() || pending.operation !== body.action.kind) throw new Error('Git confirmation is no longer current.')
      // Staging or unstaging one file only moves it in Git's index and is undone with one click, so it is not asked about.
      if (body.action.kind !== 'stage' && body.action.kind !== 'unstage') {
        const decision = await confirm(window, pending)
        guard()
        if (decision.response !== 1) return 'cancelled'
      }
      try {
        return await query('git/apply-write', GitWriteResult, { id: pending.id }, 70_000)
      } catch (error) {
        if (body.action.kind !== 'push') throw error
        const reason = error instanceof Error ? error.message : 'Push could not be confirmed.'
        throw new Error(reason + ' Check the remote before retrying.')
      }
    } finally {
      await query('git/cancel-write', z.null(), { id: pending.id }).catch(() => {})
    }
  }))
  register('inspect', GitInspection, (body) => query('git/inspect', ProjectGitStatus, body))
  // The window names a number only; the repository is the one the daemon read for that project.
  const repositories = new Map<string, string>()
  register('pull-requests', PullRequestsRequest, async (body) => {
    const list = await query('git/pull-requests', PullRequestList.nullable(), body, 16_000)
    if (list) repositories.set(body.projectId, `https://github.com/${list.owner}/${list.repo}`)
    else repositories.delete(body.projectId)
    return list
  })
  register('open-pull-request', OpenPullRequest, async ({ projectId, number }) => {
    const repository = repositories.get(projectId)
    if (!repository || !deps.openLink) throw new Error('Pull requests were not read for this project.')
    await deps.openLink(number ? `${repository}/pull/${number}` : `${repository}/pulls`)
  })
  register('cancel-inspection', GitInspection, (body) => query('git/cancel', z.boolean(), body))
  register('revoke-shell', ProjectKey, (body) => query('trust/revoke', z.null(), body))
  register('authorize-shell', ProjectTarget, (body, guard) => withDialog(async (window) => {
    const challenge = await query('trust/challenge', TrustChallenge, body)
    try {
      guard()
      if (!window.isFocused()) throw new Error('Workspace authorization requires a foreground application window')
      const decision = await deps.consent(window, challenge.path)
      guard()
      if (decision.response !== 1 && decision.response !== 2) return false
      await query('trust/confirm', z.null(), {
        id: challenge.id, mode: decision.response === 2 ? 'remembered' : 'session',
      })
      return true
    } finally {
      await query('trust/cancel', z.null(), { id: challenge.id }).catch(() => undefined)
    }
  }))
}
