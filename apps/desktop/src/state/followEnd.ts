/** Whether a list keeps to its newest line after a scroll event. Content that grows also fires one, without moving up; only the reader does that. */
export function followsEnd(list: { scrollHeight: number; scrollTop: number; clientHeight: number }, lastTop: number, following: boolean) {
  if (list.scrollHeight - list.scrollTop - list.clientHeight < 80) return true
  return following && list.scrollTop >= lastTop
}
