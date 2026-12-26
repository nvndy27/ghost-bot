// All explicit conversation navigation shares one generation and serialized persisted selection.
export class NavigationIntent {
  private generation = 0
  private tail: Promise<unknown> = Promise.resolve()
  begin() { return ++this.generation }
  capture() { return this.generation }
  async settled() {
    let pending:Promise<unknown>
    do { pending=this.tail;await pending } while(pending!==this.tail)
  }
  current(ticket: number) { return ticket === this.generation }
  write(ticket: number, action: () => Promise<unknown>): Promise<boolean> {
    const result = this.tail.then(async () => {
      if (!this.current(ticket)) return false
      await action()
      return this.current(ticket)
    })
    this.tail = result.catch(() => undefined)
    return result
  }
}
