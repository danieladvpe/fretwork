import type { AlphaTabApi } from '@coderline/alphatab'
import type { BeatRef } from './selection'
import { loadSoundFontPref, type SoundFontId } from '../alphatab/soundfonts'

export type FileMeta = {
  id: string
  name: string
  size: number
  addedAt: number
  lastOpenedAt: number
}

export type SpeedTrainerState = {
  enabled: boolean
  stepPct: number
  targetPct: number
}

export type TransportState = {
  playbackSpeed: number
  metronome: boolean
  countIn: boolean
  playing: boolean
  looping: boolean
  loopRange: { fromBar: number; toBar: number } | null
  speedTrainer: SpeedTrainerState
}

export type TrackUiState = {
  index: number
  name: string
  rendered: boolean
  muted: boolean
  soloed: boolean
  volume: number
  transpose: number
}

export type LayoutModeOption = 'page' | 'horizontal'
export type ThemeOption = 'light' | 'dark'

export type ViewState = {
  zoom: number
  layoutMode: LayoutModeOption
  theme: ThemeOption
  showFretboard: boolean
}

export type StoreState = {
  currentFileId: string | null
  files: FileMeta[]
  error: string | null
  // Non-blocking advisory (yellow), distinct from `error` (red). e.g. an edit that applies in-model but
  // won't survive save/export — currently the non-track-0 key-sig drop.
  warning: string | null
  api: AlphaTabApi | null
  transport: TransportState
  tracks: TrackUiState[]
  view: ViewState
  selection: BeatRef | null
  // the fixed end of a range selection (`selection` is the moving focus). A range is
  // `[anchor, selection]` normalized to ascending order, within ONE track/staff/voice. `null` = no
  // range (single-beat selection). Set by Shift+arrows / Shift+click; cleared by any plain nav.
  anchor: BeatRef | null
  selectedString: number
  soundFont: SoundFontId
  scoreVersion: number
  canUndo: boolean
  canRedo: boolean
}

type Selector<T> = (s: StoreState) => T
type Listener<T> = (v: T) => void
export type Unsubscribe = () => void

type Entry = {
  selector: Selector<unknown>
  fn: Listener<unknown>
  prev: unknown
}

const THEME_STORAGE_KEY = 'fretwork:theme'

function loadThemePref(): ThemeOption {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : null
    if (v === 'dark' || v === 'light') return v
  } catch {
    // ignore storage access issues
  }
  return 'light'
}

export function saveThemePref(theme: ThemeOption): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // ignore
  }
}

export const DEFAULT_TRANSPORT: TransportState = {
  playbackSpeed: 1,
  metronome: false,
  countIn: false,
  playing: false,
  looping: false,
  loopRange: null,
  speedTrainer: {
    enabled: false,
    stepPct: 5,
    targetPct: 100,
  },
}

export const DEFAULT_VIEW: ViewState = {
  zoom: 1,
  layoutMode: 'page',
  theme: loadThemePref(),
  showFretboard: false,
}

const initialState: StoreState = {
  currentFileId: null,
  files: [],
  error: null,
  warning: null,
  api: null,
  transport: DEFAULT_TRANSPORT,
  tracks: [],
  view: DEFAULT_VIEW,
  selection: null,
  anchor: null,
  selectedString: 1,
  soundFont: loadSoundFontPref(),
  scoreVersion: 0,
  canUndo: false,
  canRedo: false,
}

class Store {
  private state: StoreState = initialState
  private entries = new Set<Entry>()

  getState(): StoreState {
    return this.state
  }

  setState(patch: Partial<StoreState>): void {
    this.state = { ...this.state, ...patch }
    for (const e of this.entries) {
      const next = e.selector(this.state)
      if (next !== e.prev) {
        e.prev = next
        e.fn(next)
      }
    }
  }

  subscribe<T>(selector: Selector<T>, fn: Listener<T>): Unsubscribe {
    const entry: Entry = {
      selector: selector as Selector<unknown>,
      fn: fn as Listener<unknown>,
      prev: selector(this.state),
    }
    this.entries.add(entry)
    return () => {
      this.entries.delete(entry)
    }
  }
}

export const store = new Store()
