import { describe, it, expect, beforeEach } from 'vitest'
import type { AlphaTabApi } from '@coderline/alphatab'
import { ChangeStringCommand, moveSelectedNote } from '../../../src/editor/commands'
import { clearHistory } from '../../../src/editor/HistoryRouter'
import { store } from '../../../src/editor/store'
import { scoreSnapshot } from '../../../src/editor/snapshot'
import { resolveNote } from '../../../src/editor/ScoreMutator'
import { resolveBeat } from '../../../src/editor/selection'
import type { BeatRef } from '../../../src/editor/selection'
import { makeMinimalScore } from '../../fixtures/makeMinimalScore'

const beat0: BeatRef = { trackIndex: 0, staffIndex: 0, voiceIndex: 0, barIndex: 0, beatIndex: 0 }

describe('ChangeStringCommand', () => {
  it('moves a note to a free string, preserving fret, and undo restores it', () => {
    // 3 strings, 1 note per string → no free string. Use a beat with a gap instead.
    const score = makeMinimalScore({ strings: 6 })
    const beat = resolveBeat(score, beat0)!
    // Vacate string 4 so it's a valid move target.
    beat.removeNote(beat.getNoteOnString(4)!)
    const original = scoreSnapshot(score)
    const fret = resolveNote(score, beat0, 3)!.fret

    const cmd = new ChangeStringCommand(beat0, 3, 4)
    cmd.apply(score)

    expect(resolveNote(score, beat0, 3)).toBeNull()
    expect(resolveNote(score, beat0, 4)!.fret).toBe(fret)
    // noteStringLookup must be consistent: getNoteOnString reads it.
    expect(beat.getNoteOnString(4)).not.toBeNull()
    expect(beat.getNoteOnString(3)).toBeNull()

    cmd.undo(score)
    expect(scoreSnapshot(score)).toEqual(original)
    expect(beat.getNoteOnString(3)).not.toBeNull()
    expect(beat.getNoteOnString(4)).toBeNull()
  })

  it('is a no-op when the target string is occupied', () => {
    const score = makeMinimalScore({ strings: 6 }) // every string occupied
    const original = scoreSnapshot(score)
    const cmd = new ChangeStringCommand(beat0, 3, 4) // 4 is occupied
    cmd.apply(score)
    expect(scoreSnapshot(score)).toEqual(original) // nothing moved
    cmd.undo(score) // must also no-op (moved === false)
    expect(scoreSnapshot(score)).toEqual(original)
  })

  it('is a no-op when there is no note on the source string', () => {
    const score = makeMinimalScore({ strings: 6 })
    const beat = resolveBeat(score, beat0)!
    beat.removeNote(beat.getNoteOnString(2)!) // string 2 empty
    const original = scoreSnapshot(score)
    const cmd = new ChangeStringCommand(beat0, 2, 1) // nothing on 2 (and 1 occupied anyway)
    cmd.apply(score)
    cmd.undo(score)
    expect(scoreSnapshot(score)).toEqual(original)
  })

  it('preserves pitch across strings when preservePitch=true (Shift+Alt+↑/↓) and restores original fret on undo', () => {
    clearHistory()
    const score = makeMinimalScore({ strings: 6 })
    const beat = resolveBeat(score, beat0)!
    // Standard tuning: string 1 (low E = 40), string 2 (A = 45). Vacate string 2.
    beat.removeNote(beat.getNoteOnString(2)!)
    resolveNote(score, beat0, 1)!.fret = 7 // B2 (40 + 7 = 47) → on string 2 (A2=45) must land on fret 2
    const original = scoreSnapshot(score)

    store.setState({
      api: { score, render() {} } as unknown as AlphaTabApi,
      selection: beat0,
      selectedString: 1,
      canUndo: false,
      canRedo: false,
    })

    moveSelectedNote(-1, true) // move up to string 2 preserving pitch
    expect(store.getState().selectedString).toBe(2)
    expect(resolveNote(score, beat0, 1)).toBeNull()
    expect(resolveNote(score, beat0, 2)!.fret).toBe(2)

    // Direct command round-trip test with newFret
    const score2 = makeMinimalScore({ strings: 6 })
    resolveBeat(score2, beat0)!.removeNote(resolveBeat(score2, beat0)!.getNoteOnString(2)!)
    resolveNote(score2, beat0, 1)!.fret = 7
    const orig2 = scoreSnapshot(score2)
    const cmd = new ChangeStringCommand(beat0, 1, 2, 2)
    cmd.apply(score2)
    expect(resolveNote(score2, beat0, 2)!.fret).toBe(2)
    cmd.undo(score2)
    expect(scoreSnapshot(score2)).toEqual(orig2)
    expect(original).toBeDefined()
  })
})
