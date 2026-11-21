import type { AlphaTabApi, model } from '@coderline/alphatab'
import { store, type TransportState, type SpeedTrainerState } from './store'
import { resolveBeat, activeRange } from './selection'

export function applyTransportToApi(api: AlphaTabApi, t: TransportState): void {
  api.playbackSpeed = t.playbackSpeed
  api.metronomeVolume = t.metronome ? 1 : 0
  api.countInVolume = t.countIn ? 1 : 0
  api.isLooping = t.looping
  applyLoopRangeToApi(api, t.looping ? t.loopRange : null)
}

function applyLoopRangeToApi(
  api: AlphaTabApi,
  loopRange: { fromBar: number; toBar: number } | null,
): void {
  if (!loopRange || !api.score || api.score.masterBars.length === 0) {
    api.playbackRange = null
    return
  }
  const mbs = api.score.masterBars
  const fromIdx = Math.max(0, Math.min(mbs.length - 1, loopRange.fromBar))
  const toIdx = Math.max(fromIdx, Math.min(mbs.length - 1, loopRange.toBar))
  const startMb = mbs[fromIdx]
  const endMb = mbs[toIdx]
  if (!startMb || !endMb) {
    api.playbackRange = null
    return
  }
  const startTick = startMb.start
  const endTick = endMb.start + endMb.calculateDuration()
  if (endTick > startTick) {
    api.playbackRange = { startTick, endTick }
  } else {
    api.playbackRange = null
  }
}

export function setTransport(patch: Partial<TransportState>): void {
  const current = store.getState().transport
  const next: TransportState = { ...current, ...patch }
  store.setState({ transport: next })
  const api = store.getState().api
  if (api) applyTransportToApi(api, next)
}

export function setSpeedTrainer(patch: Partial<SpeedTrainerState>): void {
  const current = store.getState().transport
  const nextTrainer: SpeedTrainerState = { ...current.speedTrainer, ...patch }
  // Enabling Speed Trainer automatically ensures looping is enabled so each pass can increment speed.
  const nextLooping = nextTrainer.enabled ? true : current.looping
  setTransport({ speedTrainer: nextTrainer, looping: nextLooping })
}

/**
 * Compute a loop range from the active beat/range selection (whole measures spanning `[fromBar, toBar]`).
 * Returns null if there's no selection.
 */
export function selectionBarRange(): { fromBar: number; toBar: number } | null {
  const r = activeRange()
  if (!r) return null
  return { fromBar: r.fromBar, toBar: r.toBar }
}

/**
 * Toggle looping. When turning ON: if a selection/range exists, loop those measures (`[fromBar, toBar]`);
 * otherwise loop the whole song (`loopRange: null`). When turning OFF: clears `looping` and `playbackRange`.
 */
export function toggleLoopSelection(): void {
  const { transport } = store.getState()
  if (transport.looping) {
    setTransport({ looping: false, loopRange: null })
  } else {
    const range = selectionBarRange()
    setTransport({ looping: true, loopRange: range })
  }
}

/** Set the loop range explicitly to the current selection's measure(s) and enable looping. */
export function setLoopFromSelection(): void {
  const range = selectionBarRange()
  setTransport({ looping: true, loopRange: range })
}

/** Called when `api.playerFinished` fires (at the end of every song/loop pass). Advances Speed Trainer if enabled. */
export function onLoopPassFinished(): void {
  const { transport } = store.getState()
  const { speedTrainer, looping, playbackSpeed } = transport
  if (!looping || !speedTrainer.enabled) return
  const currentPct = Math.round(playbackSpeed * 100)
  if (currentPct >= speedTrainer.targetPct) return
  const nextPct = Math.min(200, Math.min(speedTrainer.targetPct, currentPct + speedTrainer.stepPct))
  setTransport({ playbackSpeed: nextPct / 100 })
}

export function togglePlayPause(): void {
  const api = store.getState().api
  if (!api || !store.getState().currentFileId) return
  api.playPause()
}

export function seekToBeat(api: AlphaTabApi, beat: model.Beat): void {
  api.tickPosition = beat.absolutePlaybackStart
}

export function seekToSelection(andPlay = false): void {
  const state = store.getState()
  const api = state.api
  const sel = state.selection
  if (!api || !api.score || !sel) return
  const beat = resolveBeat(api.score, sel)
  if (!beat) return
  seekToBeat(api, beat)
  if (andPlay && !state.transport.playing) {
    api.play()
  }
}
