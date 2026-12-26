import { z } from 'zod'
import type { FilePreview } from '@ghost-bot/shared-types/file-preview'

export const ProjectId = z.uuid()
export const WorktreeId = z.string().regex(/^[a-f0-9]{64}$/)
export const ProjectKey = z.object({ projectId: ProjectId }).strict()
export type RealAppCheckStep = { action: string; expected: string; seen?: string; status: 'passed' | 'failed' | 'not-run' | 'running'; shot?: string; ms?: number; at?: string }
export type RealAppCheckRun = { id: string; status: 'running' | 'passed' | 'failed' | 'build-error'; phase?: 'building' | 'checking'; startedAt?: string; steps: RealAppCheckStep[]; log?: string; error?: string }
/** The registry's answer when a chosen folder is not the project's own one, moved or renamed. */
export const DIFFERENT_FOLDER = 'That is not the folder this project had.'
export const AGENT_CLIS = ['claude', 'codex', 'antigravity'] as const
export const AgentCli = z.enum(AGENT_CLIS)
export type AgentCli = z.infer<typeof AgentCli>
export const AGENT_CLI_LABELS: Record<AgentCli, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' }
export const OpenSystemTerminal = ProjectKey.extend({ agent: AgentCli.optional() })
export const ProjectTarget = ProjectKey.extend({ worktreeId: WorktreeId.nullable() })
export const ProjectName = z.string().trim().min(1).max(100).regex(/^[^\p{Cc}]+$/u)
export const ProjectRename = ProjectKey.extend({ name: ProjectName })
export const ProjectCommitId = z.string().regex(/^[a-f0-9]{40}$/)
const GitView = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('history') }),
  z.strictObject({ kind: z.literal('commit'), id: ProjectCommitId }),
  z.strictObject({ kind: z.literal('diff'), staged: z.boolean(),
    path: z.string().min(1).max(512).regex(/^[^\p{Cc}\p{Bidi_Control}\ufffd]*$/u) }),
])
export const GitInspection = ProjectTarget.extend({ worktreeId: WorktreeId, operationId: z.uuid(), view: GitView.optional() })
export const TrustMode = z.enum(['session', 'remembered'])

export const ProjectAvailability = z.enum(['available', 'missing', 'changed', 'denied', 'unavailable'])
export const TrustState = z.enum(['untrusted', 'session', 'remembered', 'revoked', 'invalidated', 'unavailable', 'revalidation-required'])

export const ProjectEntry = ProjectKey.extend({
  name: ProjectName,
  path: z.string().max(4096),
  availability: ProjectAvailability,
  trust: TrustState,
  scope: z.literal('human-shell'),
})

export const ProjectRegistration = ProjectKey.extend({ path: z.string().max(4096) })

export const ProjectList = z.object({ selectedProjectId: ProjectId.nullable(), projects: z.array(ProjectEntry) }).strict()
export const WorktreeEntry = z.object({
  worktreeId: WorktreeId,
  kind: z.enum(['primary', 'linked']),
  path: z.string().max(4096),
  branch: z.string().max(512).nullable(),
  detached: z.boolean(),
  locked: z.boolean(),
  availability: ProjectAvailability.or(z.literal('not-registered')),
  projectId: ProjectId.nullable(),
}).strict()

export const WorktreeInventory = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('non-git'), worktreeId: z.null() }).strict(),
  z.object({ kind: z.literal('unsupported') }).strict(),
  z.object({
    kind: z.literal('git'), repositoryId: WorktreeId, worktreeId: WorktreeId, worktrees: z.array(WorktreeEntry).max(65), incomplete: z.literal(true).optional(),
  }).strict(),
])

export const ProjectCommitSummary = z.strictObject({
  id: ProjectCommitId, author: z.string().max(256), date: z.string().max(64), subject: z.string().max(512),
})
export type ProjectCommitSummary = z.infer<typeof ProjectCommitSummary>

export const ProjectGitStatus = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unavailable'), reason: z.literal('snapshot-budget').optional() }).strict(),
  z.strictObject({
    kind: z.literal('history'), branch: z.string().max(512).nullable(), head: ProjectCommitId.nullable(),
    commits: z.array(ProjectCommitSummary).max(25), truncated: z.boolean(),
    comparison: z.strictObject({
      ref: z.string().max(550), ahead: z.number().int().nonnegative(), behind: z.number().int().nonnegative(),
    }).nullable(),
  }),
  z.strictObject({
    kind: z.literal('commit'), commit: ProjectCommitSummary, message: z.string().max(8192), truncated: z.boolean(),
    files: z.array(z.strictObject({ path: z.string().max(512), status: z.string().min(1).max(2) })).max(250),
  }),
  z.strictObject({
    kind: z.literal('diff'), path: z.string().max(512), staged: z.boolean(), text: z.string().max(200_000), truncated: z.boolean(),
  }),
  z.object({
    kind: z.literal('status'), branch: z.string().max(512).nullable(), staged: z.number().int().nonnegative(),
    unstaged: z.number().int().nonnegative(), untracked: z.number().int().nonnegative(), truncated: z.boolean(),
    /** Files that are staged and changed again since: counted once in `staged` and once in `unstaged`. Left out when there are none. */
    both: z.number().int().positive().optional(),
  }).strict(),
])

