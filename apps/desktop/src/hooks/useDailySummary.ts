import { useCallback, useEffect, useRef, useState } from 'react'
import { summaryCalendarKey } from '../state/dailySummary.ts'
import type { DailySummary, GhostBotBridge } from '@ghost-bot/shared-types/ipc'

export type SummaryState = {kind:'idle'|'loading'|'error'} | {kind:'ready';summary:DailySummary}
export function useDailySummary(bridge: GhostBotBridge | undefined) {
  const [state,setState] = useState<SummaryState>({kind:'idle'})
  const revision = useRef(0)
  const asked = useRef('')
  const refresh = useCallback(async () => {
    if (!bridge?.getDailySummary) return
    const request=++revision.current
    asked.current=summaryCalendarKey()
    setState({kind:'loading'})
    try {
      const {summary}=await bridge.getDailySummary()
      if (request===revision.current) setState(summary?.rows.length ? {kind:'ready',summary} : {kind:'idle'})
    } catch { if (request===revision.current) setState({kind:'error'}) }
  },[bridge])
  useEffect(()=>{
    void refresh()
    // Re-check on returning after midnight/travel, never poll while composing.
    const resumed=()=>{ if (!document.hidden && summaryCalendarKey()!==asked.current) void refresh() }
    window.addEventListener('focus',resumed)
    document.addEventListener('visibilitychange',resumed)
    return ()=>{ ++revision.current; window.removeEventListener('focus',resumed);document.removeEventListener('visibilitychange',resumed) }
  },[refresh])
  const dismiss=async (day:string) => {
    const request=revision.current
    if (!bridge) return
    const result=await bridge.dismissDailySummary(day)
    if (request!==revision.current) return
    if (result.dismissed) { ++revision.current;setState({kind:'idle'}) }
    else await refresh()
  }
  return {state,refresh,dismiss}
}
