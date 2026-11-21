import { model } from '@coderline/alphatab'
import type { Command } from '../CommandStack'
import { resolveBeat, type BeatRef } from '../selection'
import { ScoreMutator } from '../ScoreMutator'
import { execute } from '../HistoryRouter'
import { store } from '../store'

/**
 * Ordered, longest → shortest. The `Duration` enum is non-linear (Whole=1, Half=2, Quarter=4,
 * 8th=8, …) so a "step" is an index move in this list, never arithmetic. The supported range stops
 * at 32nd; 64th+ exist in the enum but are out of scope, so the ladder clamps here.
 */
export const DURATION_LADDER: model.Duration[] = [
  model.Duration.Whole,
  model.Duration.Half,
  model.Duration.Quarter,
  model.Duration.Eighth,
  model.Duration.Sixteenth,
  model.Duration.ThirtySecond,
]

/** Set a beat's duration + dots. Tick/beam reflow needs a relayout, so `relayout = 'voice'`. */
export class ChangeDurationCommand implements Command {
  readonly relayout = 'voice' as const
  private priorDuration: model.Duration | null = null
  private priorDots: number | null = null
  private at: BeatRef
  private newDuration: model.Duration
  private newDots: number

  constructor(at: BeatRef, newDuration: model.Duration, newDots: number) {
    this.at = at
    this.newDuration = newDuration
    this.newDots = newDots
  }

  apply(score: model.Score): void {
    const beat = resolveBeat(score, this.at)
    if (!beat) return
    if (this.priorDuration === null) {
      this.priorDuration = beat.duration
      this.priorDots = beat.dots
    }
    new ScoreMutator(score).changeDuration(this.at, this.newDuration, this.newDots)
  }

  undo(score: model.Score): void {
    if (this.priorDuration === null || this.priorDots === null) return
    new ScoreMutator(score).changeDuration(this.at, this.priorDuration, this.priorDots)
  }

  describe(): string {
    return `Set duration ${this.newDuration}${this.newDots ? ' dotted' : ''} on beat ${this.at.beatIndex}`
  }
}

/**
 * Step the selected beat's duration. `dir = -1` shortens (whole→half→…→32nd, the `-` key);
 * `dir = +1` lengthens (the `+`/`=` key). Clamps at both ends. Dots are preserved.
 */
export function stepSelectedDuration(dir: -1 | 1): void {
  const { selection, api } = store.getState()
  if (!selection || !api?.score) return
  const beat = resolveBeat(api.score, selection)
  if (!beat) return
  const i = DURATION_LADDER.indexOf(beat.duration)
  // Shorten = move toward the end of the ladder (index +1); lengthen = toward the start (-1).
  const baseIndex = i === -1 ? DURATION_LADDER.indexOf(model.Duration.Quarter) : i
  const next = baseIndex - dir
  if (next < 0 || next >= DURATION_LADDER.length) return // clamp at whole / 32nd
  if (DURATION_LADDER[next] === beat.duration) return
  execute(new ChangeDurationCommand(selection, DURATION_LADDER[next], beat.dots))
}

/**
 * Set the selected beat's duration to an exact value (the clickable Rhythm picker in the panel,
 * vs. `stepSelectedDuration`'s relative −/+). Dots are preserved. No-op if unchanged.
 */
export function setSelectedDuration(duration: model.Duration): void {
  const { selection, api } = store.getState()
  if (!selection || !api?.score) return
  const beat = resolveBeat(api.score, selection)
  if (!beat) return
  if (beat.duration === duration) return
  execute(new ChangeDurationCommand(selection, duration, beat.dots))
}

/** Toggle the dotted flag (0 ↔ 1) on the selected beat. */
export function toggleSelectedDot(): void {
  const { selection, api } = store.getState()
  if (!selection || !api?.score) return
  const beat = resolveBeat(api.score, selection)
  if (!beat) return
  execute(new ChangeDurationCommand(selection, beat.duration, beat.dots ? 0 : 1))
}

export type TupletOption = {
  label: string
  numerator: number
  denominator: number
}

export const TUPLET_OPTIONS: TupletOption[] = [
  { label: 'None', numerator: -1, denominator: -1 },
  { label: '3 (Triplet)', numerator: 3, denominator: 2 },
  { label: '5 (Quintuplet)', numerator: 5, denominator: 4 },
  { label: '6 (Sextuplet)', numerator: 6, denominator: 4 },
]

/** Set a beat's tuplet ratio (e.g. 3/2 for triplet, -1/-1 for none). */
export class ChangeTupletCommand implements Command {
  readonly relayout = 'voice' as const
  private priorNum: number | null = null
  private priorDenom: number | null = null
  private at: BeatRef
  private newNum: number
  private newDenom: number

  constructor(at: BeatRef, newNum: number, newDenom: number) {
    this.at = at
    this.newNum = newNum
    this.newDenom = newDenom
  }

  apply(score: model.Score): void {
    const beat = resolveBeat(score, this.at)
    if (!beat) return
    if (this.priorNum === null || this.priorDenom === null) {
      this.priorNum = beat.tupletNumerator
      this.priorDenom = beat.tupletDenominator
    }
    new ScoreMutator(score).changeTuplet(this.at, this.newNum, this.newDenom)
  }

  undo(score: model.Score): void {
    if (this.priorNum === null || this.priorDenom === null) return
    new ScoreMutator(score).changeTuplet(this.at, this.priorNum, this.priorDenom)
  }

  describe(): string {
    return this.newNum > 0
      ? `Set tuplet ${this.newNum}:${this.newDenom} on beat ${this.at.beatIndex}`
      : `Clear tuplet on beat ${this.at.beatIndex}`
  }
}

export function setSelectedTuplet(numerator: number, denominator: number): void {
  const { selection, api } = store.getState()
  if (!selection || !api?.score) return
  const beat = resolveBeat(api.score, selection)
  if (!beat) return
  if (beat.tupletNumerator === numerator && beat.tupletDenominator === denominator) return
  execute(new ChangeTupletCommand(selection, numerator, denominator))
}

/** Toggle triplet (3:2 ↔ none) on the selected beat. */
export function toggleSelectedTriplet(): void {
  const { selection, api } = store.getState()
  if (!selection || !api?.score) return
  const beat = resolveBeat(api.score, selection)
  if (!beat) return
  const isTriplet = beat.tupletNumerator === 3 && beat.tupletDenominator === 2
  setSelectedTuplet(isTriplet ? -1 : 3, isTriplet ? -1 : 2)
}