export const PullRequestsRequest = ProjectKey.extend({ refresh: z.boolean() })
/** `more`: the repository has more open pull requests than are listed. */
export const PullRequestList = z.strictObject({
  owner: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/),
  repo: z.string().max(100).regex(/^(?!\.{1,2}$)[A-Za-z0-9_.-]+$/),
  items: z.array(z.strictObject({
    number: z.number().int().positive(), title: z.string().min(1).max(256).regex(/^[^\p{Cc}\p{Bidi_Control}]+$/u),
  })).max(8),
  more: z.boolean(),
})
export type PullRequestList = z.infer<typeof PullRequestList>
/** Without a number: the repository's list of pull requests. */
export const OpenPullRequest = ProjectKey.extend({ number: z.number().int().positive().optional() })

export const SystemTerminalChallenge = z.strictObject({
  id: z.uuid(), path: z.string().max(4096), name: ProjectName,
})
export const SystemTerminalDirectory = z.strictObject({
  path: z.string().max(4096), device: z.string().regex(/^\d{1,24}$/),
  inode: z.string().regex(/^[1-9]\d{0,23}$/), mount: z.string().regex(/^[1-9]\d{0,23}$/),
  birth: z.string().regex(/^[1-9]\d{0,23}$/),
})
export type SystemTerminalDirectory = z.infer<typeof SystemTerminalDirectory>

export const RegistrationResult = z.object({ projectId: ProjectId, duplicate: z.boolean() }).strict()
export const TrustChallenge = z.object({
  id: z.uuid(), path: z.string().max(4096), name: ProjectName, scope: z.literal('human-shell'),
}).strict()

export type ProjectTarget = z.infer<typeof ProjectTarget>
export type ProjectAvailability = z.infer<typeof ProjectAvailability>
export type WorktreeInventory = z.infer<typeof WorktreeInventory>
export type WorktreeEntry = z.infer<typeof WorktreeEntry>
export type TrustMode = z.infer<typeof TrustMode>
export type TrustState = z.infer<typeof TrustState>
export type ProjectEntry = z.infer<typeof ProjectEntry>

export const ProjectFilePath = z.string().max(512).regex(/^[^\p{Cc}\p{Bidi_Control}\ufffd]*$/u)
export const ProjectFileListInput = ProjectKey.extend({ relativePath: ProjectFilePath })
export const ProjectFileInput = ProjectKey.extend({ relativePath: ProjectFilePath.min(1) })
const fileRevision = z.string().max(128).regex(/^\d+:\d+:\d+:-?\d+:[a-f0-9]{24}$/)
export const projectFileLimit = 1024 * 1024
export const ProjectFileList = z.strictObject({
  entries: z.array(z.strictObject({
    name: z.string().min(1).max(255), relativePath: ProjectFilePath.min(1),
    kind: z.enum(['directory', 'file']), sizeBytes: z.number().int().nonnegative().nullable(),
  })).max(500),
  truncated: z.boolean(),
})
export const ProjectFile = z.strictObject({
  relativePath: ProjectFilePath.min(1), content: z.string().max(projectFileLimit),
  revision: fileRevision, generation: z.uuid(), readOnly: z.boolean(),
})
export const ProjectFileSaveInput = ProjectFileInput.extend({
  content: z.string().max(projectFileLimit), expectedRevision: fileRevision, generation: z.uuid(),
})
export const ProjectFilePrepare = ProjectFileSaveInput.omit({ content: true }).extend({
  digest: z.string().regex(/^[a-f0-9]{64}$/),
})
export const ProjectFileCommit = z.strictObject({ id: z.uuid(), content: ProjectFileSaveInput.shape.content })
export const ProjectFileSaveTicket = z.strictObject({
  id: z.uuid(), root: z.string().max(4096), relativePath: ProjectFilePath.min(1),
})
export const ProjectFileSaved = z.strictObject({ status: z.literal('saved'), revision: fileRevision })
export type ProjectFileSaveInput = z.infer<typeof ProjectFileSaveInput>
export type ProjectFile = z.infer<typeof ProjectFile>
export type ProjectFileList = z.infer<typeof ProjectFileList>
export type ProjectFileSaveResult = z.infer<typeof ProjectFileSaved> | { status: 'cancelled' }

