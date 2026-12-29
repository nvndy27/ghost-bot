import { Check } from 'lucide-react'
import type { DesktopCatalog, DesktopModelRef, DesktopProvider } from '@ghost-bot/shared-types/desktop-control'
import { PROVIDER_IDS, PROVIDERS } from '../state/desktopSession.ts'
import { formatModelDisplayName } from '../state/modelDisplayName.ts'
import { errorText } from '../state/userText.ts'
import { ICON_SIZE } from './IconButton.tsx'
import { ProviderMark } from './ModelPicker.tsx'

export type Catalogs = Partial<Record<DesktopProvider, DesktopCatalog>>
/** Asks every provider for its models; each is shown when it answers. */
export function readCatalogs(read: (provider: DesktopProvider) => Promise<DesktopCatalog>, take: (provider: DesktopProvider, catalog: DesktopCatalog) => void): void {
  for (const provider of PROVIDER_IDS) void read(provider).catch((error: unknown) => ({ ready: false, detail: errorText(error, 'It does not answer.'), models: [] })).then(catalog => take(provider, catalog))
}
export const modelName = (catalogs: Catalogs, { provider, modelId }: DesktopModelRef): string =>
  catalogs[provider]?.models.find(each => each.id === modelId)?.label ?? formatModelDisplayName(modelId)

/** The model menu of the windows that float over the other apps: the providers, and the models of one of them. */
export function ProviderModels({ catalogs, viewing, onView, model, allowed = () => true, onPick }: {
  catalogs: Catalogs; viewing: DesktopProvider; onView: (provider: DesktopProvider) => void
  model: DesktopModelRef | null; allowed?: (model: DesktopModelRef) => boolean; onPick: (model: DesktopModelRef) => void
}) {
  const catalog = catalogs[viewing]
  const listed = catalog?.models.map(each => ({ provider: viewing, modelId: each.id })) ?? []
  // One the provider does not list any more still works, and is named.
  if (catalog && model?.provider === viewing && !listed.some(each => each.modelId === model.modelId)) listed.unshift(model)
  return <div className="gb-menu gb-computer-menu gb-computer-models" role="dialog" aria-label="Choose a model">
    <div className="gb-model-col gb-model-col--providers" role="listbox" aria-label="Provider">
      {PROVIDER_IDS.map(id => <button key={id} type="button" role="option" aria-selected={id === viewing} className="gb-list-row gb-model-provider" onClick={() => onView(id)}>
        <span className="gb-model-tile"><ProviderMark runtimeId={PROVIDERS[id].runtimeId} /></span><span className="gb-grow"><span>{PROVIDERS[id].plan}</span><small>{PROVIDERS[id].tool}</small></span></button>)}</div>
    <div className="gb-model-col">
      {!catalog ? <p className="gb-model-empty" role="status">Reading the models…</p> : !catalog.ready ? <p className="gb-model-empty">{catalog.detail || 'Not connected.'}</p>
        : <div className="gb-model-list" role="listbox" aria-label="Model">{listed.map(each => { const on = model?.provider === viewing && model.modelId === each.modelId, can = allowed(each)
          return <button key={each.modelId} type="button" role="option" aria-selected={on} className="gb-list-row" disabled={!can} title={can ? undefined : 'Not checked for Computer use yet'} onClick={() => onPick(each)}>
            <span className="gb-grow">{modelName(catalogs, each)}</span>{!can && <small>Not checked yet</small>}{on && <Check size={ICON_SIZE.sm} aria-hidden="true" />}</button> })}</div>}</div></div>
}
