import { useEffect, useRef, useState } from 'react'
import { Terminal, type ITerminalOptions } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import type { WorkspaceTerminalBridge, LeaseKey, TerminalFrame } from '@ghost-bot/shared-types/terminal-fixture'
import '@xterm/xterm/css/xterm.css'

export const terminalThemes = { dark: { background: '#1a1a1d', foreground: '#e4e4e4', cursor: '#dedede', selectionBackground: '#46546a' },
light: { background: '#f7f7f4', foreground: '#272727', cursor: '#333', selectionBackground: '#b8cbdf',
  black: '#333', brightBlack: '#555', red: '#9d3939', green: '#396c38', yellow: '#875a19', blue: '#315e95',
  magenta: '#7a4191', cyan: '#27666b', white: '#555', brightWhite: '#272727',
  brightRed: '#a04242', brightGreen: '#47713c', brightYellow: '#835817', brightBlue: '#385f9a',
  brightMagenta: '#7b4890', brightCyan: '#267482' } }

type Appearance = Pick<ITerminalOptions, 'fontSize' | 'cursorStyle' | 'theme'>

export function useTerminalSurface(bridge: WorkspaceTerminalBridge, id: string, interactive: boolean, options: Appearance) {
  const host = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal>(undefined)
  const resizeRef = useRef<() => void>(undefined)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const interactiveRef = useRef(interactive)
  interactiveRef.current = interactive
  const [attachment, setAttachment] = useState('Attaching')
  const [inputStatus, setInputStatus] = useState('')
  useEffect(() => {
    if (!host.current) return
    const terminal = new Terminal({
      fontFamily: '"JetBrainsMono Nerd Font", "JetBrains Mono", monospace',
      fontWeight: '400', lineHeight: 1.15, letterSpacing: 0,
      scrollback: 1000, allowProposedApi: false, ...optionsRef.current,
    })
    terminalRef.current = terminal
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(host.current)
    // Ctrl+C belongs to the program, so copying uses Ctrl+Shift+C. xterm answers the copy event with its selection.
    terminal.attachCustomKeyEventHandler(event => {
      if (!event.ctrlKey || !event.shiftKey || event.code !== 'KeyC') return true
      event.preventDefault()
      if (event.type === 'keydown' && terminal.hasSelection()) document.execCommand('copy')
      return false
    })
    let active = true
    let key: LeaseKey | undefined
    let nextSeq = 1
    let ack = 0
    let acking = false
    let replayGap = false
    const waiting: TerminalFrame[] = []
    const flushAck = async () => {
      if (!active || !key || acking || !ack) return
      const seq = ack
      ack = 0
      acking = true
      try { await bridge.ack(key, seq) } catch { if (active) setAttachment('Attachment ended') }
      finally { acking = false; void flushAck() }
    }
    const resize = () => {
      if (!active || !key || !interactiveRef.current || !host.current?.clientWidth || !host.current.clientHeight) return
      const suggested = fit.proposeDimensions()
      if (!suggested) return
      const size = { cols: Math.max(2, Math.min(300, suggested.cols)), rows: Math.max(2, Math.min(120, suggested.rows)) }
      if (terminal.cols !== size.cols || terminal.rows !== size.rows) void bridge.resize(key, size).catch(() => undefined)
    }
    resizeRef.current = resize
    const handle = (frame: TerminalFrame) => {
      if (!active || !key || frame.lease !== key.lease || replayGap) return
      if (frame.seq !== nextSeq++) {
        setAttachment('Replay gap')
        replayGap = true
        void bridge.detach(key).catch(() => undefined)
        return
      }
      const committed = () => { ack = Math.max(ack, frame.seq); void flushAck() }
      if (frame.kind === 'data') terminal.write(frame.bytes, committed)
      else {
        // xterm write callbacks provide the ordering barrier for size and exit controls.
        terminal.write('', () => {
          if (!active) return
          if (frame.kind === 'size') terminal.resize(frame.size.cols, frame.size.rows)
          else setAttachment('Exited')
          committed()
        })
      }
    }
    const releaseFrames = bridge.frames(frame => {
      if (!active || frame.session !== id) return
      if (key) handle(frame)
      else if (waiting.length < 128) waiting.push(frame)
      else replayGap = true
    })
    const releaseNotices = bridge.notices(notice => {
      if (notice.session !== id || key?.lease !== notice.lease) return
      setAttachment(notice.kind === 'gap' ? 'Replay gap' : 'Detached')
      const current = key
      key = undefined
      void bridge.detach(current).catch(() => undefined)
    })
    let inputBytes = 0
    let inputTail = Promise.resolve()
    const keyboard = terminal.onData(text => {
      if (!key || !interactiveRef.current || !host.current?.contains(document.activeElement)) return
      const owned = key
      const bytes = new TextEncoder().encode(text).length
      if (inputBytes + bytes > 1_048_576) {
        setInputStatus('Input buffer full')
        return
      }
      inputBytes += bytes
      inputTail = inputTail.then(async () => {
        // A long paste goes in slices; a full queue means the program is still reading the previous ones.
        for (let start = 0; start < text.length && active && key === owned;) {
          let end = Math.min(text.length, start + 2048)
          if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--
          for (let attempt = 0; ; attempt++) {
            try { await bridge.input(owned, text.slice(start, end)); break }
            catch (error) {
              if (attempt >= 100 || text.length <= 2048) throw error
              await new Promise(done => setTimeout(done, 20))
            }
          }
          start = end
        }
      }).catch(() => {
        if (active) setInputStatus('Terminal input was rejected')
      }).finally(() => { inputBytes -= bytes })
    })
    const observer = new ResizeObserver(resize)
    observer.observe(host.current)
    void bridge.attach(id).then(({ lease, gap }) => {
      if (!active) { void bridge.detach({ session: id, lease }).catch(() => undefined); return }
      if (gap || replayGap) {
        setAttachment('Replay unavailable')
        void bridge.detach({ session: id, lease }).catch(() => undefined)
        return
      }
      key = { session: id, lease }
      setAttachment('Attached')
      if (host.current?.contains(document.activeElement)) terminal.focus()
      waiting.splice(0).forEach(handle)
      resize()
    }).catch(() => { if (active) setAttachment('Attachment unavailable') })
    return () => {
      active = false
      resizeRef.current = undefined
      terminalRef.current = undefined
      observer.disconnect()
      keyboard.dispose()
      releaseFrames()
      releaseNotices()
      if (key) void bridge.detach(key).catch(() => undefined)
      terminal.dispose()
    }
  }, [bridge, id])


  useEffect(() => {
    const terminal = terminalRef.current
    if (terminal) terminal.options = { fontSize: options.fontSize, cursorStyle: options.cursorStyle, theme: options.theme }
    if (interactive) resizeRef.current?.()
  }, [interactive, options.fontSize, options.cursorStyle, options.theme])

  return { host, attachment, inputStatus, terminal: terminalRef }
}