// These actions are available only through the registered-project Electron main bridge.
export const GitWriteTarget = ProjectTarget.extend({ worktreeId: WorktreeId })
const gitWritePath = ProjectFilePath.min(1).refine(path =>
  !path.includes('\\') && path.split('/').every(part => part !== '' && part !== '.' && part !== '..' && part.toLowerCase() !== '.git'))
const actorId = z.string().min(1).max(120).regex(/^[^\p{Cc}\p{Bidi_Control}]+$/u)
export const ConflictAudience = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('chat'), botId: actorId, sessionId: actorId }),
  z.strictObject({ kind: z.literal('group'), teamId: actorId, teamRunId: actorId }),
])
export const GroupFileStop = GitWriteTarget.extend({ teamId:actorId, teamRunId:actorId, fileId:z.string().min(1).max(2048), runId:actorId }).strict()
export type GroupFileStop = z.infer<typeof GroupFileStop>
export const FileConflictQuery = GitWriteTarget.extend({ audience: ConflictAudience })
const conflictWriter = GitWriteTarget.extend({ botId: actorId, sessionId: actorId, runId: actorId, group: z.strictObject({ teamId:actorId, teamRunId:actorId }).optional() })
const conflictFile = z.strictObject({ id: z.string().min(1).max(2048), repositoryId: WorktreeId,
  path: gitWritePath, differentWorktrees: z.boolean(), writers: z.array(conflictWriter).min(1).max(128) })
export const FileConflictResult = z.strictObject({ conflicts: z.array(conflictFile).max(2000), inUse: z.array(conflictFile).max(2000),
  unattributed: z.array(GitWriteTarget.extend({ kind: z.literal('unattributed'), path: gitWritePath })).max(2000), incomplete: z.boolean() })
export type ConflictAudience = z.infer<typeof ConflictAudience>
export type ConflictFile = z.infer<typeof conflictFile>
export type ConflictWriter = z.infer<typeof conflictWriter>
export type FileConflictResult = z.infer<typeof FileConflictResult>
export type FileConflictQuery = z.infer<typeof FileConflictQuery>

const gitRevision = z.string().min(16).max(256).regex(/^[a-zA-Z0-9:_.-]+$/)
const gitBranch = z.string().max(512).regex(/^[^\p{Cc}\p{Bidi_Control}]+$/u)
export const GitWriteState = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('unavailable') }),
  z.strictObject({
    kind: z.literal('ready'), branch: gitBranch.nullable(), head: ProjectCommitId.nullable(), revision: gitRevision,
    files: z.array(z.strictObject({ path: gitWritePath, staged: z.boolean(), unstaged: z.boolean(),
      change: z.enum(['added', 'modified', 'deleted']).optional() })).max(500),
  }),
])
const gitOperation = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('stage'), path: gitWritePath, revision: gitRevision }),
  z.strictObject({ kind: z.literal('unstage'), path: gitWritePath, revision: gitRevision }),
  z.strictObject({ kind: z.literal('stage-all'), revision: gitRevision }),
  z.strictObject({ kind: z.literal('commit'), message: z.string().trim().min(1).max(240).regex(/^[^\p{Cc}\p{Bidi_Control}]+$/u), revision: gitRevision }),
  z.strictObject({ kind: z.literal('push') }),
])
export const GitWriteRequest = GitWriteTarget.extend({ action: gitOperation })
export type GitWriteRequest = z.infer<typeof GitWriteRequest>
export const GitWriteTicket = z.strictObject({
  id: z.uuid(), folder: z.string().max(4096), operation: z.enum(['stage', 'stage-all', 'unstage', 'commit', 'push']),
  branch: gitBranch.nullable(), head: ProjectCommitId.nullable(), description: z.string().max(4096),
  remote: z.string().max(512).optional(), remoteHead: ProjectCommitId.nullable().optional(),
  outgoing: z.strictObject({ count: z.number().int().nonnegative(), subjects: z.array(z.string().max(120)).max(5) }).optional(),
})
export const GitWriteResult = z.enum(['done', 'cancelled'])
export type GitWriteState = z.infer<typeof GitWriteState>
export type GitWriteTicket = z.infer<typeof GitWriteTicket>

export const SharedRulesInput = ProjectKey.extend({rules:z.string().max(32000)})
export const SharedRulesToken = z.strictObject({id:z.uuid()})
export const SharedRulesFile = z.enum(['AGENTS.md','CLAUDE.md'])
export type SharedRulesFile = z.infer<typeof SharedRulesFile>
export const SharedRulesWriteInput = SharedRulesToken.extend({file:SharedRulesFile}).strict()
export const SharedRulesPreview = z.strictObject({id:z.uuid(),root:z.string().max(4096),
  files:z.tuple([
    z.strictObject({file:z.literal('AGENTS.md'),before:z.string().nullable(),after:z.string(),canWrite:z.boolean()}),
    z.strictObject({file:z.literal('CLAUDE.md'),before:z.string().nullable(),after:z.string(),canWrite:z.boolean()}),
  ])})
