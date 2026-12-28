import { formatModelDisplayName } from './modelDisplayName.ts'
import { errorText } from './userText.ts'
import { installCommand } from '@ghost-bot/shared-types/agent-installers'
import type { ProviderSetup } from '../components/ModelPicker.tsx'
import type {
  AntigravityStatusDto, ClaudePlanStatusDto,
  ClaudeStatusDto,
  GeminiStatusDto,
  GhostBotBridge,
  KimiStatusDto,
  LocalOpenAiCompatStatusDto,
  OllamaStatusDto,
  OpenClawStatusDto,
  OpenRouterStatusDto,
  RuntimeSnapshot,
} from '@ghost-bot/shared-types/ipc'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import { MOCK_MODELS } from '../data/mockWorkspace.ts'

export interface DiscoveredModelOption {
  id: string
  label: string
  efforts: string[]
  defaultEffort?: string
  serviceTiers?: string[]
}

export interface ProviderLiveEntry {
  runtimeId: string
  label: string
  ready: boolean
  statusText: string
  detail: string
  models: DiscoveredModelOption[]
  allowedPermissions: PermissionMode[]
}

export interface LiveProviderCatalog {
  antigravity?: AntigravityStatusDto | null
  claudePlan?: ClaudePlanStatusDto | null
  openClaw: OpenClawStatusDto | null
  ollama: OllamaStatusDto | null
  claude: ClaudeStatusDto | null
  gemini: GeminiStatusDto | null
  kimi: KimiStatusDto | null
  lmStudio: LocalOpenAiCompatStatusDto | null
  llamaCpp: LocalOpenAiCompatStatusDto | null
  openRouter: OpenRouterStatusDto | null
}

export const EMPTY_PROVIDER_CATALOG: LiveProviderCatalog = {
  openClaw: null,
  ollama: null,
  claude: null,
  gemini: null,
  kimi: null,
  lmStudio: null,
  llamaCpp: null,
  openRouter: null,
}

export async function fetchLiveProviderCatalog(bridge: GhostBotBridge): Promise<LiveProviderCatalog> {
  const [openClaw, ollama, claude, gemini, kimi, lmStudio, llamaCpp, openRouter, antigravity, claudePlan] = await Promise.all([
    bridge.getOpenClawStatus?.().catch(() => null) ?? Promise.resolve(null),
    bridge.getOllamaStatus?.().catch(() => null) ?? Promise.resolve(null),
    bridge.getClaudeStatus?.().catch(() => null) ?? Promise.resolve(null),
    bridge.getGeminiStatus?.().catch(() => null) ?? Promise.resolve(null),
    bridge.getKimiStatus?.().catch(() => null) ?? Promise.resolve(null),
    bridge.getLmStudioStatus?.().catch(() => null) ?? Promise.resolve(null),
    bridge.getLlamaCppStatus?.().catch(() => null) ?? Promise.resolve(null),
    bridge.getOpenRouterStatus?.().catch(() => null) ?? Promise.resolve(null),
    bridge.getAntigravityStatus?.().catch(() => null) ?? Promise.resolve(null),
    bridge.getClaudePlanStatus?.().catch(() => null) ?? Promise.resolve(null),
  ])
  return { openClaw, ollama, claude, gemini, kimi, lmStudio, llamaCpp, openRouter, antigravity, claudePlan }
}

function fromCompatPolicy(policy?: {
  readOnlyAllowed?: boolean
  askApprovalAllowed?: boolean
  workspaceAllowed?: boolean
}): PermissionMode[] {
  if (!policy) return ['read-only']
  const modes: PermissionMode[] = []
  if (policy.readOnlyAllowed) modes.push('read-only')
  if (policy.askApprovalAllowed) modes.push('ask-approval')
  if (policy.workspaceAllowed) modes.push('workspace')
  return modes.length > 0 ? modes : ['read-only']
}

export function resolveProviderEntry(
  runtimeId: string | undefined,
  isMockMode: boolean,
  runtimeSnapshot: RuntimeSnapshot | null,
  catalog: LiveProviderCatalog,
): ProviderLiveEntry {
  const entry = resolveProviderEntryRaw(runtimeId, isMockMode, runtimeSnapshot, catalog)
  return { ...entry, models: entry.models.map(m => ({ ...m, label: formatModelDisplayName(m.id, m.label) })) }
}

/** The entry's model for a saved id, including older ids that end in an effort level. */
export function matchProviderModel(entry: ProviderLiveEntry, modelId: string): DiscoveredModelOption | undefined {
  return entry.models.find(m => m.id === modelId) ??
    entry.models.find(m => m.efforts.some(effort => modelId === `${m.id}-${effort}`))
}

