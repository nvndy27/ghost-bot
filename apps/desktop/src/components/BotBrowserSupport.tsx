import { useEffect, useState } from 'react'
import type { z } from 'zod'
import type { ComputerUseCapabilitiesDtoSchema } from '@ghost-bot/shared-types/ipc'

type Capabilities = z.infer<typeof ComputerUseCapabilitiesDtoSchema>
type Support = { state: 'Available' | 'Unavailable' | ''; found?: Capabilities }

/** Asked only while its page is open: the check starts a browser process. */
export function useBotBrowserSupport(wanted: boolean): Support {
  const [support, setSupport] = useState<Support>({ state: '' })
  useEffect(() => {
    if (!wanted) return
    let current = true
    void window.ghostBot?.getComputerUseCapabilities?.().then(found => { if (current) setSupport({ state: found.browser.sandboxed && found.browser.executablePath ? 'Available' : 'Unavailable', found }) },
      () => { if (current) setSupport({ state: 'Unavailable' }) })
    return () => { current = false }
  }, [wanted])
  return support
}

export function BotBrowserSupport({ support: { found }, open }: { support: Support; open: boolean }) {
  return <details className="gb-set-details" open={open}><summary>What this computer supports</summary>
    {found ? <>
      <p>Browser: {found.browser.executablePath ?? 'none found'}. {!found.browser.executablePath ? '' : found.browser.sandboxed ? 'Runs in its own sandbox, with a profile that is thrown away.' : 'The sandbox does not work here, so it cannot start.'}</p>
      <p>Only the sites you allow can be opened.</p>
      <p>Bots do not drive the browser by themselves yet: you choose and allow each action. Using your own apps is separate: the Computer tab.</p>
    </> : <p>Not known yet.</p>}</details>
}
