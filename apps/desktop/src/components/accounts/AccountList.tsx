import { useState } from 'react'
import { LogIn, Pencil, Plus, Trash2 } from 'lucide-react'
import { ICON_SIZE, IconButton } from '../IconButton.tsx'
import { errorText } from '../../state/userText.ts'
import type { AccountIdentitiesDto, AccountProviderDto, AccountsStateDto } from '@ghost-bot/shared-types/ipc'

const MAX_ADDED = 4
export const USUAL_LABEL = 'This computer’s sign-in'

/** The sign-ins of one provider. The chosen one is used by chats, terminals and usage started from then on. */
export function AccountList({ provider, state, identities, onState, onError }: {
  provider: AccountProviderDto
  state: AccountsStateDto | null
  /** Who each sign-in is, as its CLI reports it; the usual sign-in is under `usual`. */
  identities: AccountIdentitiesDto
  onState: (next: AccountsStateDto) => void
  onError: (msg: string | null) => void
}) {
  const bridge = window.ghostBot?.accounts
  const [busy, setBusy] = useState<'signing-in' | 'saving' | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null)

  if (!bridge || !state) return null
  const { active, added } = state[provider]

  const run = (kind: 'signing-in' | 'saving', action: () => Promise<AccountsStateDto>) => {
    setBusy(kind)
    onError(null)
    void action()
      .then(next => { setRenaming(null); onState(next) })
      .catch((error: unknown) => { if (!errorText(error, '').endsWith('Sign-in cancelled.')) onError(errorText(error, 'Could not change the account.')) })
      .finally(() => setBusy(null))
  }

  return (
    <fieldset className="gb-account-list" disabled={busy === 'saving'} data-testid={`${provider}-accounts`}>
      <legend className="gb-visually-hidden">Account in use</legend>
      {[{ id: null, label: USUAL_LABEL }, ...added].map(account => {
        const identity = identities[account.id ?? 'usual']
        const detail = identity?.replace(`${account.label} · `, '')
        return (
          <div className="gb-account" key={account.id ?? 'usual'}>
            {renaming && renaming.id === account.id ? (
              <form className="gb-provider-actions" onSubmit={event => {
                event.preventDefault()
                if (renaming.label.trim()) run('saving', () => bridge.rename(provider, renaming.id, renaming.label.trim()))
              }}>
                <input aria-label="Account name" autoFocus maxLength={80} value={renaming.label}
                  onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenaming(null) } }}
                  onChange={event => setRenaming({ id: renaming.id, label: event.target.value })} />
                <button type="submit" className="gb-btn gb-btn-sm">Save</button>
                <button type="button" className="gb-btn gb-btn-sm" onClick={() => setRenaming(null)}>Cancel</button>
              </form>
            ) : (
              <>
                <label className="gb-account-choice">
                  <input type="radio" name={`account-${provider}`} checked={active === account.id} disabled={busy !== null}
                    onChange={() => run('saving', () => bridge.select(provider, account.id))} />
                  <span>
                    {account.label}
                    {detail && detail !== account.label && <small className="gb-muted gb-account-detail">{detail}</small>}
                  </span>
                </label>
                {account.id !== null && (
                  <>
                    <IconButton label={`Sign in again ${account.label}`} title="Sign in again" disabled={busy !== null}
                      onClick={() => run('signing-in', () => bridge.signIn(provider, account.id!))}><LogIn size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
                    <IconButton label={`Rename ${account.label}`} title="Rename" disabled={busy !== null}
                      onClick={() => setRenaming({ id: account.id!, label: account.label })}><Pencil size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
                    <IconButton label={`Remove ${account.label}`} title="Remove" disabled={busy !== null}
                      onClick={() => run('saving', () => bridge.remove(provider, account.id!))}><Trash2 size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
                  </>
                )}
              </>
            )}
          </div>
        )
      })}
      <div className="gb-provider-actions">
        {busy === 'signing-in' ? (
          <>
            <span role="status">Finish signing in in your browser…</span>
            <button type="button" className="gb-btn gb-btn-sm" onClick={() => void bridge.cancelSignIn()}>Cancel</button>
          </>
        ) : (
          <button type="button" className="gb-btn gb-btn-sm" disabled={busy !== null || added.length >= MAX_ADDED}
            onClick={() => run('signing-in', () => bridge.add(provider))}><Plus size={16} aria-hidden="true" />Add account</button>
        )}
        <small className="gb-muted">{added.length + 1} of {MAX_ADDED + 1}</small>
      </div>
      <p className="gb-set-note">Switching stops replies in progress. Open terminals keep their account.</p>
    </fieldset>
  )
}