export type SharedRulesPreview = z.infer<typeof SharedRulesPreview>
export const SharedRulesResult = z.discriminatedUnion('status',[
  z.strictObject({status:z.literal('saved'),file:SharedRulesFile,remaining:z.array(SharedRulesFile).max(1)}),
  z.strictObject({status:z.literal('cancelled')}),
])
export interface ProjectRegistryBridge {
  previewSharedRules?(input:z.infer<typeof SharedRulesInput>):Promise<SharedRulesPreview>
  writeSharedRules?(input:z.infer<typeof SharedRulesWriteInput>):Promise<z.infer<typeof SharedRulesResult>>
  listProjectFiles?(input: z.infer<typeof ProjectFileListInput>): Promise<ProjectFileList>
  /** Reads a file a bot linked to, for showing it in the chat. */
  previewProjectFile?(input: { projectId: string; path: string }): Promise<FilePreview>
  readProjectFile?(input: z.infer<typeof ProjectFileInput>): Promise<ProjectFile>
  /** Shows the file in the system's file manager; false when it is not in the project. */
  revealProjectFile?(input: z.infer<typeof ProjectFileInput>): Promise<boolean>
  /** The project's real-app checks, newest first (electron/real-app-check.ts). */
  listRealAppChecks?(projectId: string): Promise<{ available: boolean; running: boolean; runs: RealAppCheckRun[] }>
  runRealAppCheck?(projectId: string): Promise<{ started: boolean; reason?: string }>
  stopRealAppCheck?(projectId: string): Promise<{ stopped: boolean }>
  readRealAppCheckShot?(input: { projectId: string; run: string; shot: string }): Promise<string | null>
  saveProjectFile?(input: ProjectFileSaveInput): Promise<ProjectFileSaveResult>
  listProjects(): Promise<z.infer<typeof ProjectList>>
  repairProject?(projectId: string): Promise<boolean>
  openProjectSystemTerminal?(projectId: string, agent?: AgentCli): Promise<boolean>
  /** `near` is a registered project whose folder the chooser opens in. */
  addProject(near?: string): Promise<z.infer<typeof RegistrationResult> | null>
  projectIcon?(projectId: string): Promise<string | null>
  listBranches?(projectId: string): Promise<string[]>
  addWorktree?(input: { projectId: string; branch: string; from?: string }): Promise<z.infer<typeof RegistrationResult> | null>
  createProject?(name: string): Promise<z.infer<typeof RegistrationResult> | null>
  cloneProject?(address: string): Promise<z.infer<typeof RegistrationResult> | null>
  openWorktree?(input: { projectId: string; worktreeId: string }): Promise<z.infer<typeof RegistrationResult> | null>
  selectProject(projectId: string): Promise<void>
  renameProject(input: z.infer<typeof ProjectRename>): Promise<void>
  removeWorktree?(projectId: string): Promise<boolean>
  removeProject(projectId: string): Promise<boolean>
  stopGroupFileWriter?(input: GroupFileStop): Promise<{requested:true}>
  listProjectConflicts?(input: FileConflictQuery): Promise<FileConflictResult>
  listProjectWorktrees(projectId: string): Promise<WorktreeInventory>
  /** A one-line English commit subject for the staged changes, written by the chat's CLI and model. */
  writeCommitMessage?(input: { projectId: string; worktreeId: string; agent: 'claude' | 'codex' | 'antigravity'; model?: string }): Promise<string>
  inspectProjectGit(input: z.infer<typeof GitInspection>): Promise<z.infer<typeof ProjectGitStatus>>
  cancelProjectGit(input: z.infer<typeof GitInspection>): Promise<boolean>
  inspectProjectGitWrite?(input: z.infer<typeof GitWriteTarget>): Promise<GitWriteState>
  applyProjectGitWrite?(input: GitWriteRequest): Promise<z.infer<typeof GitWriteResult>>
  /** The open pull requests of the project's GitHub origin; null when there is none or they cannot be read. */
  listPullRequests?(input: z.infer<typeof PullRequestsRequest>): Promise<PullRequestList | null>
  /** Opens a pull request of the list last read for this project on github.com, in the system browser. */
  openPullRequest?(input: z.infer<typeof OpenPullRequest>): Promise<void>
  authorizeProjectShell(input: ProjectTarget): Promise<boolean>
  revokeProjectShell(projectId: string): Promise<void>
}