/** What the composer and context panel show for a bot's model, or the step still needed to get one. */
export function providerModelLabel(entry: ProviderLiveEntry, modelId: string): string {
  const model = matchProviderModel(entry, modelId) ?? entry.models[0]
  if (model) return model.label
  if (entry.ready) return 'No models'
  if (entry.runtimeId === 'claude-api' || entry.runtimeId === 'gemini-api') {
    return entry.statusText === 'Opt-in needed' ? 'Authorize API use' : 'Add API key'
  }
  return 'Connect account'
}

function resolveProviderEntryRaw(
  runtimeId: string | undefined,
  isMockMode: boolean,
  runtimeSnapshot: RuntimeSnapshot | null,
  catalog: LiveProviderCatalog,
): ProviderLiveEntry {
  const effectiveRuntimeId = runtimeId ?? 'mock-offline'
  if (isMockMode || effectiveRuntimeId === 'mock-offline' || effectiveRuntimeId === 'mock') {
    return {
      runtimeId: effectiveRuntimeId,
      label: 'Local',
      ready: true,
      statusText: 'Ready',
      detail: 'Local sandbox workspace preview',
      models: MOCK_MODELS.map((m) => ({
        id: m.id,
        label: m.label,
        efforts: [...m.efforts],
        serviceTiers: ['default', 'fast'],
      })),
      allowedPermissions: ['read-only', 'ask-approval', 'workspace'],
    }
  }

  switch (effectiveRuntimeId) {
    case 'codex': {
      const ready =
        runtimeSnapshot?.status === 'available' && runtimeSnapshot?.authStatus === 'connected'
      return {
        runtimeId: effectiveRuntimeId,
        label: 'Codex',
        ready,
        statusText: ready
          ? `Connected${runtimeSnapshot?.planType ? ` (${runtimeSnapshot.planType})` : ''}`
          : runtimeSnapshot?.status === 'auth-required'
            ? 'Sign-in required'
            : codexNotChecked(runtimeSnapshot)
              ? 'Not checked'
              : 'Unavailable',
        detail: runtimeSnapshot?.detail ?? 'Codex App Server status unknown',
        models: (runtimeSnapshot?.models ?? []).map((m) => ({
          ...m,
          efforts: [...m.efforts],
        })),
        allowedPermissions:
          runtimeSnapshot?.verifiedPermissionModes ?? ['read-only', 'ask-approval', 'workspace'],
      }
    }
    case 'claude-api': {
      const s = catalog.claude
      const ready = Boolean(s?.available && s.credentialConfigured && s.executionAuthorized)
      return {
        runtimeId: effectiveRuntimeId,
        label: 'Claude API',
        ready,
        statusText: ready ? 'Ready (API)' : s?.credentialConfigured ? 'Opt-in needed' : 'Disconnected',
        detail: s?.detail ?? 'Configure Anthropic API key in Settings',
        models: (s?.models ?? []).map((m) => ({ id: m.id, label: m.label, efforts: [] })),
        allowedPermissions: fromCompatPolicy(s?.policyCompatibility),
      }
    }
    case 'claude-plan': {
      const s = catalog.claudePlan
      return {
        runtimeId: effectiveRuntimeId, label: 'Claude', ready: Boolean(s?.ready),
        statusText: s?.ready ? s.tier ?? 'Connected' : 'Sign in to Claude Code',
        detail: s?.detail ?? 'Sign in to Claude Code with your Claude plan.',
        models: (s?.models ?? []).map(m => ({ ...m, efforts: [...m.efforts] })),
        allowedPermissions: ['read-only', 'ask-approval', 'workspace', 'auto', 'full-access'],
      }
    }
    case 'antigravity-acp': {
      const s = catalog.antigravity
      return {
        runtimeId: effectiveRuntimeId, label: 'Antigravity', ready: Boolean(s?.ready),
        statusText: s?.ready ? s.tier ?? 'Connected' : 'Connect in Settings',
        detail: s?.detail ?? 'Connect Antigravity in Settings → Accounts.',
        models: (s?.models ?? []).map(m => ({ ...m, efforts: [...m.efforts] })),
        allowedPermissions: s?.ready ? ['read-only', ...(s.workspaceAuto ? ['workspace' as const] : []), 'auto', 'full-access'] : ['read-only'],
      }
    }
    case 'gemini-api': {
      const s = catalog.gemini
      const ready = Boolean(s?.available && s.credentialConfigured && s.executionAuthorized)
      return {
        runtimeId: effectiveRuntimeId,
        label: 'Gemini',
        ready,
        statusText: ready ? 'Ready (API)' : s?.credentialConfigured ? 'Opt-in needed' : 'Disconnected',
        detail: s?.detail ?? 'Configure Gemini API key in Settings',
        models: (s?.models ?? []).map((m) => ({ id: m.id, label: m.label, efforts: [] })),
        allowedPermissions: fromCompatPolicy(s?.policyCompatibility),
      }
    }
    case 'ollama': {
      const s = catalog.ollama
      const ready = Boolean(s?.available && s.localOnlyVerified)
      return {
        runtimeId: effectiveRuntimeId,
        label: 'Ollama',
        ready,
        statusText: ready ? 'Connected (Local)' : 'Unavailable',
        detail: s?.detail ?? 'Local Ollama service not detected',
        models: (s?.models ?? []).map((m) => ({ id: m.id, label: m.label, efforts: [] })),
        allowedPermissions: ['read-only'],
      }
    }
    case 'openclaw': {
      const s = catalog.openClaw
      const ready = Boolean(s?.available && s.supportedVersion && s.hostDesktopEnabled)
      return {
        runtimeId: effectiveRuntimeId,
        label: 'OpenClaw',
        ready,
        statusText: ready ? 'Connected' : s?.available ? 'Gated' : 'Unavailable',
        detail: s?.detail ?? 'OpenClaw Gateway unavailable',
        models: (s?.models ?? []).map((m) => ({ id: m.id, label: m.label, efforts: [...m.efforts] })),
        allowedPermissions: fromCompatPolicy(s?.policyCompatibility),
      }
    }
    case 'kimi-acp': {
      const s = catalog.kimi
      const ready = Boolean(s?.cliAvailable && s.acpProtocolSupported && s.authenticated)
      return {
        runtimeId: effectiveRuntimeId,
        label: 'Kimi',
        ready,
        statusText: ready ? 'Connected' : s?.cliAvailable ? 'Sign-in required' : 'Unavailable',
        detail: s?.detail ?? 'Kimi Code CLI unavailable',
        models: (s?.models ?? []).map((m) => ({ id: m.id, label: m.label, efforts: [] })),
        allowedPermissions: fromCompatPolicy(s?.policyCompatibility),
      }
    }
    case 'lmstudio': {
      const s = catalog.lmStudio
      const ready = Boolean(s?.available && s.loopbackVerified && s.executionAuthorized)
      return {
        runtimeId: effectiveRuntimeId,
        label: 'LM Studio',
        ready,
        statusText: ready ? 'Connected (Local)' : s?.available ? 'Opt-in needed' : 'Unavailable',
        detail: s?.detail ?? 'LM Studio server unavailable',
        models: (s?.models ?? []).map((m) => ({ id: m.id, label: m.label, efforts: [] })),
        allowedPermissions: ['read-only'],
      }
    }
    case 'llamacpp': {
      const s = catalog.llamaCpp
      const ready = Boolean(s?.available && s.loopbackVerified && s.executionAuthorized)
      return {
        runtimeId: effectiveRuntimeId,
        label: 'llama.cpp',
        ready,
        statusText: ready ? 'Connected (Local)' : s?.available ? 'Opt-in needed' : 'Unavailable',
        detail: s?.detail ?? 'llama.cpp server unavailable',
        models: (s?.models ?? []).map((m) => ({ id: m.id, label: m.label, efforts: [] })),
        allowedPermissions: ['read-only'],
      }
    }
    case 'openrouter': {
      const s = catalog.openRouter
      const ready = Boolean(s?.available && s.credentialConfigured && s.executionAuthorized)
      return {
        runtimeId: effectiveRuntimeId,
        label: 'OpenRouter',
        ready,
        statusText: ready ? 'Ready (API)' : s?.credentialConfigured ? 'Opt-in needed' : 'Disconnected',
        detail: s?.detail ?? 'Configure OpenRouter API key in Settings',
        models: (s?.models ?? []).map((m) => ({ id: m.id, label: m.label, efforts: [] })),
        allowedPermissions: fromCompatPolicy(s?.policyCompatibility),
      }
    }
    default:
      return {
        runtimeId: effectiveRuntimeId,
        label: effectiveRuntimeId,
        ready: false,
        statusText: 'Unavailable',
        detail: 'Unsupported runtime',
        models: [],
        allowedPermissions: ['read-only'],
      }
  }
}

