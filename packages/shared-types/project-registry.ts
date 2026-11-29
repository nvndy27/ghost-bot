import { z } from 'zod'

export const ProjectId = z.uuid()
export const WorktreeId = z.string().regex(/^[a-f0-9]{64}$/)
export const ProjectKey = z.object({ projectId: ProjectId }).strict()
export const ProjectTarget = ProjectKey.extend({ worktreeId: WorktreeId.nullable() })
export const ProjectName = z.string().trim().min(1).max(100).regex(/^[^\p{Cc}]+$/u)
export const ProjectRename = ProjectKey.extend({ name: ProjectName })
export const GitInspection = ProjectTarget.extend({ worktreeId: WorktreeId, operationId: z.uuid() })
export const TrustMode = z.enum(['session', 'remembered'])

export const ProjectAvailability = z.enum(['available', 'missing', 'changed', 'unavailable'])
export const TrustState = z.enum(['untrusted', 'session', 'remembered', 'revoked', 'invalidated', 'unavailable', 'revalidation-required'])

export const ProjectEntry = ProjectKey.extend({
  name: ProjectName,
  path: z.string().max(4096),
  availability: ProjectAvailability,
  trust: TrustState,
  scope: z.literal('human-shell'),
})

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
    kind: z.literal('git'), repositoryId: WorktreeId, worktreeId: WorktreeId, worktrees: z.array(WorktreeEntry).max(65),
  }).strict(),
])

export const ProjectGitStatus = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unavailable') }).strict(),
  z.object({
    kind: z.literal('status'), branch: z.string().max(512).nullable(), staged: z.number().int().nonnegative(),
    unstaged: z.number().int().nonnegative(), untracked: z.number().int().nonnegative(), truncated: z.boolean(),
  }).strict(),
])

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

export interface ProjectRegistryBridge {
  listProjects(): Promise<z.infer<typeof ProjectList>>
  addProject(): Promise<z.infer<typeof RegistrationResult> | null>
  selectProject(projectId: string): Promise<void>
  renameProject(input: z.infer<typeof ProjectRename>): Promise<void>
  removeProject(projectId: string): Promise<void>
  listProjectWorktrees(projectId: string): Promise<WorktreeInventory>
  inspectProjectGit(input: z.infer<typeof GitInspection>): Promise<z.infer<typeof ProjectGitStatus>>
  cancelProjectGit(input: z.infer<typeof GitInspection>): Promise<boolean>
  authorizeProjectShell(input: ProjectTarget): Promise<boolean>
  revokeProjectShell(projectId: string): Promise<void>
}
