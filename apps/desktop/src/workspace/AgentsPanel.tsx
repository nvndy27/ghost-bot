import { useEffect, useState } from 'react'
import type { GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import type { WorkspaceRuntimeCatalog } from '@ghost-bot/shared-types/cli-fixture'

import codex from './runtime/codex.svg'
import claude from './runtime/claude.svg'
import opencode from './runtime/opencode.svg'
import gemini from './runtime/gemini.svg'
import kimi from './runtime/kimi.svg'
import antigravity from './runtime/antigravity.svg'

const marks = { codex, claude, opencode, gemini, kimi, agy: antigravity }
const installation = {
  installed: 'Installed', 'not-installed': 'Missing in system locations', unavailable: 'Unavailable', unverified: 'Unverified executable',
}
export function AgentsPanel({ bridge }: { bridge: GhostBotBridge }) {
  const [catalog, setCatalog] = useState<WorkspaceRuntimeCatalog>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setFailed(false)
    void bridge.listWorkspaceRuntimes()
      .then(result => { if (active) setCatalog(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [bridge])
  if (failed) return <p role="status">Coding agent discovery unavailable.</p>
  if (!catalog) return <p role="status">Checking system locations…</p>
  return (
    <div className="wt-runtime-list" aria-label="Runtime capabilities">
      {catalog.map(runtime => (
        <div key={runtime.id} className="wt-runtime-item">
          <div className="wt-runtime-item-name">
            {marks[runtime.id] && <img alt="" src={marks[runtime.id]} width={18} height={18} />}
            <strong>{runtime.name}</strong>
          </div>
          <dl>
            <dt>Installation</dt><dd>{installation[runtime.installation]}</dd>
            <dt>Authentication</dt><dd>Unverified</dd>
            <dt>Models</dt><dd>{runtime.models}</dd>
            <dt>Interactive</dt><dd>{runtime.interactive}</dd>
            <dt>Structured</dt><dd>{runtime.structured}</dd>
          </dl>
        </div>
      ))}
    </div>
  )
}