/** Which of the three subscription tools has answered and says it is signed out. */
export function signedOutProviders(runtimeSnapshot: RuntimeSnapshot | null, catalog: LiveProviderCatalog): ProviderLiveEntry[] {
  const out = [
    runtimeSnapshot?.status === 'auth-required' && 'codex',
    catalog.claudePlan && !catalog.claudePlan.ready && 'claude-plan',
    catalog.antigravity && !catalog.antigravity.ready && 'antigravity-acp',
  ].filter((id): id is string => Boolean(id))
  return out.map((id) => resolveProviderEntry(id, false, runtimeSnapshot, catalog))
}

/** Format backend minute quota window labels (e.g. `300m`, `10080m`) for UI display. */
export function formatUsageWindowLabel(label: string): string {
  const trimmed = label.trim()
  if (trimmed === 'secondary') return 'Secondary limit'
  const match = /^(\d+)([mh])$/i.exec(trimmed)
  if (!match) return trimmed
  const mins = Number(match[1]) * (match[2]!.toLowerCase() === 'h' ? 60 : 1)
  if (mins === 10_080) return 'Weekly'
  if (mins >= 2 * 1440 && mins % 1440 === 0) return `${mins / 1440} day limit`
  if (mins > 0 && mins % 60 === 0) return `${mins / 60}h`
  return trimmed
}

