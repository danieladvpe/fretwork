import { useEffect, useState } from 'preact/hooks'
import type { model } from '@coderline/alphatab'
import { useStore } from './hooks/useStore'
import { resolveBeat } from '../editor/selection'
import { setSelectedFret } from '../editor/commands'
import { store } from '../editor/store'

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24])
const FRET_COUNT = 24

function midiToName(midi: number): string {
  return NOTE_NAMES[((midi % 12) + 12) % 12]
}

/**
 * Interactive Virtual Fretboard:
 * - Shows all strings of the active track/staff (6-string, 7-string, 4-string bass, etc.) and frets 0..24.
 * - Lights up notes currently sounding during playback (`api.activeBeatsChanged`) OR the selected beat's notes when paused.
 * - Highlights the currently selected string & note in editor focus.
 * - Clicking any (string, fret) cell selects that string and writes the fret into the selected beat via `setSelectedFret`.
 */
export function Fretboard() {
  const api = useStore((s) => s.api)
  const showFretboard = useStore((s) => s.view.showFretboard)
  const selection = useStore((s) => s.selection)
  const selectedString = useStore((s) => s.selectedString)
  const playing = useStore((s) => s.transport.playing)
  const scoreVersion = useStore((s) => s.scoreVersion)
  void scoreVersion

  const [activeNotes, setActiveNotes] = useState<Map<string, number>>(new Map())

  useEffect(() => {
    if (!api) return
    const onActive = (args: { activeBeats: model.Beat[] }) => {
      const trackIdx = store.getState().selection?.trackIndex ?? 0
      const next = new Map<string, number>()
      for (const b of args.activeBeats) {
        if (b.voice.bar.staff.track.index !== trackIdx) continue
        for (const n of b.notes) {
          next.set(`${n.string}:${n.fret}`, n.fret)
        }
      }
      setActiveNotes(next)
    }
    api.activeBeatsChanged.on(onActive)
    return () => {
      api.activeBeatsChanged.off(onActive)
    }
  }, [api])

  if (!showFretboard || !api?.score) return null

  const trackIndex = selection?.trackIndex ?? 0
  const staffIndex = selection?.staffIndex ?? 0
  const staff = api.score.tracks[trackIndex]?.staves[staffIndex]
  if (!staff || staff.tuning.length === 0) return null

  const tuning = staff.tuning // index 0 = top tab line (highest string = string `tuning.length`)
  const stringCount = tuning.length
  const selBeat = selection ? resolveBeat(api.score, selection) : null

  // Notes on the currently selected beat (keyed by stringIndex -> fret)
  const selectedBeatNotes = new Map<number, number>()
  if (selBeat) {
    for (const n of selBeat.notes) {
      selectedBeatNotes.set(n.string, n.fret)
    }
  }

  function onCellClick(stringIndex: number, fret: number) {
    if (!store.getState().selection) return
    store.setState({ selectedString: stringIndex })
    setSelectedFret(fret)
  }

  return (
    <div
      style={{
        borderBottom: '1px solid var(--border-color, #ddd)',
        background: 'var(--bg-panel, #fff)',
        padding: '0.4rem 1rem 0.5rem',
        overflowX: 'auto',
        userSelect: 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-muted, #666)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Virtual Fretboard — {staff.track.name || `Track ${trackIndex + 1}`} (click any fret to enter note on selected beat)
        </span>
      </div>
      <div style={{ display: 'inline-block', minWidth: 780 }}>
        {/* Fret numbers header */}
        <div style={{ display: 'grid', gridTemplateColumns: `46px repeat(${FRET_COUNT + 1}, minmax(28px, 1fr))`, gap: 1, marginBottom: 2 }}>
          <div style={{ fontSize: '0.65rem', color: 'var(--text-faint, #999)', textAlign: 'center' }}>Str</div>
          {Array.from({ length: FRET_COUNT + 1 }, (_, fret) => (
            <div
              key={fret}
              style={{
                fontSize: '0.68rem',
                fontWeight: INLAY_FRETS.has(fret) ? 700 : 400,
                color: INLAY_FRETS.has(fret) ? 'var(--accent, #5a6ee0)' : 'var(--text-faint, #888)',
                textAlign: 'center',
              }}
            >
              {fret}
            </div>
          ))}
        </div>

        {/* Strings: top row = highest string (`stringIndex = stringCount`), bottom row = lowest (`stringIndex = 1`) */}
        {tuning.map((openMidi, idx) => {
          const stringIndex = stringCount - idx
          const isSelectedString = selectedString === stringIndex
          const selFret = selectedBeatNotes.get(stringIndex)
          return (
            <div
              key={stringIndex}
              style={{
                display: 'grid',
                gridTemplateColumns: `46px repeat(${FRET_COUNT + 1}, minmax(28px, 1fr))`,
                gap: 1,
                alignItems: 'center',
                background: isSelectedString ? 'rgba(90, 110, 224, 0.08)' : 'transparent',
                borderRadius: 3,
              }}
            >
              <button
                type="button"
                onClick={() => store.setState({ selectedString: stringIndex })}
                title="Click to select string"
                style={{
                  fontSize: '0.72rem',
                  fontWeight: isSelectedString ? 700 : 500,
                  color: isSelectedString ? 'var(--accent, #5a6ee0)' : 'var(--text-muted, #555)',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                  padding: '2px 4px',
                }}
              >
                {stringIndex}·{midiToName(openMidi)}
              </button>
              {Array.from({ length: FRET_COUNT + 1 }, (_, fret) => {
                const pitchName = midiToName(openMidi + fret)
                const isPlayingHere = playing && activeNotes.has(`${stringIndex}:${fret}`)
                const isBeatNoteHere = selFret === fret
                const isFocusedNote = isSelectedString && isBeatNoteHere

                let bg = fret === 0 ? 'var(--bg-subtle, #f0f0f0)' : 'transparent'
                let color = 'var(--text-faint, #888)'
                let border = '1px solid var(--border-subtle, #e5e5e5)'
                let fontWeight = 400

                if (isPlayingHere) {
                  bg = '#16a34a'
                  color = '#fff'
                  border = '1px solid #15803d'
                  fontWeight = 700
                } else if (isFocusedNote) {
                  bg = 'var(--accent, #5a6ee0)'
                  color = '#fff'
                  border = '1px solid var(--accent, #5a6ee0)'
                  fontWeight = 700
                } else if (isBeatNoteHere) {
                  bg = 'rgba(90, 110, 224, 0.25)'
                  color = 'var(--text-main, #111)'
                  border = '1px solid var(--accent, #5a6ee0)'
                  fontWeight = 600
                }

                return (
                  <button
                    key={fret}
                    type="button"
                    onClick={() => onCellClick(stringIndex, fret)}
                    title={`String ${stringIndex}, Fret ${fret} (${pitchName})`}
                    style={{
                      height: 22,
                      fontSize: '0.68rem',
                      padding: 0,
                      borderRadius: 3,
                      border,
                      borderLeft: fret === 1 ? '3px solid var(--text-muted, #666)' : border,
                      background: bg,
                      color,
                      fontWeight,
                      cursor: selection ? 'pointer' : 'default',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {isPlayingHere || isBeatNoteHere ? `${fret} (${pitchName})` : pitchName}
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
