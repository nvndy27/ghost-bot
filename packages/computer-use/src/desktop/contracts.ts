import type { InstalledApp } from './apps.ts'
import type { Act } from './command.ts'
import type { ElementInfo } from './risk.ts'

export type Provider = 'claude' | 'codex' | 'antigravity'

/** `own`: a window of Ghost Bot the bot may not use. `ghost`: its main window, which it may.
 *  `exe` is its program's full path: a window title can be faked, so it never decides a permission. */
export interface AppWindow { hwnd: number; pid: number; exe: string; app: string; title: string; elevated: boolean; own: boolean; ghost?: boolean }
/** On the whole desktop, in the screen's own pixels. */
export interface Box { x: number; y: number; width: number; height: number }
/** `id` names the picture the helper keeps, to check that the place to click still looks the same. `screen` is where the window was. */
export interface Picture { id: number; hwnd: number; width: number; height: number; screen: Box; png: Buffer }

export type HelperErrorCode =
  | 'stale_epoch' | 'user_active' | 'wrong_window' | 'own_window' | 'elevated' | 'changed' | 'window_gone' | 'bad_request' | 'failed'
  /** Stopped after some of it was pressed, for example halfway through a text. */
  | 'partial'
  /** The helper vanished after it took the command: it may or may not have run. */
  | 'uncertain'
export class HelperError extends Error {
  readonly code: HelperErrorCode
  constructor(code: HelperErrorCode, message: string = code) { super(message); this.name = 'HelperError'; this.code = code }
}

export type HelperEvent =
  | { event: 'stopped' }
  /** `own`: over a Ghost Bot window. */
  | { event: 'user_input'; kind: 'move' | 'press'; own: boolean }
  | { event: 'hotkey'; name: 'open' | 'mute'; state: 'down' | 'held' | 'up' }
  | { event: 'locked' }
  | { event: 'exit' }

/** The separate program that captures, clicks and stops. Every act carries the epoch it was decided in. */
export interface DesktopHelper {
  foreground(): Promise<AppWindow | null>
  /** Every app window from front to back, also the minimized ones, without Ghost Bot's bar. */
  windows(): Promise<AppWindow[]>
  focus(hwnd: number): Promise<void>
  /** What the Start menu has. */
  apps(): Promise<InstalledApp[]>
  /** Starts one of those; its window comes later. Bound to the epoch like an act. */
  open(id: string, epoch: number): Promise<void>
  capture(hwnd: number): Promise<Picture>
  /** The control at a picture point, or the focused control without one. */
  inspect(hwnd: number, at?: { x: number; y: number }): Promise<ElementInfo | null>
  act(act: Act, picture: Picture, epoch: number): Promise<void>
  /** Lets it act again after the person used the mouse or keyboard; returns the new epoch. */
  resume(): Promise<number>
  /** Makes every act decided so far invalid, also one that is running, and lets go of its keys. Esc twice still counts. */
  hold(): Promise<void>
  /** The task is over: like hold, and nothing about the person's input is reported any more. */
  halt(): Promise<void>
  onEvent(listener: (event: HelperEvent) => void): () => void
}

export type ModelErrorKind = 'limit' | 'signed-out' | 'tool' | 'failed'
export class ModelError extends Error {
  readonly kind: ModelErrorKind
  constructor(kind: ModelErrorKind, message: string) { super(message); this.name = 'ModelError'; this.kind = kind }
}
/** One open connection that remembers the pictures it was sent. */
export interface PictureChat {
  /** Null: words only, because the app in front is not allowed yet. */
  ask(text: string, png: Buffer | null, signal?: AbortSignal): Promise<string>
  close(): Promise<void>
}
export interface PictureModel {
  provider: Provider
  modelId: string
  label: string
  coords: 'pixel' | 'norm1000'
  /** `look` for a model that finds things but misses too often to click. No permission raises it. */
  most?: GrantLevel
  open(): Promise<PictureChat>
}

/** `look`: the bot sees the app and points. `act`: it also clicks and types. */
export type GrantLevel = 'look' | 'act'
export interface GrantKey { botId: string; exe: string; provider: Provider }
/** In place of a program: every app, except the guarded ones and Ghost Bot itself. */
export const EVERY_APP = '*'
export interface GrantStore {
  find(key: GrantKey): GrantLevel | null
  save(key: GrantKey, app: string, level: GrantLevel): void
}

export type StepOutcome = 'started' | 'done' | 'refused' | 'uncertain'
export interface StepLog {
  /** Written before the act, so a crash leaves `started` behind and never a silent gap. */
  start(summary: string, app: string): string
  finish(id: string, outcome: Exclude<StepOutcome, 'started'>, note?: string): void
}
