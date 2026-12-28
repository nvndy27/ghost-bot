import { SquareTerminal } from 'lucide-react'
import type { AgentCli } from '@ghost-bot/shared-types/project-registry'
import antigravity from '../workspace/runtime/antigravity.svg'
import claude from '../workspace/runtime/claude.svg'
import codex from '../workspace/runtime/codex.svg'

const MARKS = { claude, codex, antigravity }
export function TerminalMark({ agent }: { agent: AgentCli | undefined }) {
  return agent ? <img className="gb-agent-mark" data-agent={agent} src={MARKS[agent]} width={16} height={16} alt="" /> : <SquareTerminal size={16} aria-hidden="true" />
}
