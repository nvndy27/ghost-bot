/** Which pane the right panel is about: the open chat, or one terminal. Picking it here never moves the centre. */
import { useEffect, useState } from 'react'
import { readAgentPanes } from './agentPanes.ts'
import { paneQuestion, type PaneQuestion } from './terminalAgent.ts'
import { busyTerminals, commandRunning, paneById, paneTitles, projectTerminals, runningAgent, usedTerminal, watchBusy } from './terminalLink.ts'

export type PanelMode = 'chat' | 'split' | 'terminal'
export type PanelTerminal = {
  id: string; label: string; title: string; projectId: string | undefined
  agent: 'claude' | 'codex' | 'antigravity' | undefined
  state: 'needs you' | 'working' | 'idle'
  question: PaneQuestion | null
  /** Its last stretch of work, from when this window saw it start. */
  since?: number; ended?: number
}

let picked: string | null = null
const watchers = new Set<() => void>()
/** A terminal's id, or null for the chat. */
export function pickCell(id: string | null): void {
  if (picked === id) return
  picked = id
  for (const watcher of watchers) watcher()
}

const runs = new Map<string, { since: number; ended?: number }>()
watchBusy(() => {
  const busy = busyTerminals()
  for (const id of busy) if (!runs.has(id) || runs.get(id)!.ended) runs.set(id, { since: Date.now() })
  for (const [id, run] of runs) if (!busy.has(id) && !run.ended) run.ended = Date.now()
})

function describe(id: string): PanelTerminal | undefined {
  const pane = paneById(id)
  if (!pane) return undefined
  const question = paneQuestion(id)
  // A question read for certain counts even while something else in the pane still moves.
  const state = question?.choice ? 'needs you' : busyTerminals().has(id) || (!pane.agent && !question && commandRunning(id)) ? 'working' : question ? 'needs you' : 'idle'
  return { id, label: pane.label, title: paneTitles().get(id) ?? '', projectId: pane.projectId,
    agent: readAgentPanes().find(item => item.terminal === id)?.agent ?? runningAgent(id), state, question, ...runs.get(id) }
}

/** The terminals beside this chat and the one the panel shows. Terminal has no chat, so there it is the pane used last. */
export function usePanelCell(projectId: string | null | undefined, mode: PanelMode): { terminals: PanelTerminal[]; terminal: PanelTerminal | undefined } {
  const [, redraw] = useState(0)
  useEffect(() => {
    const draw = () => redraw(count => count + 1)
    watchers.add(draw)
    // What a terminal shows is not React state.
    const timer = window.setInterval(draw, 1000)
    return () => { watchers.delete(draw); window.clearInterval(timer) }
  }, [])
  // In Split, going back to the chat brings the panel back to it, as pressing a pane does for that pane.
  useEffect(() => {
    if (mode !== 'split') return
    const back = (event: Event) => { if ((event.target as Element | null)?.closest?.('.gb-center')) pickCell(null) }
    document.addEventListener('focusin', back)
    document.addEventListener('pointerdown', back)
    return () => { document.removeEventListener('focusin', back); document.removeEventListener('pointerdown', back) }
  }, [mode])
  const current = mode === 'terminal' ? usedTerminal() : picked
  const ids = projectId ? projectTerminals(projectId).map(pane => pane.id) : []
  // A pane of another worktree has its own project; it joins the row while it is the one shown.
  if (current && paneById(current) && !ids.includes(current)) ids.push(current)
  const terminals = ids.flatMap(id => describe(id) ?? [])
  return { terminals, terminal: terminals.find(item => item.id === current) }
}
