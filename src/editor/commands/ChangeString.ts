import type { model } from '@coderline/alphatab'
import type { Command } from '../CommandStack'
import { resolveBeat, type BeatRef } from '../selection'
import { ScoreMutator, resolveNote } from '../ScoreMutator'
import { execute } from '../HistoryRouter'
import { store } from '../store'
import { MAX_FRET } from './ChangeFret'

/**
 * Move a note to an adjacent string, optionally updating its fret (e.g. for pitch-preserving
 * transposition across strings). Distinct from `↑`/`↓` which move the *selection*; this moves the
 * *note*. Mutates `note.string` (and optionally `note.fret`) in place AND fixes the beat's
 * `noteStringLookup` (via `ScoreMutator.changeString`). No-op if the source has no note or the
 * target string is occupied — recorded in `moved` so undo only reverses an edit that happened.
 */
export class ChangeStringCommand implements Command {
  private moved = false
  private priorFret: number | null = null
  private at: BeatRef
  private fromString: number
  private toString: number
  private newFret?: number

  constructor(at: BeatRef, fromString: number, toString: number, newFret?: number) {
    this.at = at
    this.fromString = fromString
    this.toString = toString
    this.newFret = newFret
  }

  apply(score: model.Score): void {
    const mut = new ScoreMutator(score)
    const note = resolveNote(score, this.at, this.fromString)
    if (note && this.priorFret === null) {
      this.priorFret = note.fret
    }
    this.moved = mut.changeString(this.at, this.fromString, this.toString)
    if (this.moved && this.newFret !== undefined) {
      mut.changeFret(this.at, this.toString, this.newFret)
    }
  }

  undo(score: model.Score): void {
    if (!this.moved) return
    const mut = new ScoreMutator(score)
    // The note now lives on toString and fromString is free again — move it straight back.
    mut.changeString(this.at, this.toString, this.fromString)
    if (this.newFret !== undefined && this.priorFret !== null) {
      mut.changeFret(this.at, this.fromString, this.priorFret)
    }
  }

  describe(): string {
    return `Move note from string ${this.fromString} to ${this.toString}`
  }
}

/**
 * Dispatch a note move from the current selection. `dy` matches `moveString`'s convention:
 * `-1` (Alt+↑) → visually up → higher string index; `+1` (Alt+↓) → lower.
 * When `preservePitch` is true (Shift+Alt+↑/↓), computes the equivalent fret on the target string
 * from `staff.tuning` so the sounding MIDI pitch stays identical; no-ops if the required fret falls
 * outside `0..MAX_FRET`.
 */
export function moveSelectedNote(dy: -1 | 1, preservePitch = false): void {
  const { selection, selectedString, api } = store.getState()
  if (!selection || !api?.score) return
  const staff = api.score.tracks[selection.trackIndex]?.staves[selection.staffIndex]
  if (!staff) return
  const count = staff.tuning.length
  const target = selectedString + -dy
  if (target < 1 || target > count) return // off the fretboard
  const note = resolveNote(api.score, selection, selectedString)
  if (!note) return // nothing to move
  const beat = resolveBeat(api.score, selection)
  if (beat?.getNoteOnString(target)) return // occupied → no-op

  let newFret: number | undefined
  if (preservePitch) {
    // staff.tuning is ordered top-line-first (index 0 = highest string = string `count`).
    const fromOpen = staff.tuning[count - selectedString]
    const toOpen = staff.tuning[count - target]
    if (fromOpen == null || toOpen == null) return
    const pitchMidi = fromOpen + note.fret
    const candidateFret = pitchMidi - toOpen
    if (candidateFret < 0 || candidateFret > MAX_FRET) return // unplayable on target string
    newFret = candidateFret
  }

  execute(new ChangeStringCommand(selection, selectedString, target, newFret))
  store.setState({ selectedString: target })
}
