import { memo } from 'react'
import type { Activity } from '@ghost-bot/shared-types/activity'
type Face = 'idle' | 'thinking' | 'working' | 'debugging' | 'waiting-approval' | 'completed'
import './activity.css'

export const activityLabels: Record<Activity, string> = {
  idle: 'Idle', thinking: 'Thinking', working: 'Working', debugging: 'Debugging', 'waiting-approval': 'Waiting for approval',
  completed: 'Completed', unknown: 'Activity unknown', disconnected: 'Disconnected', unavailable: 'Unavailable',
  degraded: 'Incomplete activity', stale: 'Activity stale', failed: 'Failed', cancelled: 'Cancelled', cancelling: 'Cancelling',
}
const faces: Record<Face, React.ReactNode> = {
  idle: <g className="eyes glyph"><rect x="44" y="54" width="7" height="13" rx="1" /><rect x="69" y="54" width="7" height="13" rx="1" /></g>,
  thinking: <g className="glyph"><rect className="dot" x="45" y="58" width="6" height="6" /><rect className="dot" x="57" y="58" width="6" height="6" /><rect className="dot" x="69" y="58" width="6" height="6" /></g>,
  working: <><path className="ink" d="M49 53L41 61L49 69M71 53L79 61L71 69" /><path className="ink slash" d="M64 51L56 71" /></>,
  debugging: <><g className="focus glyph"><path d="M42 54H47V57H53V63H42Z M78 54H73V57H67V63H78Z" /></g>
    <g className="investigate glyph" opacity="0"><g className="look"><rect x="43" y="55" width="11" height="11" /><rect x="69" y="59" width="9" height="5" /></g></g></>,
  'waiting-approval': <path className="glyph question" d="M52 51H68V55H72V61H68V65H63V68H57V62H62V59H66V56H56V59H50V55H52Z M57 70H63V74H57Z" />,
  completed: <path className="ink check" d="M46 60L55 69L74 52" />,
}

const ActivityGhost = memo(function ActivityGhost({ activity, motion, visible }: { activity: Activity; motion: boolean; visible?: boolean }) {
  const face = Object.hasOwn(faces, activity) ? faces[activity as Face] : faces.idle
  return <svg viewBox="0 0 120 120" className={`wt-pixel living-pixel ${motion && Object.hasOwn(faces, activity) ? 'motion' : ''}`}
    data-inactive={visible === false || undefined} aria-hidden="true" focusable="false">
    <path className="ghost" d="M24 13H34V31H46V25H74V31H86V13H96V20H103V38H96V53H101V85H90V101H75V94H66V108H54V94H45V101H30V85H19V53H24V38H17V20H24Z" />
    <path className="visor" d="M39 46H81V51H85V71H81V76H39V71H35V51H39Z" />
    {face}
  </svg>
})

export function ActivityMascot({ activity, provenance, visible, motion }: {
  activity: Activity
  provenance: string
  visible: boolean
  motion: boolean
}) {
  const label = activity === 'idle' && !provenance ? 'Workspace idle' : activityLabels[activity]
  return <div className="wt-mascot" title={label} data-activity={activity} role="status" aria-label={label}>
    <ActivityGhost activity={activity} visible={visible} motion={motion} />
    <span>Pixel Ghost<small>{activity === 'unknown' && provenance === 'terminal running' ? 'Terminal running' : label + (provenance && ' · ' + provenance)}</small></span>
  </div>
}
