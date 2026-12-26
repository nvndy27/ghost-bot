import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readFileSync, readlinkSync, realpathSync, statSync } from 'node:fs'
import { basename, join, sep } from 'node:path'
import {
  DIFFERENT_FOLDER,
  ProjectFilePath, projectFileLimit, ProjectId, ProjectName, WorktreeId, type GitInspection, type ProjectAvailability, type ProjectEntry,
  type FileConflictQuery, type GroupFileStop, type SharedRulesFile, type GitWriteRequest, GitWriteState, type GitWriteTicket, type ProjectTarget, type TrustMode, type TrustState,
} from '@ghost-bot/shared-types/project-registry'
import { z } from 'zod'
import type { DatabaseHandle } from '../db/client.ts'
import { DaemonError } from '../errors.ts'
import { code, directoryIdentity, directoryPath, identify, isOpenedAt, mountId, readDirectoryIdentity, sameDirectory, windows } from './directory.ts'
import { planSharedRules, rulesFiles } from './shared-rules.ts'
import { isSensitiveSegment, listContainedDirectory, readContainedFileBytes, readContainedTextFile, saveContainedTextFile, type WorkspaceDescriptorCheck } from '../workspace/containment.ts'
import { publicConflictView } from '@ghost-bot/shared-types/file-conflict-view'
import { groupProjectIsCurrent } from './group-writer.ts'
import { fileConflicts, type DirtyCheckout } from './file-conflicts.ts'
import { inspectConflictStatus } from './conflict-status.ts'
import { inspectLocalGit, applyLocalGit } from './git-local-write.ts'
import { inspectGitPush, applyGitPush } from './git-push.ts'
import { PullRequests, githubRepository } from './pull-requests.ts'
import { inspectProjectStatus, originAddress, projectWorktreeInventory, resolveWorktree, withGit, type RegisteredRoot } from './git.ts'
import { assertSafePlannerText } from '../teams/generated-plan.ts'

const rowSchema = directoryIdentity.extend({
  id: ProjectId, path: directoryPath, name: ProjectName, generation: z.uuid(),
})
type Row = z.infer<typeof rowSchema>
const grantSchema = z.object({
  scope: z.literal('human-shell'), state: z.enum(['remembered', 'revoked', 'invalidated']),
  worktree_id: WorktreeId.nullable(), generation: z.uuid(),
  binding: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
}).strict()
// Replacing .git does not replace the checkout folder. Bind both identities and the enrollment.
const writerKey = (row: Row, repositoryId: string, worktreeId: string) =>
  JSON.stringify([row.id, row.generation, row.device, row.inode, row.mount, row.birth, row.mountEpoch, repositoryId, worktreeId])
type Grant = z.infer<typeof grantSchema>
type Match = ProjectTarget & { generation: string }
type Ticket = Match & { expires: number }
type RulesSnapshot = {content:string|null;revision:string|null;readOnly:boolean;mode:number|null;ctimeMs:number|null}
const sameRulesSnapshot=(a:RulesSnapshot,b:RulesSnapshot)=>a.content===b.content&&a.revision===b.revision&&a.readOnly===b.readOnly&&a.mode===b.mode&&a.ctimeMs===b.ctimeMs
const rulesConflict=()=>new DaemonError('RULES_CONFLICT','Files changed on disk. Preview the new diff.',{statusCode:409})
const rulesUncertain=()=>new DaemonError('RULES_OUTCOME_UNCERTAIN','Write outcome uncertain. Preview both files before making another write.',{statusCode:409})
const scope = 'human-shell' as const
const denied = () => new DaemonError('PROJECT_AUTHORIZATION_DENIED', 'Project identity or authorization is no longer current.', { statusCode: 403 })
/** What the person clicks may use more slots than background reads, so a click is not refused while a panel loads. */
const CLICK_SLOTS = 4
const busy = () => new DaemonError('PROJECT_BUSY', 'Project inspection is busy. Try again shortly.', { statusCode: 429 })
const unavailable = () => new DaemonError('PROJECT_UNAVAILABLE', 'Project directory is unavailable or unsupported.', { statusCode: 422 })
const stale = () => new DaemonError('PROJECT_STALE', 'Project operation is no longer current.', { statusCode: 409 })
const registryLimit = 200
const ticketLimit = 32
const grantBinding = (row: Row, generation: string, worktreeId: string | null) =>
  createHash('sha256').update(JSON.stringify([
    scope, row.id, row.path, row.device, row.inode, row.mount, row.birth, row.mountEpoch, generation, worktreeId,
  ])).digest('hex')

/** Policy evidence for V2.3. A native descriptor and executable must still be checked by the launch authority. */
export interface ShellLaunchPolicy extends Match {
  version: 1
  scope: typeof scope
  canonicalPath: string
  identity: RegisteredRoot['identity']
  expires: number
}

export class ProjectRegistry {
  private readonly sessions = new Map<string, Match>()
  private readonly challenges = new Map<string, Ticket>()
  private readonly systemChallenges = new Map<string, Ticket>()
  private readonly fileSaves = new Map<string, {
    projectId: string; relativePath: string; generation: string; expectedRevision: string; digest: string; expires: number
  }>()
  private readonly rulesTickets = new Map<string,{projectId:string;generation:string;expires:number;snapshots:RulesSnapshot[];files:ReturnType<typeof planSharedRules>}>()
  private readonly projectSaves = new Set<string>()
  private readonly gitWrites = new Map<string, Ticket & { action: GitWriteRequest['action']; revision: string }>()
  private readonly activeGitWrites = new Map<string, AbortController>()
  private readonly permits = new Map<string, Ticket>()
  private readonly inspections = new Map<string, AbortController>()
  private readonly active = new Set<AbortController>()
  private readonly db: DatabaseHandle
  private readonly now: () => number
  private readonly pulls: PullRequests
  private readonly releaseWriterScope: () => void
  // Daemon-local test observation only. No IPC path may provide these hooks.
  private readonly rulesHooks?:{beforeFinalValidation?:()=>Promise<void>|void;afterWrite?:()=>Promise<void>|void}
  private stopped = false

  constructor(db: DatabaseHandle, now = () => performance.now(), pulls = new PullRequests(), rulesHooks?:{beforeFinalValidation?:()=>Promise<void>|void;afterWrite?:()=>Promise<void>|void}) {
    this.db = db
    this.pulls = pulls
    this.rulesHooks = rulesHooks
    this.now = now
    this.releaseWriterScope = fileConflicts(db).bindScopeReader((path, signal) => this.writerScope(path, signal))
  }

  stop() {
    this.stopped = true
    this.releaseWriterScope()
    this.sessions.clear()
    this.challenges.clear()
    this.systemChallenges.clear()
    this.permits.clear()
    this.fileSaves.clear()
    this.rulesTickets.clear()
    this.gitWrites.clear()
    for (const operation of this.active) operation.abort(stale())
  }

