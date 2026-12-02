import { useMemo, useState } from 'preact/hooks'
import {
  MPB_6_8_EXAMPLE,
  POP_ROCK_BR_2000S_EXAMPLE,
  createAcousticArrangementFile,
  previewChordSheet,
  type ArrangementStyle,
  type TimeSignatureOption,
} from '../arranger/acousticArranger'
import { adaptCurrentScoreToAcoustic, scoreToAcousticSpec } from '../arranger/scoreExtractor'
import { setSoundFont } from '../editor/soundfont'
import { useStore } from './hooks/useStore'

export type AcousticModalTab = 'chord-sheet' | 'current-score'

/**
 * Modal "Versão Acústica Completa":
 * Possui duas abas:
 *  1. "De Cifra / Letra": cola cifra com letra/seções ou acordes por compasso.
 *  2. "Da Tablatura Aberta": lê o `model.Score` atualmente carregado no player (.gp, .gp5, .gpx,
 *     MusicXML, alphaTex), extrai acordes/tom/seções, preserva linha de baixo e riffs/solos originais
 *     e cria uma nova faixa de Versão Acústica Completa no IndexedDB sem sobrescrever o original.
 */
export function AcousticArrangerModal({
  onClose,
  initialTab = 'chord-sheet',
}: {
  onClose: () => void
  initialTab?: AcousticModalTab
}) {
  const api = useStore((s) => s.api)
  const hasLoadedScore = useStore((s) => s.tracks.length > 0)
  const scoreVersion = useStore((s) => s.scoreVersion)
  void scoreVersion

  const [tab, setTab] = useState<AcousticModalTab>(
    initialTab === 'current-score' && hasLoadedScore ? 'current-score' : 'chord-sheet',
  )

  // Estado da aba "De Cifra / Letra"
  const [chordSheet, setChordSheet] = useState(POP_ROCK_BR_2000S_EXAMPLE)
  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [bpmText, setBpmText] = useState('')

  // Opções compartilhadas (Cifra e Tablatura Aberta)
  const [timeSigOverride, setTimeSigOverride] = useState<'' | TimeSignatureOption>('')
  const [capo, setCapo] = useState(0)
  const [style, setStyle] = useState<ArrangementStyle>('hybrid')
  const [includePercussion, setIncludePercussion] = useState(true)
  const [muteRhythmOnOpen, setMuteRhythmOnOpen] = useState(false)
  const [useClassicalSf, setUseClassicalSf] = useState(true)

  // Opções exclusivas da aba "Da Tablatura Aberta"
  const [preserveOriginalLead, setPreserveOriginalLead] = useState(true)
  const [preserveOriginalBass, setPreserveOriginalBass] = useState(true)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const chordPreview = useMemo(() => previewChordSheet(chordSheet, capo), [chordSheet, capo])

  const scorePreview = useMemo(() => {
    if (!hasLoadedScore || !api?.score) return null
    try {
      return scoreToAcousticSpec(api.score)
    } catch {
      return null
    }
  }, [api, hasLoadedScore, scoreVersion])

  const effectiveTimeSig =
    tab === 'current-score'
      ? timeSigOverride || scorePreview?.detectedTimeSig || '4/4'
      : timeSigOverride || chordPreview.detectedTimeSig

  const canSubmit =
    !busy && (tab === 'chord-sheet' ? chordPreview.measureCount > 0 : !!scorePreview)

  async function onGenerate() {
    setError(null)
    setBusy(true)
    try {
      if (useClassicalSf) {
        setSoundFont('classical-guitar')
      }

      if (tab === 'current-score') {
        if (!scorePreview) {
          setError('Nenhuma tablatura válida carregada no player.')
          setBusy(false)
          return
        }
        await adaptCurrentScoreToAcoustic({
          style,
          capo,
          timeSig: timeSigOverride || undefined,
          includePercussion,
          preserveOriginalLead,
          preserveOriginalBass,
          muteRhythmOnOpen,
        })
        onClose()
        return
      }

      if (chordPreview.measureCount === 0) {
        setError('Cole ao menos uma linha com acordes válidos (ex: G  D/F#  Em7  Cadd9).')
        setBusy(false)
        return
      }
      const bpmNum = bpmText.trim() ? Number(bpmText.trim()) : undefined
      if (bpmNum !== undefined && (!Number.isFinite(bpmNum) || bpmNum < 40 || bpmNum > 240)) {
        setError('Informe um BPM válido entre 40 e 240 (ou deixe em branco para usar o da cifra).')
        setBusy(false)
        return
      }
      await createAcousticArrangementFile(chordSheet, {
        title: title.trim() || undefined,
        artist: artist.trim() || undefined,
        bpm: bpmNum,
        style,
        capo,
        timeSig: timeSigOverride || undefined,
        includePercussion,
        muteRhythmOnOpen,
      })
      onClose()
    } catch (e) {
      console.error('[acoustic-arranger] failed', e)
      setError(e instanceof Error ? e.message : 'Erro ao gerar arranjo acústico.')
      setBusy(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Versão Acústica Completa"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100,
      }}
    >
      <div
        style={{
          width: 630,
          maxWidth: '94vw',
          maxHeight: '92vh',
          overflowY: 'auto',
          background: 'var(--bg-panel, #fff)',
          color: 'var(--text-main, #111)',
          border: '1px solid var(--border-color, #ddd)',
          borderRadius: 8,
          boxShadow: '0 8px 32px rgba(0,0,0,0.3)',
          padding: '1rem 1.25rem',
          fontSize: '0.88rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.6rem' }}>
          <strong style={{ fontSize: '1.02rem' }}>
            Versão Acústica Completa ({includePercussion ? '4 Trilhas' : '3 Trilhas'})
          </strong>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Fechar"
            style={{
              border: 'none',
              background: 'transparent',
              fontSize: '1.25rem',
              cursor: 'pointer',
              color: 'var(--text-faint, #888)',
            }}
          >
            ×
          </button>
        </div>

        {/* Abas: De Cifra / Letra vs Da Tablatura Aberta */}
        <div
          style={{
            display: 'flex',
            gap: '0.4rem',
            marginBottom: '0.75rem',
            borderBottom: '1px solid var(--border-color, #ddd)',
            paddingBottom: '0.45rem',
          }}
        >
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setTab('chord-sheet')
              setError(null)
            }}
            style={tabBtnStyle(tab === 'chord-sheet', false)}
          >
            De Cifra / Letra
          </button>
          <button
            type="button"
            disabled={busy || !hasLoadedScore}
            title={
              hasLoadedScore
                ? 'Extrai acordes, estrutura, baixo e solos da tablatura atualmente aberta no player'
                : 'Carregue uma tablatura no player primeiro para adaptá-la'
            }
            onClick={() => {
              setTab('current-score')
              setTimeSigOverride('')
              setError(null)
            }}
            style={tabBtnStyle(tab === 'current-score', !hasLoadedScore)}
          >
            Da Tablatura Aberta
          </button>
        </div>

        {tab === 'chord-sheet' ? (
          <>
            <p style={{ margin: '0 0 0.65rem', fontSize: '0.8rem', color: 'var(--text-muted, #555)', lineHeight: 1.4 }}>
              Cole uma cifra com letra/seções (Pop Rock, MPB, acordes complexos como{' '}
              <code>7M</code>, <code>m7(b5)</code>, <code>6/9</code>, <code>7(b13)</code>, inversões como{' '}
              <code>D/F#</code> e <code>C/E</code>) ou acordes por compasso.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 80px 92px 104px', gap: '0.45rem', marginBottom: '0.6rem' }}>
              <label style={fieldLabel}>
                <span>Título</span>
                <input
                  type="text"
                  value={title}
                  placeholder={chordPreview.detectedTitle}
                  disabled={busy}
                  onInput={(e) => setTitle((e.currentTarget as HTMLInputElement).value)}
                  style={inputStyle}
                />
              </label>
              <label style={fieldLabel}>
                <span>Artista</span>
                <input
                  type="text"
                  value={artist}
                  placeholder={chordPreview.detectedArtist}
                  disabled={busy}
                  onInput={(e) => setArtist((e.currentTarget as HTMLInputElement).value)}
                  style={inputStyle}
                />
              </label>
              <label style={fieldLabel}>
                <span>BPM</span>
                <input
                  type="number"
                  min={40}
                  max={240}
                  value={bpmText}
                  placeholder={String(chordPreview.detectedBpm)}
                  disabled={busy}
                  onInput={(e) => setBpmText((e.currentTarget as HTMLInputElement).value)}
                  style={inputStyle}
                />
              </label>
              <label style={fieldLabel}>
                <span>Compasso</span>
                <select
                  value={timeSigOverride}
                  disabled={busy}
                  onChange={(e) => setTimeSigOverride((e.currentTarget as HTMLSelectElement).value as '' | TimeSignatureOption)}
                  style={inputStyle}
                >
                  <option value="">Auto ({chordPreview.detectedTimeSig})</option>
                  <option value="4/4">4/4</option>
                  <option value="3/4">3/4 (Ternário)</option>
                  <option value="6/8">6/8 (Composto)</option>
                </select>
              </label>
              <label style={fieldLabel}>
                <span>Capotraste</span>
                <select
                  value={capo}
                  disabled={busy}
                  onChange={(e) => setCapo(Number((e.currentTarget as HTMLSelectElement).value))}
                  style={inputStyle}
                >
                  <option value={0}>Sem capo</option>
                  {Array.from({ length: 9 }, (_, i) => i + 1).map((fret) => (
                    <option key={fret} value={fret}>
                      Capo {fret}ª casa
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4, flexWrap: 'wrap', gap: 4 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>Cifra / Estrutura</span>
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setChordSheet(POP_ROCK_BR_2000S_EXAMPLE)
                    setTimeSigOverride('')
                    setCapo(0)
                  }}
                  style={miniBtnStyle}
                >
                  Exemplo Pop Rock BR (4/4)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setChordSheet(MPB_6_8_EXAMPLE)
                    setTimeSigOverride('')
                    setCapo(0)
                  }}
                  style={miniBtnStyle}
                >
                  Exemplo MPB (6/8)
                </button>
                <button type="button" disabled={busy} onClick={() => setChordSheet('')} style={miniBtnStyle}>
                  Limpar
                </button>
              </div>
            </div>

            <textarea
              rows={9}
              value={chordSheet}
              disabled={busy}
              onInput={(e) => setChordSheet((e.currentTarget as HTMLTextAreaElement).value)}
              placeholder={`Compasso: 6/8\nBPM: 86\n\n[Verso 1]\nC7M          C/E\nLetra da música aqui...\nDm7          G7(b13)`}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                fontSize: '0.78rem',
                padding: '0.5rem',
                borderRadius: 6,
                border: '1px solid var(--border-color, #ccc)',
                background: 'var(--bg-subtle, #fafafa)',
                color: 'var(--text-main, #111)',
                resize: 'vertical',
                marginBottom: '0.6rem',
              }}
            />

            {/* Análise Harmônica em Tempo Real (Cifra) */}
            <div style={analysisBoxStyle}>
              {chordPreview.key ? (
                <>
                  <div>
                    <strong>Tom real:</strong> {chordPreview.key.label} ·{' '}
                    <strong>Compasso:</strong> {effectiveTimeSig} ·{' '}
                    <strong>Compassos:</strong> {chordPreview.measureCount}
                  </div>
                  {capo > 0 && chordPreview.shapeKeyLabel && (
                    <div style={{ color: '#15803d', fontWeight: 500 }}>
                      <strong>Capo na {capo}ª casa:</strong> shapes do violão em {chordPreview.shapeKeyLabel} (áudio MIDI/Baixo/Riffs no tom real {chordPreview.key.label})
                    </div>
                  )}
                  <div style={{ color: 'var(--text-muted, #555)' }}>
                    <strong>Campo harmônico:</strong> {chordPreview.key.harmonicField.join(' – ')}
                  </div>
                  {chordPreview.convertedPowerChords.length > 0 && (
                    <div style={{ color: 'var(--accent, #4a6cff)', marginTop: 2 }}>
                      <strong>Power chords traduzidos p/ violão aberto:</strong>{' '}
                      {chordPreview.convertedPowerChords.map(([from, to]) => `${from} → ${to}`).join(', ')}
                    </div>
                  )}
                </>
              ) : (
                <span style={{ color: 'var(--text-faint, #888)' }}>
                  Digite ou cole acordes para detectar o tom e o campo harmônico automaticamente.
                </span>
              )}
            </div>
          </>
        ) : (
          <>
            <p style={{ margin: '0 0 0.65rem', fontSize: '0.8rem', color: 'var(--text-muted, #555)', lineHeight: 1.4 }}>
              Analisa a tablatura aberta no player (<code>.gp</code>, <code>.gp5</code>, <code>.gpx</code>,{' '}
              <code>MusicXML</code>, <code>.alphatab</code>), extrai a harmonia compasso a compasso, converte bases
              elétricas/power chords para violão aberto e salva como uma <strong>nova faixa</strong> sem alterar a
              original.
            </p>

            {scorePreview ? (
              <>
                <div style={analysisBoxStyle}>
                  <div>
                    <strong>Tablatura original:</strong> {api?.score?.title || 'Sem título'}{' '}
                    {api?.score?.artist ? `— ${api.score.artist}` : ''}
                  </div>
                  <div>
                    <strong>Tom detectado:</strong> {scorePreview.key.label} ·{' '}
                    <strong>BPM:</strong> {scorePreview.song.bpm} ·{' '}
                    <strong>Compasso:</strong> {effectiveTimeSig} ·{' '}
                    <strong>Compassos:</strong> {scorePreview.song.measures.length}
                  </div>
                  <div style={{ color: 'var(--text-muted, #555)' }}>
                    <strong>Campo harmônico:</strong> {scorePreview.key.harmonicField.join(' – ')}
                  </div>
                  <div style={{ color: 'var(--text-muted, #555)', marginTop: 2 }}>
                    <strong>Progressão extraída (início):</strong>{' '}
                    {scorePreview.song.measures
                      .slice(0, 12)
                      .map((m) => m.chord.displayName)
                      .join(' · ')}
                    {scorePreview.song.measures.length > 12 ? ' …' : ''}
                  </div>
                  <div style={{ color: 'var(--text-muted, #555)', marginTop: 2 }}>
                    <strong>Trilhas detectadas:</strong>{' '}
                    {scorePreview.roles.bassTrackName
                      ? `Baixo "${scorePreview.roles.bassTrackName}" (${scorePreview.preservedBassBarCount} comp.)`
                      : 'Sem baixo original (será gerado automaticamente)'}{' '}
                    ·{' '}
                    {scorePreview.roles.leadTrackName
                      ? `Solo/Riffs "${scorePreview.roles.leadTrackName}" (${scorePreview.preservedLeadBarCount} comp.)`
                      : 'Sem solo separado (fills acústicos automáticos)'}
                  </div>
                  {scorePreview.convertedPowerChords.length > 0 && (
                    <div style={{ color: 'var(--accent, #4a6cff)', marginTop: 2 }}>
                      <strong>Power chords traduzidos p/ violão aberto:</strong>{' '}
                      {scorePreview.convertedPowerChords.map(([from, to]) => `${from} → ${to}`).join(', ')}
                    </div>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.6rem' }}>
                  <label style={fieldLabel}>
                    <span>Compasso</span>
                    <select
                      value={timeSigOverride}
                      disabled={busy}
                      onChange={(e) => setTimeSigOverride((e.currentTarget as HTMLSelectElement).value as '' | TimeSignatureOption)}
                      style={inputStyle}
                    >
                      <option value="">Manter original ({scorePreview.detectedTimeSig})</option>
                      <option value="4/4">4/4</option>
                      <option value="3/4">3/4 (Ternário)</option>
                      <option value="6/8">6/8 (Composto)</option>
                    </select>
                  </label>
                  <label style={fieldLabel}>
                    <span>Capotraste (Violão Base)</span>
                    <select
                      value={capo}
                      disabled={busy}
                      onChange={(e) => setCapo(Number((e.currentTarget as HTMLSelectElement).value))}
                      style={inputStyle}
                    >
                      <option value={0}>Sem capo</option>
                      {Array.from({ length: 9 }, (_, i) => i + 1).map((fret) => (
                        <option key={fret} value={fret}>
                          Capo {fret}ª casa
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.38rem', marginBottom: '0.5rem', fontSize: '0.82rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <input
                      type="checkbox"
                      checked={preserveOriginalLead}
                      disabled={busy || scorePreview.preservedLeadBarCount === 0}
                      onChange={(e) => setPreserveOriginalLead((e.currentTarget as HTMLInputElement).checked)}
                    />
                    <span>
                      Preservar riffs e solos originais na Trilha 3 (mantém hammer-on, slide, bend e vibrato;{' '}
                      {scorePreview.preservedLeadBarCount} comp.)
                    </span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <input
                      type="checkbox"
                      checked={preserveOriginalBass}
                      disabled={busy || scorePreview.preservedBassBarCount === 0}
                      onChange={(e) => setPreserveOriginalBass((e.currentTarget as HTMLInputElement).checked)}
                    />
                    <span>
                      Preservar linha de baixo original na Trilha 2 ({scorePreview.preservedBassBarCount} comp.;
                      desmarque para gerar baixo acústico novo)
                    </span>
                  </label>
                </div>
              </>
            ) : (
              <div style={analysisBoxStyle}>
                Nenhuma tablatura carregada no player. Abra um arquivo Guitar Pro, MusicXML ou alphaTex primeiro.
              </div>
            )}
          </>
        )}

        {/* Opções de Estilo, Percussão e Play-Along */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.42rem', marginBottom: '0.8rem', fontSize: '0.82rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span>Violão Base:</span>
            <select
              value={style}
              disabled={busy}
              onChange={(e) => setStyle((e.currentTarget as HTMLSelectElement).value as ArrangementStyle)}
              style={{ ...inputStyle, width: 'auto', flex: 1 }}
            >
              <option value="hybrid">Híbrido Dinâmico (Dedilhado nos versos + Levada acústica no refrão)</option>
              <option value="arpeggio">Dedilhado Acústico (Arpejos abertos com Let Ring)</option>
              <option value="strum">Levada Acústica (Batida completa adaptada ao compasso)</option>
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <input
              type="checkbox"
              checked={includePercussion}
              disabled={busy}
              onChange={(e) => setIncludePercussion((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>Incluir Trilha 4 — Percussão Acústica (GM Percussion sincronizada ao compasso)</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <input
              type="checkbox"
              checked={muteRhythmOnOpen}
              disabled={busy}
              onChange={(e) => setMuteRhythmOnOpen((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>Iniciar com o Violão Base mutado (modo Play-Along para tocar por cima)</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <input
              type="checkbox"
              checked={useClassicalSf}
              disabled={busy}
              onChange={(e) => setUseClassicalSf((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>Ativar SoundFont de Violão Clássico (baixo e percussão permanecem no banco GM)</span>
          </label>
        </div>

        {error && (
          <div
            style={{
              background: '#fee',
              color: '#900',
              borderRadius: 4,
              padding: '0.4rem 0.6rem',
              marginBottom: '0.7rem',
              fontSize: '0.8rem',
            }}
          >
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
          <button type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void onGenerate()}
            disabled={!canSubmit}
            style={{
              padding: '0.45rem 1rem',
              background: canSubmit ? 'var(--accent, #5a6ee0)' : '#bbb',
              color: '#fff',
              border: 'none',
              borderRadius: 5,
              cursor: canSubmit ? 'pointer' : 'default',
              fontWeight: 600,
            }}
          >
            {busy
              ? 'Gerando arranjo…'
              : tab === 'current-score'
                ? 'Adaptar Tab p/ Versão Acústica'
                : 'Gerar Versão Acústica'}
          </button>
        </div>
      </div>
    </div>
  )
}

function tabBtnStyle(active: boolean, disabled: boolean) {
  return {
    fontSize: '0.8rem',
    padding: '0.3rem 0.75rem',
    borderRadius: 5,
    border: `1px solid ${active ? 'var(--accent, #5a6ee0)' : 'var(--border-color, #ccc)'}`,
    background: active ? 'var(--accent, #5a6ee0)' : 'var(--bg-subtle, #f5f5f5)',
    color: disabled ? 'var(--text-faint, #aaa)' : active ? '#fff' : 'var(--text-main, #222)',
    cursor: disabled ? 'default' : 'pointer',
    fontWeight: active ? 600 : 500,
  }
}

const analysisBoxStyle = {
  padding: '0.5rem 0.65rem',
  borderRadius: 6,
  border: '1px solid var(--border-color, #ddd)',
  background: 'var(--bg-subtle, #f7f8fc)',
  marginBottom: '0.7rem',
  fontSize: '0.78rem',
  lineHeight: 1.45,
}

const fieldLabel = {
  display: 'flex',
  flexDirection: 'column' as const,
  gap: 2,
  fontSize: '0.75rem',
  color: 'var(--text-muted, #555)',
}

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box' as const,
  fontSize: '0.8rem',
  padding: '0.28rem 0.45rem',
  borderRadius: 4,
  border: '1px solid var(--border-color, #ccc)',
  background: 'var(--bg-panel, #fff)',
  color: 'var(--text-main, #111)',
}

const miniBtnStyle = {
  fontSize: '0.72rem',
  padding: '2px 7px',
  borderRadius: 4,
  border: '1px solid var(--border-color, #ccc)',
  background: 'var(--bg-subtle, #f5f5f5)',
  color: 'var(--text-main, #333)',
  cursor: 'pointer',
}
