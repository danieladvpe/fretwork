import { useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import { useStore } from './hooks/useStore'
import { store } from '../editor/store'
import { listFiles, touchLastOpened, renameFile, deleteFile } from '../persistence/db'
import { importFiles } from '../persistence/import'
import { createBlankScore } from '../persistence/newScore'
import { TUNING_PRESETS } from '../transcribe/fretAssign'
import { Tracks } from './Tracks'
import { KeyboardHelp } from './KeyboardHelp'
import { TranscribeModal } from './TranscribeModal'
import { AcousticArrangerModal, type AcousticModalTab } from './AcousticArrangerModal'

export function Sidebar() {
  const files = useStore((s) => s.files)
  const currentFileId = useStore((s) => s.currentFileId)
  const hasLoadedScore = useStore((s) => s.tracks.length > 0)
  const inputRef = useRef<HTMLInputElement>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [transcribeOpen, setTranscribeOpen] = useState(false)
  const [acousticTab, setAcousticTab] = useState<AcousticModalTab | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [newName, setNewName] = useState('Untitled')
  const [newTuning, setNewTuning] = useState('standard')

  async function onPick(ev: JSX.TargetedEvent<HTMLInputElement, Event>) {
    const input = ev.currentTarget
    const fs = input.files
    if (!fs) return
    await importFiles(Array.from(fs))
    input.value = ''
  }

  function onNew() {
    setNewName('Untitled')
    setNewTuning('standard')
    setNewOpen(true)
  }

  async function confirmNew() {
    const name = newName.trim() || 'Untitled'
    const meta = await createBlankScore(name, newTuning)
    const list = await listFiles()
    store.setState({ files: list, currentFileId: meta.id, error: null })
    setNewOpen(false)
  }

  async function open(id: string) {
    if (editingId) return
    await touchLastOpened(id)
    const list = await listFiles()
    store.setState({ files: list, currentFileId: id, error: null })
  }

  function startRename(id: string, current: string) {
    setEditingId(id)
    setDraft(current)
  }

  async function commitRename(id: string) {
    const name = draft.trim()
    if (name && name !== files.find((f) => f.id === id)?.name) {
      await renameFile(id, name)
      const list = await listFiles()
      store.setState({ files: list })
    }
    setEditingId(null)
    setDraft('')
  }

  function cancelRename() {
    setEditingId(null)
    setDraft('')
  }

  async function onDelete(id: string, name: string) {
    if (!confirm(`Delete "${name}"? This can't be undone.`)) return
    await deleteFile(id)
    const list = await listFiles()
    const wasCurrent = store.getState().currentFileId === id
    store.setState({
      files: list,
      ...(wasCurrent ? { currentFileId: null, error: null } : {}),
    })
  }

  return (
    <aside
      style={{
        width: 250,
        flexShrink: 0,
        borderRight: '1px solid var(--border-color, #ddd)',
        background: 'var(--bg-panel, #fff)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          gap: '0.35rem',
          alignItems: 'center',
          flexWrap: 'wrap',
          padding: '0.75rem 0.75rem 0.5rem',
          flexShrink: 0,
        }}
      >
        <strong style={{ fontSize: '0.85rem' }}>Files</strong>
        <span style={{ flex: 1 }} />
        <button type="button" onClick={onNew}>
          New
        </button>
        <button type="button" onClick={() => inputRef.current?.click()}>
          Add…
        </button>
        <button type="button" onClick={() => setTranscribeOpen(true)}>
          Transcribe…
        </button>
        <button
          type="button"
          onClick={() => setAcousticTab('chord-sheet')}
          title="Gerar Versão Acústica Completa (3 ou 4 trilhas) a partir de uma cifra"
          style={{
            background: 'var(--accent, #5a6ee0)',
            color: '#fff',
            border: 'none',
            borderRadius: 4,
            padding: '2px 7px',
            cursor: 'pointer',
            fontSize: '0.78rem',
            fontWeight: 600,
          }}
        >
          Acústico…
        </button>
        <button
          type="button"
          disabled={!hasLoadedScore}
          onClick={() => setAcousticTab('current-score')}
          title={
            hasLoadedScore
              ? 'Adaptar a tablatura aberta no player para Versão Acústica Completa (nova faixa)'
              : 'Carregue uma tablatura primeiro para adaptar para acústico'
          }
          style={{
            background: hasLoadedScore ? '#15803d' : 'var(--bg-subtle, #eee)',
            color: hasLoadedScore ? '#fff' : 'var(--text-faint, #aaa)',
            border: 'none',
            borderRadius: 4,
            padding: '2px 7px',
            cursor: hasLoadedScore ? 'pointer' : 'default',
            fontSize: '0.76rem',
            fontWeight: 600,
          }}
        >
          Adaptar Tab…
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".gp,.gp3,.gp4,.gp5,.gp6,.gp7,.gp8,.gpx,.musicxml,.mxl,.xml,.capx,.cap,.alphatab"
          multiple
          style={{ display: 'none' }}
          onChange={onPick}
        />
      </div>
      {newOpen && (
        <div
          style={{
            margin: '0 0.75rem 0.5rem',
            padding: '0.5rem',
            borderRadius: 6,
            border: '1px solid var(--border-color, #ccc)',
            background: 'var(--bg-subtle, #f7f7f7)',
            fontSize: '0.78rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.4rem',
          }}
        >
          <strong>New score</strong>
          <input
            type="text"
            value={newName}
            placeholder="Title"
            onInput={(e) => setNewName((e.currentTarget as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void confirmNew()
              else if (e.key === 'Escape') setNewOpen(false)
            }}
            style={{ padding: '3px 6px', fontSize: '0.8rem', borderRadius: 4, border: '1px solid var(--border-color, #ccc)' }}
          />
          <select
            value={newTuning}
            onChange={(e) => setNewTuning((e.currentTarget as HTMLSelectElement).value)}
            style={{ padding: '3px 4px', fontSize: '0.76rem', borderRadius: 4, border: '1px solid var(--border-color, #ccc)' }}
          >
            {TUNING_PRESETS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end' }}>
            <button type="button" onClick={() => setNewOpen(false)} style={{ fontSize: '0.75rem' }}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirmNew()}
              style={{
                fontSize: '0.75rem',
                background: 'var(--accent, #5a6ee0)',
                color: '#fff',
                border: 'none',
                borderRadius: 4,
                padding: '3px 8px',
                cursor: 'pointer',
              }}
            >
              Create
            </button>
          </div>
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 0.75rem' }}>
      {files.length === 0 ? (
        <p style={{ fontSize: '0.8rem', color: '#666', lineHeight: 1.4 }}>
          Drop a Guitar Pro (.gp, .gp3–.gp8, .gpx), MusicXML (.musicxml, .mxl), Capella (.capx, .cap),
          or alphaTex (.alphatab) file anywhere on the window, or click <em>Add…</em>.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {files.map((f) => {
            const editing = editingId === f.id
            const isCurrent = f.id === currentFileId
            return (
              <li
                key={f.id}
                style={{
                  background: isCurrent ? 'var(--accent-bg, #e8ecff)' : 'transparent',
                  borderRadius: 4,
                  padding: '0.4rem 0.5rem',
                  marginBottom: 2,
                }}
              >
                {editing ? (
                  <input
                    autoFocus
                    type="text"
                    value={draft}
                    onInput={(e) => setDraft((e.currentTarget as HTMLInputElement).value)}
                    onBlur={() => commitRename(f.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(f.id)
                      else if (e.key === 'Escape') cancelRename()
                    }}
                    style={{ width: '100%', fontSize: '0.85rem', padding: '2px 4px' }}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => open(f.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      cursor: 'pointer',
                      fontSize: '0.85rem',
                    }}
                  >
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {f.name}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#888' }}>
                      {(f.size / 1024).toFixed(1)} KB
                    </div>
                  </button>
                )}
                <div style={{ display: 'flex', gap: '0.4rem', marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={() => startRename(f.id, f.name)}
                    disabled={editing}
                    style={rowBtnStyle}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(f.id, f.name)}
                    style={rowBtnStyle}
                  >
                    Delete
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      </div>
      <div
        style={{
          flexShrink: 0,
          maxHeight: '55%',
          overflowY: 'auto',
          borderTop: '1px solid var(--border-color, #ddd)',
          padding: '0.25rem 0.75rem 0.75rem',
        }}
      >
        <Tracks />
        <KeyboardHelp />
      </div>
      {transcribeOpen && <TranscribeModal onClose={() => setTranscribeOpen(false)} />}
      {acousticTab && (
        <AcousticArrangerModal initialTab={acousticTab} onClose={() => setAcousticTab(null)} />
      )}
    </aside>
  )
}

const rowBtnStyle = {
  fontSize: '0.7rem',
  padding: '1px 6px',
  background: 'transparent',
  border: '1px solid var(--border-color, #ccc)',
  borderRadius: 3,
  cursor: 'pointer',
  color: 'var(--text-muted, #555)',
}
