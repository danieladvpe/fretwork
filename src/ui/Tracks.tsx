import { useStore } from './hooks/useStore'
import {
  setTrackRendered,
  setTrackMuted,
  setTrackSoloed,
  setTrackVolume,
  setTrackTranspose,
} from '../editor/tracks'
import type { TrackUiState } from '../editor/store'

export function Tracks() {
  const tracks = useStore((s) => s.tracks)
  const currentFileId = useStore((s) => s.currentFileId)

  if (!currentFileId || tracks.length === 0) return null

  const renderedCount = tracks.filter((t) => t.rendered).length

  return (
    <section style={{ marginTop: '1rem' }}>
      <div style={{ fontSize: '0.85rem', marginBottom: '0.4rem' }}>
        <strong>Tracks</strong>
      </div>
      <div
        style={{
          display: 'flex',
          gap: '0.4rem',
          fontSize: '0.65rem',
          color: 'var(--text-faint, #888)',
          padding: '0 0 0.25rem 0',
          borderBottom: '1px solid var(--border-subtle, #eee)',
        }}
      >
        <abbr style={headerAbbrStyle} title="Render — show this track in the score">
          R
        </abbr>
        <abbr style={headerAbbrStyle} title="Mute — silence this track during playback">
          M
        </abbr>
        <abbr style={headerAbbrStyle} title="Solo — silence every track except the ones soloed">
          S
        </abbr>
        <span style={{ flex: 1 }}>Track / Mix / Transpose</span>
      </div>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {tracks.map((t) => (
          <TrackRow key={t.index} t={t} canUnrender={renderedCount > 1} />
        ))}
      </ul>
    </section>
  )
}

function TrackRow({ t, canUnrender }: { t: TrackUiState; canUnrender: boolean }) {
  const volPct = Math.round((t.volume ?? 1) * 100)
  const transpose = t.transpose ?? 0
  return (
    <li
      style={{
        padding: '0.35rem 0',
        borderBottom: '1px solid var(--border-subtle, #f2f2f2)',
        fontSize: '0.8rem',
      }}
    >
      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
        <input
          type="checkbox"
          checked={t.rendered}
          disabled={t.rendered && !canUnrender}
          onChange={(e) => setTrackRendered(t.index, (e.currentTarget as HTMLInputElement).checked)}
          style={{ width: 18, height: 18, margin: 0 }}
          title="Render this track in the score"
        />
        <input
          type="checkbox"
          checked={t.muted}
          onChange={(e) => setTrackMuted(t.index, (e.currentTarget as HTMLInputElement).checked)}
          style={{ width: 18, height: 18, margin: 0 }}
          title="Mute this track"
        />
        <input
          type="checkbox"
          checked={t.soloed}
          onChange={(e) => setTrackSoloed(t.index, (e.currentTarget as HTMLInputElement).checked)}
          style={{ width: 18, height: 18, margin: 0 }}
          title="Solo this track"
        />
        <span
          style={{
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontWeight: 500,
          }}
          title={t.name}
        >
          {t.name}
        </span>
      </div>
      <div
        style={{
          display: 'flex',
          gap: '0.4rem',
          alignItems: 'center',
          marginTop: 4,
          paddingLeft: 4,
          fontSize: '0.7rem',
          color: 'var(--text-muted, #666)',
        }}
      >
        <span title="Track playback volume">Vol</span>
        <input
          type="range"
          min={0}
          max={1.5}
          step={0.05}
          value={t.volume ?? 1}
          onInput={(e) => setTrackVolume(t.index, parseFloat((e.currentTarget as HTMLInputElement).value))}
          style={{ flex: 1, minWidth: 50 }}
          title={`Volume: ${volPct}%`}
        />
        <span style={{ minWidth: '3.5ch', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
          {volPct}%
        </span>
        <span title="Pitch transpose in semitones (playback)">Pitch</span>
        <select
          value={transpose}
          onChange={(e) =>
            setTrackTranspose(t.index, Number((e.currentTarget as HTMLSelectElement).value))
          }
          style={{ fontSize: '0.7rem', padding: '0 2px', borderRadius: 3 }}
          title="Transpose track playback in semitones"
        >
          {Array.from({ length: 25 }, (_, i) => i - 12).map((semi) => (
            <option key={semi} value={semi}>
              {semi > 0 ? `+${semi}` : `${semi}`} st
            </option>
          ))}
        </select>
      </div>
    </li>
  )
}

const headerAbbrStyle = {
  width: 18,
  display: 'inline-block',
  textAlign: 'center' as const,
  cursor: 'help',
  textDecoration: 'underline dotted',
}
