/** `out`: the bot talks, dots leave its face. `in`: you talk, dots come to it. `wait`: a streak on the three middle rows. `flat`: one grey row. */
export type GridMode = 'out' | 'in' | 'wait' | 'flat'

/** How bright each dot of one column is. `away` counts the columns from the face, `heard` the loudness, newest first. */
export function columnOf(mode: GridMode, away: number, columns: number, rows: number, heard: readonly number[], step: number): number[] {
  const middle = (rows - 1) / 2
  const column = (light: (off: number) => number) => Array.from({ length: rows }, (_, row) => light(Math.abs(row - middle)))
  if (mode === 'flat') return column(off => off === 0 ? 0.55 : 0.13)
  if (mode === 'wait') {
    // It passes the edge and begins again.
    const behind = (step * 0.6) % (columns + 6) - away
    return column(off => off <= 1 && behind >= 0 && behind < 6 ? 0.95 - behind * 0.13 : 0.13)
  }
  const level = heard[mode === 'out' ? away : columns - 1 - away] ?? 0
  const reach = level * (middle + 0.4)
  return column(off => off === 0 ? (level > 0.05 ? 1 : 0.42) : off <= reach ? 1 : 0.13)
}