/** What survives a switch to another provider: each choice it still offers, else its preferred or first model and Read Only. */
export function carryChoices(
  entry: ProviderLiveEntry,
  current: { modelId: string; effort: string; permission: PermissionMode },
  preferredModel?: string,
  barred: readonly PermissionMode[] = [],
): { modelId: string; effort: string; permission: PermissionMode } {
  const model = entry.models.find(m => m.id === current.modelId) ?? entry.models.find(m => m.id === preferredModel) ?? entry.models[0]
  const efforts = model?.efforts ?? []
  const allowed = entry.allowedPermissions.filter(p => !barred.includes(p))
  return {
    modelId: model?.id ?? current.modelId,
    effort: !efforts.length || efforts.includes(current.effort) ? current.effort
      : model?.defaultEffort ?? (efforts.includes('medium') ? 'medium' : efforts[0]!),
    // An unavailable provider reports no modes: keep the bot's own, as the form shows it.
    permission: !barred.includes(current.permission) && (!allowed.length || allowed.includes(current.permission)) ? current.permission : 'read-only',
  }
}

const folderKey = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
/** The project a bot's folder belongs to: the one whose folder holds it (the deepest), else none. */
// shortcut: compares paths case-insensitively as Windows does; a case-sensitive disk with two such folders would mix them up.
export function projectForFolder(projects: readonly { projectId: string; path: string }[], folder: string, current: string | null): string | null {
  const key = folderKey(folder)
  const holds = (path: string) => key === folderKey(path) || key.startsWith(folderKey(path) + '/')
  if (current && projects.some(p => p.projectId === current && holds(p.path))) return current
  return projects.filter(p => holds(p.path)).sort((a, b) => b.path.length - a.path.length)[0]?.projectId ?? null
}

/** Codex is installed, but this version has not passed the sandbox check on this computer. */
export const codexNotChecked = (snapshot: RuntimeSnapshot | null | undefined) =>
  snapshot?.status === 'unsupported' && Boolean(snapshot.codexVersion) && snapshot.authMethod === 'none'

export const CODEX_CHECK_NOTE = 'This Codex version has not been checked on this computer yet. Check Codex runs five small commands in a temporary folder to confirm its sandbox and approvals, using a little of your ChatGPT plan.'

/** Runs the Codex check in the daemon and says in one line what came of it. */
export async function checkCodex(): Promise<string> {
  const bridge = window.ghostBot
  if (!bridge) return 'Ghost Bot is not connected.'
  try {
    const result = await bridge.verifyCodex()
    return result.failed
      ? `Codex ${result.version} did not pass "${result.failed}", so Ghost Bot keeps it off.`
      : `Codex ${result.version} passed and can be used on this computer.`
  } catch (err) {
    return errorText(err, 'Codex could not be checked.')
  }
}

/** What the model panel offers when the provider cannot answer yet: install it, sign in, check Codex, or ask again. */
export function providerSetup(entry: { runtimeId: string; statusText: string }, onSignIn?: () => void, onCheck?: () => Promise<void> | void): ProviderSetup | undefined {
  const notInstalled = entry.runtimeId === 'codex' && entry.statusText === 'Unavailable'
  const signedOut = /sign.?in/i.test(entry.statusText)
  if (entry.runtimeId === 'codex' && entry.statusText === 'Not checked') {
    return { message: CODEX_CHECK_NOTE, onVerify: checkCodex, onSignIn, onCheck }
  }
  if (!notInstalled && !signedOut) return undefined
  return {
    message: notInstalled ? 'Codex is not installed on this computer.' : `Sign in to ${entry.runtimeId === 'codex' ? 'Codex' : 'Claude Code'} to use these models.`,
    install: notInstalled ? installCommand('codex', navigator.userAgent.includes('Windows')) : undefined,
    onSignIn: signedOut ? onSignIn : undefined,
    onCheck,
  }
}
