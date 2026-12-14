import type { DatabaseHandle } from '../db/client.ts'

const key = 'provider.antigravity.reconnect.v1'

export function mayRestoreAntigravity(db: DatabaseHandle | null): boolean {
  const row = db?.sqlite.prepare('SELECT value_json FROM settings WHERE key = ?').get(key)
  return row?.value_json === 'true'
}

export function rememberAntigravityConnection(db: DatabaseHandle | null): void {
  db?.sqlite.prepare(`INSERT INTO settings (key, value_json, updated_at)
    VALUES (?, 'true', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
    .run(key, new Date().toISOString())
}

/** One metadata probe per daemon; failed reconnects can still be retried by the user. */
export class AntigravityRestore<T> {
  private job?: Promise<T>
  private started = false

  private readonly enabled: () => boolean
  private readonly connect: () => Promise<T>

  constructor(enabled: () => boolean, connect: () => Promise<T>) {
    this.enabled = enabled
    this.connect = connect
  }

  async restore(current: () => T): Promise<T> {
    if (!this.started && this.enabled()) {
      this.started = true
      const job = this.connect()
      this.job = job
      void job.finally(() => { if (this.job === job) this.job = undefined }).catch(() => {})
    }
    return this.job ?? current()
  }

  markExplicitConnection(): void {
    this.started = true
  }
}