  private bounded<T>(work: (signal: AbortSignal) => Promise<T>, caller?: AbortSignal, timeoutMs = 5000, slots = 2): Promise<T> {
    caller?.throwIfAborted()
    if (this.stopped) throw stale()
    if (this.active.size >= slots) throw busy()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(unavailable()), timeoutMs)
    const signal = caller ? AbortSignal.any([controller.signal, caller]) : controller.signal
    this.active.add(controller)
    return new Promise<T>((resolve, reject) => {
      const abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      // A timed-out kernel operation occupies its slot until it really exits.
      void work(signal).then(resolve, reject).finally(() => {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        this.active.delete(controller)
      })
    })
  }

  private byId(id: string) {
    if (this.stopped) throw stale()
    const row = this.db.sqlite.prepare('SELECT * FROM workspace_projects WHERE id = ?').get(id)
    if (!row) throw new DaemonError('PROJECT_NOT_FOUND', 'Project is not registered.', { statusCode: 404 })
    return rowSchema.parse(row)
  }

  private byPath(path: string) {
    const row = this.db.sqlite.prepare('SELECT * FROM workspace_projects WHERE path = ?').get(path)
    return row ? rowSchema.parse(row) : undefined
  }

  private root(row: Row): RegisteredRoot {
    const { device, inode, mount, birth, mountEpoch } = row
    return { projectId: row.id, path: row.path, identity: { device, inode, mount, birth, mountEpoch } }
  }

  private lookup = (path: string) => {
    const row = this.byPath(path)
    return row && this.root(row)
  }

  private requireGeneration(projectId: string, generation: string) {
    if (this.stopped || this.byId(projectId).generation !== generation) throw stale()
  }

  private checkGrant(row: Row) {
    const raw = this.db.sqlite.prepare('SELECT scope, state, worktree_id, generation, binding FROM workspace_shell_trust WHERE project_id = ?')
      .get(row.id)
    if (!raw) return undefined
    const grant = grantSchema.safeParse(raw)
    if (!grant.success || grant.data.generation !== row.generation) throw denied()
    if (grant.data.state === 'remembered' && grant.data.binding !== grantBinding(row, row.generation, grant.data.worktree_id)) {
      throw denied()
    }
    return grant.data
  }

  private writeGrant(row: Row, generation: string, state: Grant['state'], worktreeId: string | null) {
    this.db.sqlite.prepare(
      'INSERT INTO workspace_shell_trust VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(project_id) DO UPDATE SET ' +
      'state = excluded.state, worktree_id = excluded.worktree_id, generation = excluded.generation, binding = excluded.binding',
    ).run(row.id, scope, state, worktreeId, generation, state === 'remembered' ? grantBinding(row, generation, worktreeId) : null)
  }

  private rotate(row: Row, state: 'revoked' | 'invalidated') {
    this.requireGeneration(row.id, row.generation)
    const generation = randomUUID()
    this.db.transaction(() => {
      this.db.sqlite.prepare('UPDATE workspace_projects SET generation = ? WHERE id = ?').run(generation, row.id)
      this.writeGrant(row, generation, state, null)
    })
    this.retire(row.id)
  }

  private retire(projectId: string) {
    this.sessions.delete(projectId)
    this.activeGitWrites.get(projectId)?.abort(stale())
    for (const tickets of [this.challenges, this.systemChallenges, this.permits, this.fileSaves, this.rulesTickets, this.gitWrites]) {
      for (const [id, ticket] of tickets) {
        if (ticket.projectId === projectId) tickets.delete(id)
      }
    }
  }

  private async availability(row: Row, signal: AbortSignal): Promise<ProjectAvailability> {
    try {
      return sameDirectory(row, await readDirectoryIdentity(row.path, signal)) ? 'available' : 'changed'
    } catch (error) {
      signal.throwIfAborted()
      if (code(error) === 'ENOENT' || code(error) === 'ESTALE') return 'missing'
      if (code(error) === 'ENOTDIR' || code(error) === 'ELOOP' || code(error) === 'PROJECT_DIRECTORY_CHANGED') return 'changed'
      if (code(error) === 'EACCES' || code(error) === 'EPERM') return 'denied'
      return 'unavailable'
    }
  }

  private async worktree(row: Row, signal: AbortSignal) {
    try {
      return await resolveWorktree(this.root(row), this.lookup, signal)
    } catch {
      signal.throwIfAborted()
      throw denied()
    }
  }

  private async target(input: ProjectTarget, signal: AbortSignal) {
    const row = this.byId(input.projectId)
    const availability = await this.availability(row, signal)
    signal.throwIfAborted()
    this.requireGeneration(row.id, row.generation)
    if (availability === 'changed') this.rotate(row, 'invalidated')
    if (availability !== 'available') throw denied()
    const worktreeId = await this.worktree(row, signal)
    signal.throwIfAborted()
    this.requireGeneration(row.id, row.generation)
    const current = this.observeWorktree(row, worktreeId)
    if (input.worktreeId !== worktreeId) throw denied()
    return current
  }

  private observeWorktree(row: Row, worktreeId: string | null) {
    let grant: Grant | undefined
    try {
      grant = this.checkGrant(row)
    } catch (error) {
      // An inconsistent grant conveys no authority. Explicit native consent may replace it.
      if (code(error) !== 'PROJECT_AUTHORIZATION_DENIED') throw error
    }
    const session = this.sessions.get(row.id)
    if ((session?.generation === row.generation && session.worktreeId !== worktreeId) ||
        (grant?.state === 'remembered' && grant.worktree_id !== worktreeId)) {
      this.rotate(row, 'invalidated')
      return this.byId(row.id)
    }
    return row
  }

  register(path: string, caller?: AbortSignal) {
    return this.bounded(async (signal) => {
      const canonical = directoryPath.parse(path)
      const name = ProjectName.parse(Array.from(basename(canonical).trim() || 'Project').slice(0, 50).join(''))
      const identity = await readDirectoryIdentity(canonical, signal).catch(() => {
        signal.throwIfAborted()
        throw unavailable()
      })
      signal.throwIfAborted()
      const old = this.byPath(canonical)
      if (old && sameDirectory(old, identity)) return { projectId: old.id, duplicate: true }
      const match = this.db.sqlite.prepare(
        'SELECT id FROM workspace_projects WHERE device = ? AND inode = ? AND mount = ? AND birth = ? AND mountEpoch = ?',
      ).get(identity.device, identity.inode, identity.mount, identity.birth, identity.mountEpoch)
      if (match) return { projectId: ProjectId.parse(match.id), duplicate: true }
      const id = old?.id ?? randomUUID()
      const generation = randomUUID()
      this.db.transaction(() => {
        if (old) {
          this.db.sqlite.prepare('UPDATE workspace_projects SET device = ?, inode = ?, mount = ?, birth = ?, mountEpoch = ?, generation = ? WHERE id = ?')
            .run(identity.device, identity.inode, identity.mount, identity.birth, identity.mountEpoch, generation, id)
          this.writeGrant(old, generation, 'invalidated', null)
        } else {
          const count = this.db.sqlite.prepare('SELECT count(*) AS n FROM workspace_projects').get()?.n
          if (Number(count) >= registryLimit) throw busy()
          this.db.sqlite.prepare('INSERT INTO workspace_projects VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(id, name, canonical, identity.device, identity.inode, identity.mount, identity.birth, identity.mountEpoch, generation)
        }
      })
      this.retire(id)
      return { projectId: id, duplicate: false }
    }, caller, 5000, CLICK_SLOTS)
  }

  /** The project's folder was moved or renamed: point the project, and its bots' folders inside it, at the folder
   *  the person chose. Trust is asked for again, as after any change of folder. */
  relocate(projectId: string, path: string, caller?: AbortSignal, different = false) {
    return this.bounded(async (signal) => {
      const row = this.byId(projectId)
      const canonical = directoryPath.parse(path)
      const identity = await readDirectoryIdentity(canonical, signal).catch(() => {
        signal.throwIfAborted()
        throw unavailable()
      })
      signal.throwIfAborted()
      const other = this.byPath(canonical)?.id ?? this.db.sqlite.prepare(
        'SELECT id FROM workspace_projects WHERE device = ? AND inode = ? AND mount = ? AND birth = ? AND mountEpoch = ?',
      ).get(identity.device, identity.inode, identity.mount, identity.birth, identity.mountEpoch)?.id
      if (other && other !== row.id) throw new DaemonError('PROJECT_ALREADY_REGISTERED', 'That folder is already another project.', { statusCode: 409 })
      // A moved or renamed folder keeps its number and birth time on the disk. Any other one needs the person's word.
      if (!different && !(identity.device === row.device && identity.inode === row.inode && identity.birth === row.birth)) {
        throw new DaemonError('PROJECT_DIFFERENT_FOLDER', DIFFERENT_FOLDER, { statusCode: 409 })
      }
      const generation = randomUUID()
      this.db.transaction(() => {
        this.db.sqlite.prepare('UPDATE workspace_projects SET path = ?, device = ?, inode = ?, mount = ?, birth = ?, mountEpoch = ?, generation = ? WHERE id = ?')
          .run(canonical, identity.device, identity.inode, identity.mount, identity.birth, identity.mountEpoch, generation, row.id)
        this.writeGrant(row, generation, 'invalidated', null)
        // A bot of this project that worked in the old folder, or in a folder inside it, follows it.
        this.db.sqlite.prepare('UPDATE agents SET workspace_path = ? || substr(workspace_path, ?) WHERE project_id = ? AND (workspace_path = ? OR substr(workspace_path, 1, ?) = ?)')
          .run(canonical, row.path.length + 1, row.id, row.path, row.path.length + 1, row.path + sep)
      })
      this.retire(row.id)
      return { projectId: row.id, duplicate: false }
    }, caller, 5000, CLICK_SLOTS)
  }

  list(caller?: AbortSignal) {
    return this.bounded(async (signal) => {
      const rows = this.db.sqlite.prepare('SELECT * FROM workspace_projects ORDER BY name COLLATE NOCASE, id').all()
      const observed: { row: Row; availability: ProjectAvailability; trust: TrustState }[] = []
      for (const raw of rows) {
        signal.throwIfAborted()
        const row = rowSchema.safeParse(raw)
        if (!row.success) continue
        const availability = await this.availability(row.data, signal)
        signal.throwIfAborted()
        // A deleted or replaced row must not return a stale trust indication.
        const current = this.byPath(row.data.path)
        if (!current || current.id !== row.data.id || !sameDirectory(row.data, current)) continue
        let snapshot = current
        for (let tries = 0; ; tries += 1) {
          try {
            if (availability === 'changed' && this.checkGrant(current)?.state !== 'invalidated') this.rotate(current, 'invalidated')
            snapshot = this.byId(current.id)
            const trust = await this.trustState(snapshot, availability, signal)
            observed.push({ row: snapshot, availability, trust })
            break
          } catch (error) {
            signal.throwIfAborted()
            if (code(error) === 'PROJECT_NOT_FOUND') break
            // Another request changed its trust meanwhile, as after a git init: read it again, never leave the project out.
            if (code(error) === 'PROJECT_STALE' && tries < 3) continue
            observed.push({ row: snapshot, availability, trust: 'revalidation-required' })
            break
          }
        }
      }
      signal.throwIfAborted()
      // Other requests can mutate a previously inspected row while a later row awaits I/O.
      const projects = observed.flatMap(({ row, availability, trust }): ProjectEntry[] => {
        const current = this.byPath(row.path)
        if (!current || current.id !== row.id || !sameDirectory(row, current)) return []
        if (current.generation !== row.generation) {
          trust = 'revalidation-required'
          try {
            const grant = this.checkGrant(current)
            if (grant?.state === 'revoked' || grant?.state === 'invalidated') trust = grant.state
          } catch (error) {
            if (code(error) !== 'PROJECT_AUTHORIZATION_DENIED') throw error
          }
        }
        return [{ projectId: current.id, name: current.name, path: current.path, availability, trust, scope }]
      })
      const selected = this.db.sqlite.prepare('SELECT project_id FROM workspace_project_selection WHERE slot = 1').get()
      const selectedProjectId = ProjectId.nullable().catch(null).parse(selected?.project_id ?? null)
      return { selectedProjectId, projects }
    }, caller)
  }

  private async trustState(row: Row, availability: ProjectAvailability, signal: AbortSignal): Promise<TrustState> {
    const grant = this.checkGrant(row)
    const session = this.sessions.get(row.id)
    if (availability === 'changed') return 'invalidated'
    if (grant?.state === 'revoked' || grant?.state === 'invalidated') return grant.state
    if (availability !== 'available') return 'unavailable'
    if (!grant && !session) return 'untrusted'
    const matchingWorktree = await this.worktree(row, signal)
    signal.throwIfAborted()
    this.requireGeneration(row.id, row.generation)
    if (session?.generation === row.generation && session.worktreeId === matchingWorktree) return 'session'
    if (grant?.state === 'remembered' && grant.worktree_id === matchingWorktree) return 'remembered'
    this.rotate(row, 'invalidated')
    return 'invalidated'
  }

  select(id: string) {
    this.byId(id)
    this.db.sqlite.prepare('INSERT INTO workspace_project_selection VALUES (1, ?) ON CONFLICT(slot) DO UPDATE SET project_id = excluded.project_id')
      .run(id)
  }

  rename(id: string, name: string) {
    this.byId(id)
    this.db.sqlite.prepare('UPDATE workspace_projects SET name = ? WHERE id = ?').run(ProjectName.parse(name), id)
  }

  registration(id: string) {
    const row = this.byId(id)
    return { projectId: row.id, path: row.path }
  }

  remove(id: string) {
    this.byId(id)
    this.db.sqlite.prepare('DELETE FROM workspace_projects WHERE id = ?').run(id)
    this.retire(id)
  }

  revoke(id: string) {
    this.rotate(this.byId(id), 'revoked')
  }

  /** For reads that give no authority: when the project's trust changed meanwhile, as when a permission is granted, read again. */
  private async reread<T>(signal: AbortSignal, read: () => Promise<T>): Promise<T> {
    for (let tries = 0; ; tries += 1) {
      try { return await read() } catch (error) {
        if (signal.aborted || this.stopped || code(error) !== 'PROJECT_STALE' || tries >= 3) throw error
      }
    }
  }

  inventory(id: string, caller?: AbortSignal) {
    return this.bounded((signal) => this.reread(signal, async () => {
      const row = this.byId(id)
      const inventory = await projectWorktreeInventory(this.root(row), this.lookup, signal)
      this.requireGeneration(id, row.generation)
      if (inventory.kind === 'git' && (await this.worktree(row, signal)) !== inventory.worktreeId) throw stale()
      this.requireGeneration(id, row.generation)
      return inventory
    }), caller)
  }

  /** Internal evidence only. Never enroll a provider's cwd or walk its arbitrary Git pointers. */
  writerScope(path: string, caller: AbortSignal): Promise<string | null> {
    return this.bounded(async signal => {
      const row = this.byPath(path)
      if (!row) return null
      const key = await withGit(this.root(row), this.lookup, signal, async layout => layout
        ? writerKey(row, layout.repositoryId, layout.worktreeId) : null)
      this.requireGeneration(row.id, row.generation)
      return key
    }, caller)
  }

  /** Private, read-only. Never scan unenrolled folders or trust an arbitrary path from the caller. */
  inspectFileConflicts(input: ProjectTarget, caller?: AbortSignal) {
    return this.bounded(async signal => {
      const first = await this.target(input, signal)
      const inventory = await projectWorktreeInventory(this.root(first), this.lookup, signal)
      if (inventory.kind !== 'git' || inventory.worktreeId !== input.worktreeId) throw unavailable()
      const enrolled = inventory.worktrees.filter(w => w.projectId && w.availability === 'available')
        .sort((a,b) => Number(b.worktreeId === input.worktreeId) - Number(a.worktreeId === input.worktreeId))
      const ledger = fileConflicts(this.db)
      const watermark = ledger.watermark()
      const trees: DirtyCheckout[] = []
      const checked: Array<{ target: ProjectTarget; generation: string }> = []
      let incomplete = Boolean(inventory.incomplete) || enrolled.length > 4 ||
        inventory.worktrees.some(w => w.projectId && w.availability !== 'available')
      for (const tree of enrolled.slice(0, 4)) {
        const target = { projectId: tree.projectId!, worktreeId: tree.worktreeId }
        const row = await this.target(target, signal)
        try {
          const status = await inspectConflictStatus(this.root(row), this.lookup, signal)
          if (status.repositoryId !== inventory.repositoryId || status.worktreeId !== target.worktreeId) throw stale()
          incomplete ||= status.incomplete
          trees.push({ projectId: row.id, workspace: writerKey(row, status.repositoryId, status.worktreeId), ...status })
          checked.push({ target, generation: row.generation })
        } catch {
          // An unsupported layout, a busy checkout or an incomplete Git snapshot is NOT a clean file.
          signal.throwIfAborted()
          incomplete = true
        }
      }
      for (const { target, generation } of checked) {
        await this.target(target, signal)
        this.requireGeneration(target.projectId, generation)
      }
      this.requireGeneration(first.id, first.generation)
      const result = ledger.inspect(trees, watermark)
      return { ...result, incomplete: incomplete || result.incomplete }
    }, caller, 12_000)
  }

  private assertGroupProject(projectId:string,group:{teamId:string;teamRunId:string}) {
    if (!groupProjectIsCurrent(this.db.sqlite,projectId,group)) throw new DaemonError('GROUP_SCOPE_CHANGED','Group file activity is unavailable.',{statusCode:409})
  }

  async inspectConflictView(input: FileConflictQuery, signal:AbortSignal) {
    const {projectId,worktreeId,audience}=input
    if (audience.kind==='group') this.assertGroupProject(projectId,audience)
    const raw=await this.inspectFileConflicts({projectId,worktreeId},signal)
    signal.throwIfAborted()
    if (audience.kind==='group') this.assertGroupProject(projectId,audience)
    return publicConflictView(raw,audience)
  }

  async stopGroupFileWriter(input:GroupFileStop,cancel:(runId:string)=>boolean,signal:AbortSignal) {
    this.assertGroupProject(input.projectId,input)
    const snapshot=await this.inspectFileConflicts({projectId:input.projectId,worktreeId:input.worktreeId},signal)
    signal.throwIfAborted()
    this.assertGroupProject(input.projectId,input)
    const file=snapshot.conflicts.find(f=>f.id===input.fileId)
    if (!file || !fileConflicts(this.db).stopGroupWriter(file,input,input.runId,cancel)) {
      throw new DaemonError('CONFLICT_CHANGED','This group conflict has changed.',{statusCode:409})
    }
    return {requested:true as const}
  }

  /** Null covers every reason for having none to show: no GitHub origin, not signed in, offline. */
  async pullRequests(id: string, refresh: boolean, caller?: AbortSignal) {
    const address = await this.bounded(signal => this.reread(signal, async () => {
      const row = this.byId(id)
      const found = await originAddress(this.root(row), this.lookup, signal).catch(() => { signal.throwIfAborted(); return null })
      this.requireGeneration(id, row.generation)
      return found
    }), caller)
    const repository = address && githubRepository(address)
    // Outside the inspection slots: a slow network must not hold up the changed files.
    return repository ? await this.pulls.open(repository, refresh) : null
  }

  private inspectionKey(input: z.infer<typeof GitInspection>) {
    return JSON.stringify([input.projectId, input.worktreeId, input.operationId])
  }

  inspect(input: z.infer<typeof GitInspection>, caller?: AbortSignal) {
    const key = this.inspectionKey(input)
    if (this.inspections.has(key)) throw busy()
    const controller = new AbortController()
    const signal = caller ? AbortSignal.any([caller, controller.signal]) : controller.signal
    return this.bounded(async (deadline) => {
      this.inspections.set(key, controller)
      try {
        return await this.reread(deadline, async () => {
          const row = await this.target(input, deadline)
          let result
          try {
            result = await inspectProjectStatus(this.root(row), this.lookup, input.worktreeId, deadline, input.view)
          } catch (error) {
            deadline.throwIfAborted()
            result = code(error) === 'GIT_INSPECTION_BUDGET'
              ? { kind: 'unavailable' as const, reason: 'snapshot-budget' as const }
              : { kind: 'unavailable' as const }
          }
          await this.target(input, deadline)
          this.requireGeneration(row.id, row.generation)
          return result
        })
      } finally { this.inspections.delete(key) }
    }, signal)
  }

  cancelInspection(input: z.infer<typeof GitInspection>) {
    const controller = this.inspections.get(this.inspectionKey(input))
    if (!controller || controller.signal.aborted) return false
    controller.abort(stale())
    return true
  }

  inspectGitWrite(input: ProjectTarget, caller?: AbortSignal) {
    return this.bounded(async signal => {
      const row = await this.target(input, signal)
      try {
        const value = await inspectLocalGit(this.root(row), this.lookup, signal)
        this.requireGeneration(row.id, row.generation)
        return GitWriteState.parse({ kind: 'ready', ...value })
      } catch {
        signal.throwIfAborted()
        return { kind: 'unavailable' as const }
      }
    }, caller, 12_000)
  }

  prepareGitWrite(input: GitWriteRequest, caller?: AbortSignal) {
    return this.bounded(async (signal): Promise<GitWriteTicket> => {
      const row = await this.target(input, signal)
      const { action } = input
      let preview: Omit<GitWriteTicket, 'id' | 'folder' | 'operation'>
      let revision: string
      if (action.kind === 'push') {
        const current = await inspectGitPush(this.root(row), signal)
        revision = current.revision
        preview = { branch: current.branch, head: current.head, remote: current.remote, remoteHead: current.remoteHead, outgoing: current.outgoing ?? undefined,
          description: 'Update only the destination branch shown. No force push, merge, or tags.' }
      } else {
        const current = GitWriteState.parse({ kind: 'ready', ...await inspectLocalGit(this.root(row), this.lookup, signal) })
        if (current.kind !== 'ready' || !current.branch || current.revision !== action.revision) throw stale()
        revision = current.revision
        let description: string
        if (action.kind === 'commit') {
          const staged = current.files.filter(file => file.staged).map(file => file.path)
          if (!staged.length) throw new DaemonError('GIT_NOTHING_STAGED', 'Stage at least one file first.', { statusCode: 409 })
          const list = staged.slice(0, 6).join('\n').slice(0, 3000)
          description = `Message: ${action.message}\n\n${staged.length} staged file(s):\n${list}${staged.length > 6 ? '\n…' : ''}`
        } else if (action.kind === 'stage-all') {
          const paths = current.files.filter(file => file.unstaged).map(file => file.path)
          if (!paths.length) throw stale()
          description = `${paths.length} file(s):\n${paths.slice(0, 6).join('\n').slice(0, 3000)}${paths.length > 6 ? '\n…' : ''}`
        } else {
          if (!current.files.some(file => file.path === action.path && (action.kind === 'stage' ? file.unstaged : file.staged))) throw stale()
          description = action.path
        }
        preview = { branch: current.branch, head: current.head, description }
      }
      signal.throwIfAborted()
      this.requireGeneration(row.id, row.generation)
      const now = this.now()
      for (const [id, pending] of this.gitWrites) if (pending.expires <= now) this.gitWrites.delete(id)
      if (this.gitWrites.size >= ticketLimit) throw busy()
      const id = randomUUID()
      this.gitWrites.set(id, { projectId: row.id, worktreeId: input.worktreeId, generation: row.generation,
        action, revision, expires: now + 90_000 })
      return { id, folder: row.path, operation: action.kind, ...preview }
    }, caller, input.action.kind === 'push' ? 45_000 : 12_000, CLICK_SLOTS)
  }

  cancelGitWrite(id: string) {
    this.gitWrites.delete(id)
  }

  applyGitWrite(id: string, caller?: AbortSignal) {
    const ticket = this.gitWrites.get(id)
    this.gitWrites.delete(id)
    if (!ticket || ticket.expires <= this.now()) throw denied()
    if (this.activeGitWrites.has(ticket.projectId)) throw busy()
    const operation = new AbortController()
    const signal = caller ? AbortSignal.any([caller, operation.signal]) : operation.signal
    return this.bounded(async deadline => {
      const row = await this.target(ticket, deadline)
      this.requireGeneration(row.id, ticket.generation)
      if (ticket.expires <= this.now() || this.activeGitWrites.has(row.id)) throw stale()
      this.activeGitWrites.set(row.id, operation)
      try {
        if (ticket.action.kind === 'push') await applyGitPush(this.root(row), ticket.revision, deadline)
        else await applyLocalGit(this.root(row), this.lookup, ticket.revision, ticket.action, deadline)
        return 'done' as const
      } finally { this.activeGitWrites.delete(row.id) }
    }, signal, ticket.action.kind === 'push' ? 65_000 : 20_000, CLICK_SLOTS)
  }

  private issue(tickets: Map<string, Ticket>, match: Match, lifetime: number) {
    const now = this.now()
    for (const [id, ticket] of tickets) {
      if (ticket.expires <= now) tickets.delete(id)
    }
    if (tickets.size >= ticketLimit) throw busy()
    const id = randomUUID()
    tickets.set(id, { ...match, expires: now + lifetime })
    return id
  }

  private take(tickets: Map<string, Ticket>, id: string) {
    const ticket = tickets.get(id)
    tickets.delete(id)
    if (!ticket || ticket.expires <= this.now()) throw denied()
    return ticket
  }

  private async knownSystemDirectory(projectId: string, signal: AbortSignal) {
    const row = this.byId(projectId)
    const availability = await this.availability(row, signal)
    signal.throwIfAborted()
    this.requireGeneration(row.id, row.generation)
    if (availability === 'changed') this.rotate(row, 'invalidated')
    if (availability !== 'available') throw denied()
    return row
  }

  private fileDescriptorCheck(row: Row, signal: AbortSignal): WorkspaceDescriptorCheck {
    return async (handle, segments) => {
      signal.throwIfAborted()
      this.requireGeneration(row.id, row.generation)
      const canonical = join(row.path, ...segments)
      if (segments.length === 0) {
        if (!sameDirectory(row, await identify(handle, canonical))) throw stale()
      } else if (await mountId(handle) !== row.mount ||
        !await isOpenedAt(handle, canonical)) {
        throw denied()
      }
      signal.throwIfAborted()
    }
  }

  private fileDevice(row: Row): [number, number] {
    const parts = [Number(row.device), Number(row.inode)] as [number, number]
    // NTFS file numbers use all 64 bits. Both sides round alike, and fileDescriptorCheck compares them exactly.
    if (!windows && !parts.every(Number.isSafeInteger)) throw unavailable()
    return parts
  }

  listFiles(projectId: string, relativePath: string, caller?: AbortSignal) {
    return this.bounded(async signal => {
      const row = await this.knownSystemDirectory(projectId, signal)
      const result = await listContainedDirectory(row.path, ...this.fileDevice(row), relativePath,
        { maxScan: 5000, shouldStop: () => signal.aborted }, this.fileDescriptorCheck(row, signal))
      signal.throwIfAborted()
      this.requireGeneration(row.id, row.generation)
      return { entries: result.entries.filter(item => ProjectFilePath.safeParse(item.relativePath).success),
        truncated: result.truncated }
    }, caller, 5000, CLICK_SLOTS)
  }

  /** Re-prove registered root identity at the synchronous run admission boundary. */
  assertPlanningIdentity(projectId: string, path: string, generation: string, expected: string) {
    const row = this.byId(projectId)
    this.requireGeneration(projectId, generation)
    const identity = createHash('sha256').update(JSON.stringify([row.id,row.path,row.generation,row.device,row.inode,row.mount,row.birth,row.mountEpoch])).digest('hex')
    if (row.path !== path || identity !== expected) throw stale()
    try {
      if (realpathSync(row.path) !== row.path) throw stale()
      const stat = statSync(row.path,{bigint:true})
      if (!stat.isDirectory() || String(stat.dev)!==row.device || String(stat.ino)!==row.inode || String(stat.birthtimeNs)!==row.birth) throw stale()
      if (process.platform==='linux') {
        const fd=openSync(row.path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW)
        try {
          const pinned=fstatSync(fd,{bigint:true})
          const mount=/^mnt_id:\s+(\d+)$/m.exec(readFileSync('/proc/self/fdinfo/'+fd,'utf8'))?.[1]
          const epoch=readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim()+':'+statSync('/proc/self/ns/mnt',{bigint:true}).ino
          if (!pinned.isDirectory() || String(pinned.dev)!==row.device || String(pinned.ino)!==row.inode || String(pinned.birthtimeNs)!==row.birth ||
              mount!==row.mount || epoch!==row.mountEpoch || readlinkSync('/proc/self/fd/'+fd)!==row.path) throw stale()
        } finally { closeSync(fd) }
      } else if (process.platform==='win32') {
        if (row.mount!==String(stat.dev) || row.mountEpoch!=='00000000-0000-0000-0000-000000000000:1') throw stale()
      } else throw stale()
    } catch { throw new DaemonError('PLAN_DRAFT_STALE','Project identity changed; preview a new plan.',{statusCode:409}) }
  }

  /** Internal, read-only bounded facts for the preview. Never return source text to a preview or IPC. */
  async readPlanningSnapshot(projectId: string, caller?: AbortSignal) {
    return (await this.scanPlanningSnapshot(projectId, false, caller)).facts
  }

  /** Called only by the confirmed, one-shot planner authority. The fresh exact
   * descriptor-checked snapshot must match the manifest the user reviewed. */
  async readPlanningSource(projectId:string, expectedRevision:string, caller?:AbortSignal) {
    const collected = await this.scanPlanningSnapshot(projectId, true, caller)
    if (collected.facts.revision !== expectedRevision) throw new DaemonError('PLAN_DRAFT_STALE','Project source changed; preview again.',{statusCode:409})
    return collected
  }

  private scanPlanningSnapshot(projectId: string, includeSource:boolean, caller?:AbortSignal) {
    return this.bounded(async signal => {
      const row = this.byId(projectId)
      if (!sameDirectory(row, await readDirectoryIdentity(row.path, signal))) throw denied()
      this.requireGeneration(row.id, row.generation)
      const descriptor = this.fileDescriptorCheck(row, signal)
      const device = this.fileDevice(row)
      const dirs = [{path: '', depth: 0}]
      const files: Array<{path: string; lines: number; revision: string}> = []
      const source: Array<{path:string;text:string}> = []
      let visited = 0, bytes = 0, partial = false
      const excluded = new Set(['node_modules','vendor','dist','build','coverage','target','__pycache__'])
      const safePath = (p: string) => /^[A-Za-z0-9_./-]{1,200}$/.test(p) &&
        p.split('/').every(segment => segment && !segment.startsWith('.') && !isSensitiveSegment(segment) &&
          !excluded.has(segment.toLowerCase()) && !/(?:secret|credential|password|passwd|passphrase|(?:^|[_-])token|^id_(?:rsa|ed25519)|^auth(?:[._-]|$))/i.test(segment))
      const safeText = (value: string) => { try { assertSafePlannerText(value); return true } catch { return false } }
      while (dirs.length && visited < 8 && files.length < 8 && bytes < 24 * 1024) {
        const d = dirs.shift()!
        visited++
        const listing = await listContainedDirectory(row.path, ...device, d.path, { maxScan: 128, shouldStop: () => signal.aborted }, descriptor)
        if (listing.truncated) partial = true
        for (const entry of listing.entries.sort((a,b) => a.relativePath.localeCompare(b.relativePath))) {
          signal.throwIfAborted()
          if (!safePath(entry.relativePath) || !safeText(entry.relativePath)) { partial = true; continue }
          if (entry.kind === 'directory') {
            if (d.depth < 2 && dirs.length + visited < 8) dirs.push({path: entry.relativePath, depth: d.depth + 1})
            else partial = true
            continue
          }
          if (!/\.(?:tsx?|jsx?|py|rs|go|java|kt|rb|cs|cpp|c|h|php|swift|vue|svelte)$/i.test(entry.relativePath)) continue
          const remaining = Math.min(4096, 24 * 1024 - bytes)
          if (files.length >= 8 || remaining <= 0 || entry.sizeBytes === null || entry.sizeBytes > remaining) { partial = true; continue }
          try {
            const doc = await readContainedTextFile(row.path, ...device, entry.relativePath, remaining, descriptor)
            bytes += Buffer.byteLength(doc.content)
            if (!safeText(doc.content)) { partial = true; continue }
            files.push({path: doc.normalizedRelativePath, lines: doc.content.split('\n').length, revision: doc.revision})
            if(includeSource)source.push({path:doc.normalizedRelativePath,text:doc.content})
          } catch (error) {
            if (error instanceof DaemonError && ['FILE_TOO_LARGE','UNSUPPORTED_BINARY_FILE'].includes(error.code)) {partial = true; continue}
            throw new DaemonError('PLAN_SNAPSHOT_UNAVAILABLE', 'Project source changed or could not be safely read; preview again.', {statusCode: 409})
          }
        }
      }
      if (dirs.length) partial = true
      signal.throwIfAborted()
      this.requireGeneration(row.id, row.generation)
      if (!sameDirectory(row, await readDirectoryIdentity(row.path, signal))) throw denied()
      this.requireGeneration(row.id, row.generation)
      if (!files.length) throw new DaemonError('PLAN_SNAPSHOT_EMPTY', 'No safe readable source files. Use the local template.', {statusCode: 409})
      files.sort((a,b) => a.path.localeCompare(b.path))
      const identity = createHash('sha256').update(JSON.stringify([row.id,row.path,row.generation,row.device,row.inode,row.mount,row.birth,row.mountEpoch])).digest('hex')
      source.sort((a,b)=>a.path.localeCompare(b.path))
      return {facts:{projectId: row.id, path: row.path, generation: row.generation, identity,
        revision: createHash('sha256').update(JSON.stringify([identity,files,partial])).digest('hex'),files,partial},source}
    }, caller, 5000, CLICK_SLOTS)
  }

  private async readProjectText(row: Row, relativePath: string, signal: AbortSignal) {
    const doc = await readContainedTextFile(row.path, ...this.fileDevice(row), relativePath,
      projectFileLimit, this.fileDescriptorCheck(row, signal))
    signal.throwIfAborted()
    this.requireGeneration(row.id, row.generation)
    return { relativePath: doc.normalizedRelativePath, content: doc.content, readOnly: doc.readOnly,
      generation: row.generation, revision: doc.revision }
  }

  readFile(projectId: string, relativePath: string, caller?: AbortSignal) {
    return this.bounded(async signal => {
      const row = await this.knownSystemDirectory(projectId, signal)
      return this.readProjectText(row, relativePath, signal)
    }, caller, 5000, CLICK_SLOTS)
  }

  private async rulesSnapshot(row:Row, signal:AbortSignal):Promise<RulesSnapshot[]> {
    return Promise.all(rulesFiles.map(async file=>{
      try {
        const doc=await readContainedFileBytes(row.path,...this.fileDevice(row),file,projectFileLimit,this.fileDescriptorCheck(row,signal))
        const content=doc.bytes.toString('utf8')
        if(!Buffer.from(content,'utf8').equals(doc.bytes) || content.includes('\0'))
          throw new DaemonError('RULES_ENCODING','Rules require valid UTF-8 text.',{statusCode:415})
        return {content,revision:doc.revision,readOnly:doc.readOnly,mode:doc.mode,ctimeMs:doc.ctimeMs}
      } catch(error) {
        if(error instanceof DaemonError&&error.code==='FILE_NOT_FOUND')return {content:null,revision:null,readOnly:false,mode:null,ctimeMs:null}
        throw error
      }
    }))
  }
  previewSharedRules(projectId:string,rules:string,caller?:AbortSignal) {
    return this.bounded(async signal=>{
      const row=await this.knownSystemDirectory(projectId,signal)
      const snapshots=await this.rulesSnapshot(row,signal)
      const files=planSharedRules(snapshots[0]!.content,snapshots[1]!.content,rules)
      if(files.some(f=>Buffer.byteLength(f.after,'utf8')>projectFileLimit))throw new DaemonError('RULES_TOO_LARGE','Rules exceed the edit limit.',{statusCode:413})
      const writable=(i:number)=>Boolean(files[i]!.before!==files[i]!.after&&snapshots[i]!.revision&&!snapshots[i]!.readOnly&&(snapshots[i]!.mode!&0o7000)===0)
      const now=this.now()
      for(const [id,t] of this.rulesTickets)if(t.expires<=now)this.rulesTickets.delete(id)
      if(this.rulesTickets.size>=ticketLimit)throw busy()
      const id=randomUUID()
      this.rulesTickets.set(id,{projectId,generation:row.generation,expires:now+90_000,snapshots,files})
      return {id,root:row.path,files:files.map((f,i)=>({...f,canWrite:writable(i)}))}
    },caller,5000,CLICK_SLOTS)
  }
  cancelSharedRules(id:string){this.rulesTickets.delete(id)}
  writeSharedRules(id:string,selected:SharedRulesFile,caller?:AbortSignal){
    const ticket=this.rulesTickets.get(id)
    this.rulesTickets.delete(id)
    if(!ticket||ticket.expires<=this.now())throw denied()
    return this.bounded(async signal=>{
      const row=await this.knownSystemDirectory(ticket.projectId,signal)
      const current=()=>{signal.throwIfAborted();this.requireGeneration(row.id,ticket.generation);if(ticket.expires<=this.now())throw stale()}
      const check=async()=>{current()
        const fresh=await this.rulesSnapshot(row,signal)
        if(fresh.some((f,i)=>!sameRulesSnapshot(f,ticket.snapshots[i]!))) throw rulesConflict()
        current()
      }
      if(this.projectSaves.has(row.id))throw busy()
      this.projectSaves.add(row.id)
      try {
        await check()
        const i=ticket.files.findIndex(f=>f.file===selected),f=ticket.files[i],snapshot=ticket.snapshots[i]
        if(!f||!snapshot||f.before===f.after||!snapshot.revision||snapshot.readOnly||(snapshot.mode!&0o7000)!==0)
          throw new DaemonError('RULES_TRANSACTION_UNAVAILABLE','Selected file cannot be safely updated. Nothing was written.',{statusCode:422})
        const revision=snapshot.revision
        let publicationAttempted=false
        try {
          const saved=await saveContainedTextFile(row.path,...this.fileDevice(row),f.file,f.after,revision,{
            checkDescriptor:this.fileDescriptorCheck(row,signal),
            strictMetadata:true,
            // Validate both preview snapshots, then final target/stage identity and
            // bytes immediately before the existing guarded single-file rename.
            // This is not an OS-level compare-and-swap against external processes.
            commit:async(validate,operation)=>{await check();await this.rulesHooks?.beforeFinalValidation?.();await check();await validate();current();publicationAttempted=true;return operation()},
          })
          await this.rulesHooks?.afterWrite?.()
          current()
          const fresh=await this.rulesSnapshot(row,signal)
          const expected=ticket.snapshots.map((snapshot,index)=>index===i?{...snapshot,revision:saved.revision,content:f.after,ctimeMs:saved.ctimeMs}:snapshot)
          if(fresh.some((snapshot,index)=>!sameRulesSnapshot(snapshot,expected[index]!)))throw rulesUncertain()
          current()
          return {status:'saved' as const,file:f.file,remaining:ticket.files.filter((other,index)=>index!==i&&other.before!==other.after).map(other=>other.file)}
        } catch(error) {
          // No destructive automatic rollback: external edits may now belong to
          // another writer. A timed-out/disconnected UI must not blindly retry.
          if(publicationAttempted) throw rulesUncertain()
          if(error instanceof DaemonError&&error.code==='FILE_CONFLICT')throw rulesConflict()
          throw error
        }
      } finally {this.projectSaves.delete(row.id)}
    },caller,5000,CLICK_SLOTS)
  }
  prepareFileSave(input: {
    projectId: string; relativePath: string; generation: string; expectedRevision: string; digest: string
  }, caller?: AbortSignal) {
    return this.bounded(async signal => {
      const row = await this.knownSystemDirectory(input.projectId, signal)
      this.requireGeneration(row.id, input.generation)
      const doc = await this.readProjectText(row, input.relativePath, signal)
      if (doc.readOnly) throw new DaemonError('FILE_READ_ONLY', 'File is read-only on disk.', { statusCode: 403 })
      if (doc.revision !== input.expectedRevision) {
        throw new DaemonError('FILE_CONFLICT', 'File was modified on disk. Reload before saving.', { statusCode: 409 })
      }
      const now = this.now()
      for (const [id, pending] of this.fileSaves) if (pending.expires <= now) this.fileSaves.delete(id)
      if (this.fileSaves.size >= ticketLimit) throw busy()
      const id = randomUUID()
      this.fileSaves.set(id, { ...input, relativePath: doc.relativePath, expires: now + 90_000 })
      return { id, root: row.path, relativePath: doc.relativePath }
    }, caller, 5000, CLICK_SLOTS)
  }

  cancelFileSave(id: string) {
    this.fileSaves.delete(id)
  }

  commitFileSave(id: string, content: string, caller?: AbortSignal) {
    const pending = this.fileSaves.get(id)
    this.fileSaves.delete(id)
    if (!pending || pending.expires <= this.now() ||
        createHash('sha256').update(content, 'utf8').digest('hex') !== pending.digest) throw denied()
    if (this.projectSaves.has(pending.projectId)) throw busy()
    return this.bounded(async signal => {
      this.projectSaves.add(pending.projectId)
      try {
        const row = await this.knownSystemDirectory(pending.projectId, signal)
        const current = () => {
          signal.throwIfAborted()
          this.requireGeneration(row.id, pending.generation)
          if (pending.expires <= this.now()) throw stale()
        }
        current()
        const result = await saveContainedTextFile(row.path, ...this.fileDevice(row), pending.relativePath,
          content, pending.expectedRevision, {
            checkDescriptor: this.fileDescriptorCheck(row, signal),
            commit: async (validate, operation) => {
              current()
              await validate()
              current()
              return operation()
            },
          })
        return { status: 'saved' as const, revision: result.revision }
      } finally {
        this.projectSaves.delete(pending.projectId)
      }
    }, caller, 5000, CLICK_SLOTS)
  }

  beginSystemTerminal(projectId: string, caller?: AbortSignal) {
    return this.bounded(async signal => {
      const row = await this.knownSystemDirectory(projectId, signal)
      // This is not a native PTY permit or a remembered grant. No Git state is needed to open
      // the selected directory in a separate human-operated system terminal.
      return { id: this.issue(this.systemChallenges, { projectId, worktreeId: null, generation: row.generation }, 90_000),
        path: row.path, name: row.name }
    }, caller, 5000, CLICK_SLOTS)
  }

  consumeSystemTerminal(id: string, caller?: AbortSignal) {
    const ticket = this.take(this.systemChallenges, id)
    return this.bounded(async signal => {
      this.requireGeneration(ticket.projectId, ticket.generation)
      const row = await this.knownSystemDirectory(ticket.projectId, signal)
      this.requireGeneration(ticket.projectId, ticket.generation)
      if (ticket.expires <= this.now()) throw denied()
      const { path, device, inode, mount, birth } = row
      return { path, device, inode, mount, birth }
    }, caller, 5000, CLICK_SLOTS)
  }

  cancelSystemTerminal(id: string) {
    this.systemChallenges.delete(id)
  }

  beginConsent(input: ProjectTarget, caller?: AbortSignal) {
    return this.bounded(async (signal) => {
      const row = await this.target(input, signal)
      signal.throwIfAborted()
      this.requireGeneration(row.id, row.generation)
      return {
        id: this.issue(this.challenges, { ...input, generation: row.generation }, 120_000),
        path: row.path, name: row.name, scope,
      }
    }, caller, 5000, CLICK_SLOTS)
  }

  cancelConsent(id: string) {
    this.challenges.delete(id)
  }

  confirmConsent(id: string, mode: TrustMode, caller?: AbortSignal) {
    const ticket = this.take(this.challenges, id)
    return this.bounded(async (signal) => {
      this.requireGeneration(ticket.projectId, ticket.generation)
      const row = await this.target(ticket, signal)
      signal.throwIfAborted()
      this.requireGeneration(ticket.projectId, ticket.generation)
      if (ticket.expires <= this.now()) throw denied()
      const generation = randomUUID()
      this.db.transaction(() => {
        this.db.sqlite.prepare('UPDATE workspace_projects SET generation = ? WHERE id = ?').run(generation, row.id)
        if (mode === 'remembered') this.writeGrant(row, generation, 'remembered', ticket.worktreeId)
        else this.db.sqlite.prepare('DELETE FROM workspace_shell_trust WHERE project_id = ?').run(row.id)
      })
      this.retire(row.id)
      if (mode === 'session') this.sessions.set(row.id, { projectId: row.id, worktreeId: ticket.worktreeId, generation })
    }, caller, 5000, CLICK_SLOTS)
  }

  private requireTrust(row: Row, input: ProjectTarget) {
    const grant = this.checkGrant(row)
    const session = this.sessions.get(row.id)
    if (session?.generation === row.generation && session.worktreeId === input.worktreeId) return
    if (grant?.state === 'remembered' && grant.worktree_id === input.worktreeId) return
    throw denied()
  }

  /** In-process only. Neither this nor the consume method is a daemon route or a renderer capability. */
  prepareShellPolicy(input: ProjectTarget, caller?: AbortSignal) {
    return this.bounded(async (signal) => {
      const row = await this.target(input, signal)
      signal.throwIfAborted()
      this.requireGeneration(row.id, row.generation)
      this.requireTrust(row, input)
      return this.issue(this.permits, { ...input, generation: row.generation }, 10_000)
    }, caller, 5000, CLICK_SLOTS)
  }

  inspectShellPolicy(id: string, input: ProjectTarget, caller?: AbortSignal) {
    const ticket = this.permits.get(id)
    if (!ticket) throw denied()
    return this.resolveShellPolicy(ticket, input, caller)
  }

  consumeShellPolicy(id: string, input: ProjectTarget, caller?: AbortSignal) {
    const ticket = this.take(this.permits, id)
    return this.resolveShellPolicy(ticket, input, caller)
  }

  private resolveShellPolicy(ticket: Ticket, input: ProjectTarget, caller?: AbortSignal) {
    if (ticket.projectId !== input.projectId || ticket.worktreeId !== input.worktreeId) throw denied()
    return this.bounded(async (signal): Promise<ShellLaunchPolicy> => {
      const row = await this.target(input, signal)
      signal.throwIfAborted()
      this.requireGeneration(row.id, ticket.generation)
      this.requireTrust(row, input)
      if (ticket.expires <= this.now()) throw denied()
      return { ...input, version: 1, generation: ticket.generation, scope, canonicalPath: row.path, identity: this.root(row).identity, expires: ticket.expires }
    }, caller, 5000, CLICK_SLOTS)
  }

  assertShellPolicyCurrent(policy: ShellLaunchPolicy) {
    if (policy.expires <= this.now()) throw denied()
    this.requireGeneration(policy.projectId, policy.generation)
    this.requireTrust(this.byId(policy.projectId), policy)
  }
}
