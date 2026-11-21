import type { JSX } from 'preact'
import { useStore } from './hooks/useStore'
import {
  setTransport,
  setSpeedTrainer,
  toggleLoopSelection,
  setLoopFromSelection,
} from '../editor/transport'
import { setZoom, setLayoutMode, toggleTheme, toggleFretboard } from '../editor/view'
import { setSoundFont } from '../editor/soundfont'
import { SOUND_FONTS, type SoundFontId } from '../alphatab/soundfonts'
import type { LayoutModeOption } from '../editor/store'

export function Transport() {
  const api = useStore((s) => s.api)
  const currentFileId = useStore((s) => s.currentFileId)
  const transport = useStore((s) => s.transport)
  const view = useStore((s) => s.view)
  const soundFont = useStore((s) => s.soundFont)
  const selection = useStore((s) => s.selection)
  const enabled = !!api && !!currentFileId

  function onSpeed(ev: JSX.TargetedEvent<HTMLInputElement, Event>) {
    setTransport({ playbackSpeed: parseFloat(ev.currentTarget.value) })
  }

  function onZoom(ev: JSX.TargetedEvent<HTMLInputElement, Event>) {
    setZoom(parseFloat(ev.currentTarget.value))
  }

  const speedPct = Math.round(transport.playbackSpeed * 100)
  const zoomPct = Math.round(view.zoom * 100)
  const loopLabel = transport.looping
    ? transport.loopRange
      ? `Loop: Bar ${transport.loopRange.fromBar + 1}–${transport.loopRange.toBar + 1}`
      : 'Loop: All'
    : 'Loop'

  return (
    <div
      style={{
        padding: '0.5rem 1rem',
        display: 'flex',
        gap: '0.85rem',
        alignItems: 'center',
        borderBottom: '1px solid var(--border-subtle, #eee)',
        background: 'var(--bg-panel, #fff)',
        fontSize: '0.85rem',
        flexWrap: 'wrap',
      }}
    >
      <div style={{ display: 'flex', gap: '0.25rem' }}>
        <button
          type="button"
          onClick={() => api?.playPause()}
          disabled={!enabled}
          title="Play / Pause (Space)"
          style={{ minWidth: '5ch' }}
        >
          {transport.playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" onClick={() => api?.stop()} disabled={!enabled}>
          Stop
        </button>
      </div>

      <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
        <span>Tempo</span>
        <input
          type="range"
          min={0.25}
          max={2}
          step={0.05}
          value={transport.playbackSpeed}
          onInput={onSpeed}
          disabled={!enabled}
        />
        <span style={{ minWidth: '4ch', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
          {speedPct}%
        </span>
        <button
          type="button"
          onClick={() => setTransport({ playbackSpeed: 1 })}
          disabled={!enabled || transport.playbackSpeed === 1}
          title="Reset to 100%"
          style={{ fontSize: '0.75rem', padding: '0 6px' }}
        >
          1×
        </button>
      </label>

      {/* Loop & Speed Trainer */}
      <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
        <button
          type="button"
          onClick={toggleLoopSelection}
          disabled={!enabled}
          title="Toggle loop on selected measure(s) or whole song (L)"
          style={{
            fontSize: '0.8rem',
            padding: '2px 8px',
            borderRadius: 4,
            border: `1px solid ${transport.looping ? 'var(--accent, #5a6ee0)' : 'var(--border-color, #ccc)'}`,
            background: transport.looping ? 'var(--accent, #5a6ee0)' : 'var(--bg-panel, #fff)',
            color: transport.looping ? '#fff' : 'var(--text-main, #333)',
            cursor: enabled ? 'pointer' : 'default',
          }}
        >
          {loopLabel}
        </button>
        {transport.looping && selection && (
          <button
            type="button"
            onClick={setLoopFromSelection}
            disabled={!enabled}
            title="Update loop range to current selection"
            style={{ fontSize: '0.72rem', padding: '2px 6px' }}
          >
            Set A–B
          </button>
        )}
        <label
          style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}
          title="Speed Trainer: automatically increases playback speed after each loop pass"
        >
          <input
            type="checkbox"
            checked={transport.speedTrainer.enabled}
            onChange={(e) =>
              setSpeedTrainer({ enabled: (e.currentTarget as HTMLInputElement).checked })
            }
            disabled={!enabled}
          />
          <span>Trainer</span>
        </label>
        {transport.speedTrainer.enabled && (
          <span style={{ display: 'inline-flex', gap: '0.25rem', alignItems: 'center', fontSize: '0.78rem' }}>
            <span>+</span>
            <select
              value={transport.speedTrainer.stepPct}
              onChange={(e) =>
                setSpeedTrainer({ stepPct: Number((e.currentTarget as HTMLSelectElement).value) })
              }
              title="Speed increment per loop"
            >
              <option value={2}>2%</option>
              <option value={5}>5%</option>
              <option value={10}>10%</option>
            </select>
            <span>→</span>
            <select
              value={transport.speedTrainer.targetPct}
              onChange={(e) =>
                setSpeedTrainer({ targetPct: Number((e.currentTarget as HTMLSelectElement).value) })
              }
              title="Target speed"
            >
              <option value={80}>80%</option>
              <option value={100}>100%</option>
              <option value={120}>120%</option>
              <option value={150}>150%</option>
            </select>
          </span>
        )}
      </div>

      <label style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
        <input
          type="checkbox"
          checked={transport.metronome}
          onChange={(e) => setTransport({ metronome: (e.currentTarget as HTMLInputElement).checked })}
          disabled={!enabled}
        />
        Metronome
      </label>

      <label style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
        <input
          type="checkbox"
          checked={transport.countIn}
          onChange={(e) => setTransport({ countIn: (e.currentTarget as HTMLInputElement).checked })}
          disabled={!enabled}
        />
        Count-in
      </label>

      <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
        <span>Zoom</span>
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.05}
          value={view.zoom}
          onInput={onZoom}
          disabled={!enabled}
        />
        <span style={{ minWidth: '4ch', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
          {zoomPct}%
        </span>
        <button
          type="button"
          onClick={() => setZoom(1)}
          disabled={!enabled || view.zoom === 1}
          title="Reset to 100%"
          style={{ fontSize: '0.75rem', padding: '0 6px' }}
        >
          1×
        </button>
      </label>

      <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
        <span>Sound</span>
        <select
          value={soundFont}
          onChange={(e) => setSoundFont((e.currentTarget as HTMLSelectElement).value as SoundFontId)}
          disabled={!enabled}
        >
          {SOUND_FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </label>

      <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
        <span>Layout</span>
        <select
          value={view.layoutMode}
          onChange={(e) =>
            setLayoutMode((e.currentTarget as HTMLSelectElement).value as LayoutModeOption)
          }
          disabled={!enabled}
        >
          <option value="page">Page</option>
          <option value="horizontal">Horizontal</option>
        </select>
      </label>

      <div style={{ display: 'flex', gap: '0.35rem', marginLeft: 'auto' }}>
        <button
          type="button"
          onClick={toggleFretboard}
          disabled={!enabled}
          title="Show / hide interactive Virtual Fretboard"
          style={{
            fontSize: '0.78rem',
            padding: '2px 8px',
            borderRadius: 4,
            border: `1px solid ${view.showFretboard ? 'var(--accent, #5a6ee0)' : 'var(--border-color, #ccc)'}`,
            background: view.showFretboard ? 'var(--accent, #5a6ee0)' : 'var(--bg-panel, #fff)',
            color: view.showFretboard ? '#fff' : 'var(--text-main, #333)',
            cursor: enabled ? 'pointer' : 'default',
          }}
        >
          Fretboard
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          title="Toggle Dark / Light Mode"
          style={{
            fontSize: '0.78rem',
            padding: '2px 8px',
            borderRadius: 4,
            border: '1px solid var(--border-color, #ccc)',
            background: 'var(--bg-panel, #fff)',
            color: 'var(--text-main, #333)',
            cursor: 'pointer',
          }}
        >
          {view.theme === 'dark' ? '☀ Light' : '☾ Dark'}
        </button>
      </div>
    </div>
  )
}
