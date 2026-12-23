import { useEffect, useState } from 'react'
import type { AccountProviderDto, AccountsStateDto } from '@ghost-bot/shared-types/ipc'

const MAX_ADDED = 4

/** The sign-ins of one provider. The chosen one is used by chats, terminals and usage started from then on. */
export function AccountList({ provider, onChanged, onError }: {
  provider: AccountProviderDto
  onChanged: () => void
  onError: (msg: string | null) => void
}) {
  const bridge = window.ghostBot?.accounts
  const [state, setState] = useState<AccountsStateDto | null>(null)
  const [busy, setBusy] = useState<'signing-in' | 'saving' | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null)

  useEffect(() => { bridge?.list().then(setState).catch(() => {}) }, [bridge])
  if (!bridge || !state) return null
  const { active, added } = state[provider]

  const run = (kind: 'signing-in' | 'saving', action: () => Promise<AccountsStateDto>) => {
    setBusy(kind)
    onError(null)
    void action()
      .then(next => { setState(next); setRenaming(null); onChanged() })
      .catch((error: unknown) => onError(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '') : 'Could not change the account.'))
      .finally(() => setBusy(null))
  }

  return (
    <fieldset className="gb-account-list" disabled={busy === 'saving'} data-testid={`${provider}-accounts`}>
      <legend className="gb-section-caption">Account in use</legend>
      {[{ id: null, label: 'This computer’s sign-in' }, ...added].map(account => (
        <div className="gb-provider-actions" key={account.id ?? 'usual'}>
          {renaming && renaming.id === account.id ? (
            <form className="gb-provider-actions" onSubmit={event => {
              event.preventDefault()
              if (renaming.label.trim()) run('saving', () => bridge.rename(provider, renaming.id, renaming.label.trim()))
            }}>
              <input aria-label="Account name" autoFocus maxLength={80} value={renaming.label}
                onChange={event => setRenaming({ id: renaming.id, label: event.target.value })} />
              <button type="submit" className="gb-btn gb-btn-sm">Save</button>
              <button type="button" className="gb-btn gb-btn-sm" onClick={() => setRenaming(null)}>Cancel</button>
            </form>
          ) : (
            <>
              <label className="gb-account-choice">
                <input type="radio" name={`account-${provider}`} checked={active === account.id} disabled={busy !== null}
                  onChange={() => run('saving', () => bridge.select(provider, account.id))} />
                {account.label}
              </label>
              {account.id !== null && (
                <>
                  <button type="button" className="gb-btn gb-btn-sm" disabled={busy !== null}
                    onClick={() => run('signing-in', () => bridge.signIn(provider, account.id!))}>Sign in again</button>
                  <button type="button" className="gb-btn gb-btn-sm" disabled={busy !== null}
                    onClick={() => setRenaming({ id: account.id!, label: account.label })}>Rename</button>
                  <button type="button" className="gb-btn gb-btn-sm" disabled={busy !== null}
                    onClick={() => run('saving', () => bridge.remove(provider, account.id!))}>Remove</button>
                </>
              )}
            </>
          )}
        </div>
      ))}
      <div className="gb-provider-actions">
        {busy === 'signing-in' ? (
          <>
            <span role="status">Finish signing in in your browser…</span>
            <button type="button" className="gb-btn gb-btn-sm" onClick={() => void bridge.cancelSignIn()}>Cancel</button>
          </>
        ) : (
          <button type="button" className="gb-btn gb-btn-sm" disabled={busy !== null || added.length >= MAX_ADDED}
            onClick={() => run('signing-in', () => bridge.add(provider))}>Add account</button>
        )}
        <small className="gb-muted">{added.length + 1} of {MAX_ADDED + 1} · Switching stops replies in progress. Open terminals keep their account.</small>
      </div>
    </fieldset>
  )
}
