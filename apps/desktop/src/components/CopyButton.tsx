import { useEffect, useRef, useState } from 'react'

/** A Copy button that says Copied for two seconds, or why it could not copy. */
export function CopyButton({ text, label = 'Copy', className = 'gb-btn gb-btn-sm' }: { text: string; label?: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => {
    clearTimeout(timer.current)
    void navigator.clipboard.writeText(text).then(() => setState('copied'), () => setState('failed'))
    timer.current = setTimeout(() => setState('idle'), 2000)
  }
  return <button type="button" className={className} onClick={copy} aria-live="polite">
    {state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : label}
  </button>
}
