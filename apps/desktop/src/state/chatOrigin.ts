/** Where a chat handed over to Ghost Terminal came from. IDs and a display label only; kept in memory by the shell. */
export interface ChatOrigin {
  readonly kind: 'bot' | 'team'
  readonly id: string
  /** Bot conversations only. */
  readonly sessionId: string | null
  readonly label: string
}

export interface ChatRestoreRequest {
  readonly origin: ChatOrigin
  readonly nonce: number
}
