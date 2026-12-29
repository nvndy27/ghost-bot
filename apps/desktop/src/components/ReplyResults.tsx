import { useState } from 'react'
import { Check, ChevronRight, Copy, Download, Globe } from 'lucide-react'
import type { FileEdit } from '@ghost-bot/shared-types/runtime'
import { asCsv, asTsv, shortUrl, siteOf } from '../state/fileCards.ts'
import { openFileRef } from '../state/fileRef.ts'
import { requestWorkspace } from '../workspace/workspaceEvents.ts'
import { ICON_SIZE, ICON_STROKE } from './IconButton.tsx'

/** Copy, always there. It says so when it worked, and when it did not. */
export function CopyButton({ text, label = 'Copy' }: { text: string | (() => Promise<string>); label?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const Icon = state === 'copied' ? Check : Copy
  const say = (next: 'copied' | 'failed') => { setState(next); setTimeout(() => setState('idle'), 2000) }
  return <button type="button" className="gb-md-copy" onClick={() => void Promise.resolve(typeof text === 'string' ? text : text()).then(all => navigator.clipboard.writeText(all)).then(() => say('copied'), () => say('failed'))}>
    <Icon size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />{state === 'copied' ? 'Copied' : state === 'failed' ? 'Not copied' : label}</button>
}

export function TableTools({ rows }: { rows: string[][] }) {
  const count = rows.length - 1
  return <div className="gb-md-bar"><span>{count} {count === 1 ? 'row' : 'rows'}</span>
    <CopyButton text={asTsv(rows)} />
    <button type="button" className="gb-md-copy" onClick={() => {
      const url = URL.createObjectURL(new Blob([asCsv(rows)], { type: 'text/csv' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'table.csv'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    }}><Download size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />Save CSV</button>
  </div>
}

export interface WebLink { url: string; label: string }
const titleOf = ({ url, label }: WebLink) => label === url ? siteOf(url) : label

/** A page the reply is about. Nothing is fetched for it: the title is the bot's own words. */
export function LinkCard({ link }: { link: WebLink }) {
  return <div className="gb-link-card">
    <span className="gb-link-mark" aria-hidden="true"><Globe size={ICON_SIZE.md} strokeWidth={ICON_STROKE} /></span>
    <span className="gb-link-words"><strong>{titleOf(link)}</strong><small title={link.url}>{shortUrl(link.url).replace(/^https?:\/\//, '').replace(/\/$/, '')}</small></span>
    <a className="gb-result-button" href={link.url} target="_blank" rel="noreferrer noopener" aria-label={`Open ${titleOf(link)}`}>Open</a>
  </div>
}

/** A list that is only links: where the answer comes from, or pages to read. */
export function LinkRows({ links }: { links: WebLink[] }) {
  return <ul className="gb-result-rows">{links.map((link, index) => <li key={index}>
    <a className="gb-result-row" href={link.url} target="_blank" rel="noreferrer noopener" title={link.url}>
      <span className="gb-link-mark" aria-hidden="true">{siteOf(link.url)[0]?.toUpperCase()}</span>
      <span><strong>{titleOf(link)}</strong><small>{siteOf(link.url)}</small></span>
      <ChevronRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
    </a></li>)}</ul>
}

/** The files the bot edited in this reply. */
export function EditedFiles({ files }: { files: FileEdit[] }) {
  const [all, setAll] = useState(false)
  const shown = all || files.length <= 5 ? files : files.slice(0, 4)
  return <section className="gb-edited" aria-label="Files changed">
    <header><strong>{files.length} {files.length === 1 ? 'file' : 'files'} changed</strong>
      <button type="button" className="gb-result-button" onClick={() => requestWorkspace({ kind: 'inspector', tab: 'Changes' })}>Review changes</button></header>
    <ul>{shown.map(({ path, added, removed, deleted }) => {
      const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
      return <li key={path}><button type="button" title={path} disabled={deleted} onClick={() => openFileRef({ path })}><strong>{path.slice(at + 1)}</strong><small>{path.slice(0, Math.max(at, 0)).split(/[\\/]/).filter(Boolean).slice(-2).join('/')}</small>
        {deleted ? <span className="gb-edited-count">Deleted</span> : added !== undefined && removed !== undefined && <span className="gb-edited-count" role="img" aria-label={`${added} ${added === 1 ? 'line' : 'lines'} added, ${removed} removed`}>
          {added > 0 && <ins>+{added}</ins>}{removed > 0 && <del>−{removed}</del>}</span>}</button></li>
    })}</ul>
    {shown.length < files.length && <button type="button" className="gb-edited-more" onClick={() => setAll(true)}>Show {files.length - shown.length} more</button>}
  </section>
}
