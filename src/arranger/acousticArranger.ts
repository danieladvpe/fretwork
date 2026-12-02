/**
 * Acoustic Arranger (Versão Acústica Completa) — versão TypeScript client-side integrada ao fretwork.
 *
 * Paridade integral com o pacote Python `acoustic_arranger/`:
 *  - Parsing de cifra com letra/estrutura, acordes MPB (7M, m7(b5), dim, 6/9, 7(9), 7(b13), slash chords)
 *  - Detecção automática de tom e campo harmônico (maior/menor)
 *  - Tradução de power chords (ex: G5, E5, C5) para voicings abertos/ricos
 *  - Capotraste (0 a 9): shapes relativos ao capo com `\capo N` nativo mantendo o tom real no áudio MIDI
 *  - Compassos 4/4, 3/4 e 6/8 com padrões rítmicos dedicados em todas as trilhas
 *  - Condução de vozes (Viterbi voice leading) com regra ergonômica estrita (<= 4 casas sem pestana)
 *  - 3 trilhas principais + 4ª trilha opcional de Percussão Acústica (GM Percussion, canal 9)
 */
import { Settings, importer, model } from '@coderline/alphatab'
import { exportGp7Bytes } from '../persistence/export'
import { addFile, listFiles } from '../persistence/db'
import { store } from '../editor/store'

export type ArrangementStyle = 'hybrid' | 'arpeggio' | 'strum'
export type TimeSignatureOption = '4/4' | '3/4' | '6/8'

export interface ParsedChord {
  raw: string
  root: string
  rootPc: number
  quality: string
  bass: string | null
  bassPc: number
  isPowerChord: boolean
  displayName: string
}

export interface KeyAnalysis {
  tonicPc: number
  tonicName: string
  mode: 'major' | 'minor'
  scalePcs: number[]
  pentatonicPcs: number[]
  alphatexKs: string
  harmonicField: string[]
  label: string
}

export interface Voicing {
  /** Casas em ordem alphaTex: [corda1(e4), corda2(B3), corda3(G3), corda4(D3), corda5(A2), corda6(E2)] (-1 = abafada). */
  frets: readonly [number, number, number, number, number, number]
  barreFret: number | null
  label: string
}

export interface MeasureSpec {
  chord: ParsedChord
  section: string
  lyric: string
  isSectionStart: boolean
}

export interface SongSpec {
  title: string
  artist: string
  bpm: number
  timeNum: number
  timeDenom: number
  capo: number
  measures: MeasureSpec[]
}

export interface AcousticArrangementResult {
  song: SongSpec
  key: KeyAnalysis
  voicings: Voicing[]
  convertedPowerChords: Array<[string, string]>
  capo: number
  includePercussion: boolean
  alphatex: string
  score: model.Score
}

export const POP_ROCK_BR_2000S_EXAMPLE = `Title: Dias de Sol (Acustico 2000s)
Artist: Pop Rock BR
BPM: 108
Compasso: 4/4

[Intro]
G5    D5    E5    C5

[Verso 1]
G                D/F#
Olha o tempo passando pela janela
Em7              Cadd9
Deixa o som do violao levar a dor
G                D/F#
Cada acorde lembra aquela estrada
Em7              Cadd9
Onde a gente cantou sem medo

[Refrao]
G5               D5
E a cidade inteira acorda pra cantar
Em7              Cadd9
Nesse ritmo leve que faz o peito vibrar
G                D/F#
Toca mais alto que a noite vai passar
Em7              Cadd9
No acustico a gente volta a sonhar

[Solo]
G                D
Em7              Cadd9
Am7              D
G                G`

export const MPB_6_8_EXAMPLE = `Title: Brisa de Outono (MPB 6/8)
Artist: Exemplo MPB Acustico
BPM: 86
Compasso: 6/8

[Intro]
C7M      Am7      Dm7      G7(b13)

[Verso 1]
C7M              C/E
Quando a brisa desce devagar no cais
F7M              F/A
O violao desenha o que a voz nao diz
Dm7              G7(9)
Cada acorde suave abre a tarde em paz
Em7              A7(b13)
Num balanco lento que a memoria quis

[Refrao]
Dm7              G7(9)
Vem ouvir o tempo respirar em seis por oito
C6/9             G/B
Deixa a corda solta iluminar o tom
Am7              Am/G
No compasso calmo desse violao
Bm7(b5)          E7(b13)
Bate o peito inteiro no mesmo refrao

[Solo]
F7M              Fm7
C/E              A7(9)
Dm7              G7(b13)
C6/9             C7M`

const NOTE_TO_PC: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1,
  D: 2, 'D#': 3, Eb: 3,
  E: 4, Fb: 4, 'E#': 5,
  F: 5, 'F#': 6, Gb: 6,
  G: 7, 'G#': 8, Ab: 8,
  A: 9, 'A#': 10, Bb: 10,
  B: 11, Cb: 11, 'B#': 0,
}

const PC_TO_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const PC_TO_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10]
const MAJOR_PENTATONIC = [0, 2, 4, 7, 9]
const MINOR_PENTATONIC = [0, 3, 5, 7, 10]

const MAJOR_FIELD: Array<[number, string]> = [
  [0, 'maj'], [2, 'min'], [4, 'min'], [5, 'maj'], [7, 'maj'], [9, 'min'], [11, 'dim'],
]
const MINOR_FIELD: Array<[number, string]> = [
  [0, 'min'], [2, 'dim'], [3, 'maj'], [5, 'min'], [7, 'min'], [8, 'maj'], [10, 'maj'],
]

const MAJOR_KS: Record<number, string> = {
  0: 'C', 1: 'Db', 2: 'D', 3: 'Eb', 4: 'E', 5: 'F',
  6: 'F#', 7: 'G', 8: 'Ab', 9: 'A', 10: 'Bb', 11: 'B',
}
const MINOR_KS: Record<number, string> = {
  0: 'CMinor', 1: 'C#Minor', 2: 'DMinor', 3: 'EbMinor', 4: 'EMinor', 5: 'FMinor',
  6: 'F#Minor', 7: 'GMinor', 8: 'G#Minor', 9: 'AMinor', 10: 'BbMinor', 11: 'BMinor',
}

const GUITAR_TUNING_TEX = [64, 59, 55, 50, 45, 40] as const
const BASS_TUNING_TEX = [43, 38, 33, 28] as const

const CHORD_RE =
  /^([A-G][#b]?)(m7\(b5\)|m7b5|ø7|ø|7\(b13\)|7b13|7\(#5\)|7#5|7\(9\)|7\/9|7\(13\)|7\(b9\)|6\/9|6\(9\)|maj9|maj7|M7|7M|7\+|maj|m9|m7|min7|m6|m|min|dim7|dim|°|aug|\+|sus2|sus4|sus|add9|add11|7|9|6|5)?(\([0-9#b+/-]+\)|add9|sus4|sus2)?(?:\/([A-G][#b]?))?$/
const SECTION_RE = /^\[([^\]]+)\]\s*$/
const META_RE = /^(title|t[ií]tulo|artist|artista|bpm|tempo|time|compasso|capo|capotraste)\s*:\s*(.+)$/i

function buildDisplayName(root: string, quality: string, bass: string | null): string {
  const suffixMap: Record<string, string> = {
    maj: '', min: 'm', '7': '7', maj7: '7M', m7: 'm7', m7b5: 'm7(b5)',
    dim: 'dim', aug: 'aug', sus2: 'sus2', sus4: 'sus4', add9: 'add9',
    '6/9': '6/9', '7(9)': '7(9)', '7(b13)': '7(b13)', power: '5',
  }
  const base = `${root}${suffixMap[quality] ?? ''}`
  return bass && bass !== root ? `${base}/${bass}` : base
}

function normalizeQuality(qual: string, ext: string): [string, boolean] {
  const q = qual.trim()
  const e = ext.trim()
  const combined = `${q}${e}`

  if (q === '5') return ['power', true]
  if (['m7(b5)', 'm7b5', 'ø', 'ø7'].includes(q) || (q.includes('m7') && e.includes('b5'))) return ['m7b5', false]
  if (['7(b13)', '7b13', '7(#5)', '7#5'].includes(q) || (q === '7' && (e.includes('b13') || e.includes('#5')))) {
    return ['7(b13)', false]
  }
  if (['7(9)', '7/9', '9'].includes(q) || (q === '7' && e.includes('(9)'))) return ['7(9)', false]
  if (['6/9', '6(9)'].includes(q) || (q === '6' && e.includes('9'))) return ['6/9', false]
  if (['maj7', 'M7', '7M', '7+', 'maj9'].includes(q)) return ['maj7', false]
  if (['m7', 'min7', 'm9', 'm6'].includes(q)) return ['m7', false]
  if (['m', 'min'].includes(q)) return ['min', false]
  if (['dim', 'dim7', '°'].includes(q)) return ['dim', false]
  if (['aug', '+'].includes(q)) return ['aug', false]
  if (q === 'sus2') return ['sus2', false]
  if (['sus4', 'sus'].includes(q)) return ['sus4', false]
  if (q === 'add9' || e.includes('add9') || (q === '' && e.includes('9'))) return ['add9', false]
  if (['7', '7(13)', '7(b9)'].includes(q)) return ['7', false]
  if (q === '6') return ['6/9', false]
  if (combined.includes('b13')) return ['7(b13)', false]
  return ['maj', false]
}

export function parseChordSymbol(token: string): ParsedChord | null {
  const cleaned = token.trim().replace(/^[|,.;:]+|[|,.;:]+$/g, '')
  if (!cleaned) return null
  const m = CHORD_RE.exec(cleaned)
  if (!m) return null
  const root = m[1]
  if (!(root in NOTE_TO_PC)) return null
  const bass = m[4] ?? null
  if (bass && !(bass in NOTE_TO_PC)) return null
  const [quality, isPowerChord] = normalizeQuality(m[2] ?? '', m[3] ?? '')
  const rootPc = NOTE_TO_PC[root]
  const bassPc = bass ? NOTE_TO_PC[bass] : rootPc
  return {
    raw: cleaned,
    root,
    rootPc,
    quality,
    bass,
    bassPc,
    isPowerChord,
    displayName: buildDisplayName(root, quality, bass),
  }
}

export function transposeChord(chord: ParsedChord, semitones: number, preferFlats = false): ParsedChord {
  const shift = ((semitones % 12) + 12) % 12
  if (shift === 0) return chord
  const names = preferFlats ? PC_TO_FLAT : PC_TO_SHARP
  const newRootPc = (chord.rootPc + shift) % 12
  const newRoot = names[newRootPc]
  const hasSlash = chord.bass !== null && chord.bassPc !== chord.rootPc
  const newBassPc = hasSlash ? (chord.bassPc + shift) % 12 : newRootPc
  const newBass = hasSlash ? names[newBassPc] : null
  return {
    ...chord,
    root: newRoot,
    rootPc: newRootPc,
    bass: newBass,
    bassPc: newBassPc,
    displayName: buildDisplayName(newRoot, chord.quality, newBass),
  }
}

function baseTriad(quality: string): string {
  if (quality === 'min' || quality === 'm7') return 'min'
  if (quality === 'dim' || quality === 'm7b5') return 'dim'
  if (quality === 'power') return 'power'
  return 'maj'
}

export function detectKey(chords: ParsedChord[]): KeyAnalysis {
  if (chords.length === 0) return buildKeyAnalysis(7, 'major')

  let bestScore = -1e9
  let bestTonic = chords[0].rootPc
  let bestMode: 'major' | 'minor' = 'major'
  const firstPc = chords[0].rootPc
  const lastPc = chords[chords.length - 1].rootPc

  for (let tonic = 0; tonic < 12; tonic++) {
    for (const [mode, field] of [
      ['major', MAJOR_FIELD] as const,
      ['minor', MINOR_FIELD] as const,
    ]) {
      const degMap = new Map<number, string>()
      for (const [off, q] of field) degMap.set((tonic + off) % 12, q)

      let score = 0
      chords.forEach((ch, idx) => {
        const triad = baseTriad(ch.quality)
        const expected = degMap.get(ch.rootPc)
        if (expected !== undefined) {
          if (triad === 'power') score += 1.5
          else if (triad === expected) score += 3.0
          else if (mode === 'minor' && (ch.rootPc - tonic + 12) % 12 === 7 && triad === 'maj') score += 2.6
          else score += 0.5
        } else if (['7', '7(9)', '7(b13)', 'dim'].includes(ch.quality)) {
          score -= 0.4
        } else {
          score -= 1.5
        }
        if (ch.rootPc === tonic) {
          if (idx === 0) {
            score += triad === (mode === 'major' ? 'maj' : 'min') || triad === 'power' ? 2.5 : 0.5
          }
          if (idx === chords.length - 1) score += 2.0
        }
      })
      if (firstPc === tonic) score += 0.8
      if (lastPc === tonic) score += 0.6

      if (score > bestScore) {
        bestScore = score
        bestTonic = tonic
        bestMode = mode
      }
    }
  }
  return buildKeyAnalysis(bestTonic, bestMode)
}

function buildKeyAnalysis(tonicPc: number, mode: 'major' | 'minor'): KeyAnalysis {
  const useFlats = [1, 3, 5, 8, 10].includes(tonicPc)
  const names = useFlats ? PC_TO_FLAT : PC_TO_SHARP
  const tonicName = names[tonicPc]
  const scaleOffsets = mode === 'major' ? MAJOR_SCALE : MINOR_SCALE
  const pentaOffsets = mode === 'major' ? MAJOR_PENTATONIC : MINOR_PENTATONIC
  const field = mode === 'major' ? MAJOR_FIELD : MINOR_FIELD
  const harmonicField = field.map(([off, qual]) => {
    const n = names[(tonicPc + off) % 12]
    const suf = qual === 'maj' ? '' : qual === 'min' ? 'm' : 'm7(b5)'
    return `${n}${suf}`
  })
  return {
    tonicPc,
    tonicName,
    mode,
    scalePcs: scaleOffsets.map((o) => (tonicPc + o) % 12),
    pentatonicPcs: pentaOffsets.map((o) => (tonicPc + o) % 12),
    alphatexKs: mode === 'major' ? MAJOR_KS[tonicPc] : MINOR_KS[tonicPc],
    harmonicField,
    label: `${tonicName} ${mode === 'major' ? 'Maior' : 'Menor'}`,
  }
}

export function translatePowerChord(chord: ParsedChord, key: KeyAnalysis): ParsedChord {
  if (!chord.isPowerChord) return chord
  const field = key.mode === 'major' ? MAJOR_FIELD : MINOR_FIELD
  const degMap = new Map<number, string>()
  for (const [off, q] of field) degMap.set((key.tonicPc + off) % 12, q)
  const diatonic = degMap.get(chord.rootPc)

  let newQual = 'maj'
  if (diatonic === 'min') {
    newQual = [4, 9, 2].includes(chord.rootPc) ? 'm7' : 'min'
  } else if (diatonic === 'maj') {
    const interval = (chord.rootPc - key.tonicPc + 12) % 12
    newQual = interval === 5 && [0, 7, 2].includes(chord.rootPc) ? 'add9' : 'maj'
  }

  return {
    ...chord,
    quality: newQual,
    isPowerChord: false,
    displayName: buildDisplayName(chord.root, newQual, chord.bass),
  }
}

// ── Ergonomia e Voicings (Pop/Rock + MPB/Bossa) ─────────────────────────────────────────────────

export function isErgonomicVoicing(v: Voicing): boolean {
  const fretted = v.frets.filter((f) => f > 0)
  if (fretted.length === 0) return true
  const minF = Math.min(...fretted)
  const maxF = Math.max(...fretted)
  if (v.barreFret === null) return maxF - minF <= 4
  return minF >= v.barreFret && maxF - v.barreFret <= 3
}

function activeStrings(v: Voicing): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (let idx = 5; idx >= 0; idx--) {
    const f = v.frets[idx]
    if (f >= 0) out.push([idx + 1, f])
  }
  return out
}

function centerFret(v: Voicing): number {
  const fretted = v.frets.filter((f) => f > 0)
  if (fretted.length === 0) return 0
  return fretted.reduce((a, b) => a + b, 0) / fretted.length
}

function openStringCount(v: Voicing): number {
  return v.frets.filter((f) => f === 0).length
}

function topMidi(v: Voicing): number {
  for (let i = 0; i < 6; i++) {
    if (v.frets[i] >= 0) return GUITAR_TUNING_TEX[i] + v.frets[i]
  }
  return 64
}

function midiPitches(v: Voicing): Set<number> {
  const set = new Set<number>()
  for (let i = 5; i >= 0; i--) {
    if (v.frets[i] >= 0) set.add(GUITAR_TUNING_TEX[i] + v.frets[i])
  }
  return set
}

const OPEN_VOICINGS: Record<string, Voicing[]> = {
  '0:maj': [
    { frets: [0, 1, 0, 2, 3, -1], barreFret: null, label: 'C aberto' },
    { frets: [3, 5, 5, 5, 3, -1], barreFret: 3, label: 'C pos 3' },
  ],
  '0:add9': [
    { frets: [3, 3, 0, 2, 3, -1], barreFret: null, label: 'Cadd9 aberto' },
    { frets: [0, 3, 0, 2, 3, -1], barreFret: null, label: 'Cadd9 (mi solta)' },
  ],
  '0:6/9': [
    { frets: [0, 3, 2, 2, 3, -1], barreFret: null, label: 'C6/9 MPB' },
    { frets: [3, 3, 2, 2, 3, -1], barreFret: null, label: 'C6/9 fechado' },
  ],
  '0:maj7': [
    { frets: [0, 0, 0, 2, 3, -1], barreFret: null, label: 'C7M aberto' },
    { frets: [3, 5, 4, 5, 3, -1], barreFret: 3, label: 'C7M pos 3' },
  ],
  '0:7': [{ frets: [0, 1, 3, 2, 3, -1], barreFret: null, label: 'C7 aberto' }],
  '0:7(9)': [{ frets: [0, 3, 3, 2, 3, -1], barreFret: null, label: 'C7(9) MPB' }],
  '0:7(b13)': [{ frets: [-1, 1, 3, 2, 3, -1], barreFret: null, label: 'C7(b13) MPB' }],
  '0:min': [{ frets: [3, 4, 5, 5, 3, -1], barreFret: 3, label: 'Cm pos 3' }],
  '0:m7': [{ frets: [3, 4, 3, 5, 3, -1], barreFret: 3, label: 'Cm7 pos 3' }],
  '0:m7b5': [{ frets: [-1, 4, 3, 4, 3, -1], barreFret: null, label: 'Cm7(b5) MPB' }],
  '0:dim': [{ frets: [-1, 4, 2, 4, 3, -1], barreFret: null, label: 'Cdim MPB' }],
  '0:sus2': [{ frets: [3, 3, 0, 0, 3, -1], barreFret: null, label: 'Csus2' }],
  '0:sus4': [{ frets: [0, 1, 0, 3, 3, -1], barreFret: null, label: 'Csus4' }],

  '1:maj': [{ frets: [4, 6, 6, 6, 4, -1], barreFret: 4, label: 'C# pos 4' }],
  '1:maj7': [{ frets: [4, 6, 5, 6, 4, -1], barreFret: 4, label: 'Db7M pos 4' }],
  '1:min': [
    { frets: [4, 5, 6, 6, 4, -1], barreFret: 4, label: 'C#m pos 4' },
    { frets: [0, 5, 6, 6, 4, -1], barreFret: null, label: 'C#m aberto' },
  ],
  '1:m7': [
    { frets: [0, 5, 4, 6, 4, -1], barreFret: null, label: 'C#m7 aberto' },
    { frets: [4, 5, 4, 6, 4, -1], barreFret: 4, label: 'C#m7 pos 4' },
  ],
  '1:m7b5': [{ frets: [0, 5, 4, 5, 4, -1], barreFret: null, label: 'C#m7(b5) MPB' }],
  '1:dim': [{ frets: [-1, 5, 3, 5, 4, -1], barreFret: null, label: 'C#dim MPB' }],
  '1:7(9)': [{ frets: [-1, 4, 4, 3, 4, -1], barreFret: null, label: 'C#7(9) MPB' }],
  '1:7(b13)': [{ frets: [-1, 6, 4, 3, 4, -1], barreFret: null, label: 'C#7(b13) MPB' }],

  '2:maj': [
    { frets: [2, 3, 2, 0, -1, -1], barreFret: null, label: 'D aberto' },
    { frets: [5, 7, 7, 7, 5, -1], barreFret: 5, label: 'D pos 5' },
  ],
  '2:add9': [{ frets: [0, 3, 2, 0, -1, -1], barreFret: null, label: 'Dadd9/sus2 aberto' }],
  '2:6/9': [{ frets: [0, 0, 2, 0, 0, -1], barreFret: null, label: 'D6/9 aberto MPB' }],
  '2:sus2': [{ frets: [0, 3, 2, 0, -1, -1], barreFret: null, label: 'Dsus2 aberto' }],
  '2:sus4': [{ frets: [3, 3, 2, 0, -1, -1], barreFret: null, label: 'Dsus4 aberto' }],
  '2:maj7': [{ frets: [2, 2, 2, 0, -1, -1], barreFret: null, label: 'D7M aberto' }],
  '2:7': [{ frets: [2, 1, 2, 0, -1, -1], barreFret: null, label: 'D7 aberto' }],
  '2:7(9)': [
    { frets: [0, 1, 2, 0, -1, -1], barreFret: null, label: 'D7(9) aberto MPB' },
    { frets: [-1, 5, 5, 4, 5, -1], barreFret: null, label: 'D7(9) pos 5' },
  ],
  '2:7(b13)': [{ frets: [2, 1, 3, 0, -1, -1], barreFret: null, label: 'D7(b13) aberto MPB' }],
  '2:min': [
    { frets: [1, 3, 2, 0, -1, -1], barreFret: null, label: 'Dm aberto' },
    { frets: [5, 6, 7, 7, 5, -1], barreFret: 5, label: 'Dm pos 5' },
  ],
  '2:m7': [{ frets: [1, 1, 2, 0, -1, -1], barreFret: null, label: 'Dm7 aberto' }],
  '2:m7b5': [{ frets: [1, 1, 1, 0, -1, -1], barreFret: null, label: 'Dm7(b5) aberto MPB' }],
  '2:dim': [{ frets: [1, 0, 1, 0, -1, -1], barreFret: null, label: 'Ddim aberto MPB' }],

  '3:maj': [{ frets: [6, 8, 8, 8, 6, -1], barreFret: 6, label: 'Eb pos 6' }],
  '3:maj7': [{ frets: [3, 3, 3, 1, -1, -1], barreFret: null, label: 'Eb7M aberto' }],
  '3:min': [{ frets: [6, 7, 8, 8, 6, -1], barreFret: 6, label: 'Ebm pos 6' }],
  '3:dim': [{ frets: [2, 1, 2, 1, -1, -1], barreFret: null, label: 'D#dim MPB' }],
  '3:m7b5': [{ frets: [2, 2, 2, 1, -1, -1], barreFret: null, label: 'D#m7(b5) MPB' }],

  '4:maj': [
    { frets: [0, 0, 1, 2, 2, 0], barreFret: null, label: 'E aberto' },
    { frets: [0, 5, 4, 6, 7, 0], barreFret: null, label: 'E aberto medio' },
  ],
  '4:6/9': [{ frets: [2, 2, 1, 2, 2, 0], barreFret: null, label: 'E6/9 MPB' }],
  '4:min': [
    { frets: [0, 0, 0, 2, 2, 0], barreFret: null, label: 'Em aberto' },
    { frets: [3, 3, 0, 2, 2, 0], barreFret: null, label: 'Em7 aberto' },
  ],
  '4:m7': [
    { frets: [3, 3, 0, 2, 2, 0], barreFret: null, label: 'Em7 pop rock' },
    { frets: [0, 0, 0, 0, 2, 0], barreFret: null, label: 'Em7 aberto simples' },
  ],
  '4:m7b5': [{ frets: [0, 3, 0, 2, 1, 0], barreFret: null, label: 'Em7(b5) aberto MPB' }],
  '4:dim': [{ frets: [0, 2, 0, 2, 1, 0], barreFret: null, label: 'Edim aberto MPB' }],
  '4:7': [{ frets: [0, 0, 1, 0, 2, 0], barreFret: null, label: 'E7 aberto' }],
  '4:7(9)': [{ frets: [2, 3, 1, 2, 2, 0], barreFret: null, label: 'E7(9) aberto MPB' }],
  '4:7(b13)': [{ frets: [0, 1, 1, 0, 2, 0], barreFret: null, label: 'E7(b13) aberto MPB' }],
  '4:maj7': [{ frets: [0, 0, 1, 1, 2, 0], barreFret: null, label: 'E7M aberto' }],
  '4:sus4': [{ frets: [0, 0, 2, 2, 2, 0], barreFret: null, label: 'Esus4 aberto' }],
  '4:add9': [{ frets: [2, 0, 1, 2, 2, 0], barreFret: null, label: 'Eadd9 aberto' }],

  '5:maj': [
    { frets: [0, 1, 2, 3, 3, -1], barreFret: null, label: 'Fmaj7/F aberto' },
    { frets: [1, 1, 2, 3, 3, 1], barreFret: 1, label: 'F pestana' },
  ],
  '5:maj7': [{ frets: [0, 1, 2, 3, -1, -1], barreFret: null, label: 'F7M aberto' }],
  '5:6/9': [{ frets: [3, 3, 2, 3, 0, 1], barreFret: null, label: 'F6/9 MPB' }],
  '5:add9': [{ frets: [3, 1, 2, 3, -1, -1], barreFret: null, label: 'Fadd9 aberto' }],
  '5:min': [{ frets: [1, 1, 1, 3, 3, 1], barreFret: 1, label: 'Fm pestana' }],
  '5:m7': [{ frets: [1, 1, 1, 1, 3, 1], barreFret: 1, label: 'Fm7 pestana' }],
  '5:m7b5': [{ frets: [-1, 0, 1, 1, -1, 1], barreFret: null, label: 'Fm7(b5) MPB' }],
  '5:dim': [{ frets: [1, 0, 1, 0, -1, 1], barreFret: null, label: 'Fdim MPB' }],
  '5:7(9)': [{ frets: [3, 4, 2, 1, 3, 1], barreFret: 1, label: 'F7(9)' }],
  '5:7(b13)': [{ frets: [-1, 2, 2, 1, -1, 1], barreFret: null, label: 'F7(b13) MPB' }],

  '6:maj': [{ frets: [2, 2, 3, 4, 4, 2], barreFret: 2, label: 'F# pestana' }],
  '6:min': [
    { frets: [2, 2, 2, 4, 4, 2], barreFret: 2, label: 'F#m pestana' },
    { frets: [0, 2, 2, 4, 4, 2], barreFret: null, label: 'F#m11 aberto' },
  ],
  '6:m7': [
    { frets: [0, 2, 2, 2, 4, 2], barreFret: null, label: 'F#m7 aberto' },
    { frets: [2, 2, 2, 2, 4, 2], barreFret: 2, label: 'F#m7 pestana' },
  ],
  '6:m7b5': [{ frets: [0, 1, 2, 2, -1, 2], barreFret: null, label: 'F#m7(b5) MPB' }],
  '6:dim': [{ frets: [-1, 1, 2, 1, -1, 2], barreFret: null, label: 'F#dim MPB' }],
  '6:7(b13)': [{ frets: [-1, 3, 3, 2, -1, 2], barreFret: null, label: 'F#7(b13) MPB' }],

  '7:maj': [
    { frets: [3, 3, 0, 0, 2, 3], barreFret: null, label: 'G aberto (pop rock)' },
    { frets: [3, 0, 0, 0, 2, 3], barreFret: null, label: 'G aberto classico' },
    { frets: [3, 3, 4, 5, 5, 3], barreFret: 3, label: 'G pos 3' },
  ],
  '7:add9': [{ frets: [3, 0, 2, 0, 2, 3], barreFret: null, label: 'Gadd9 aberto' }],
  '7:6/9': [{ frets: [0, 0, 2, 0, 2, 3], barreFret: null, label: 'G6/9 aberto MPB' }],
  '7:7': [{ frets: [1, 0, 0, 0, 2, 3], barreFret: null, label: 'G7 aberto' }],
  '7:7(9)': [{ frets: [1, 0, 2, 0, 2, 3], barreFret: null, label: 'G7(9) aberto MPB' }],
  '7:7(b13)': [{ frets: [-1, 4, 4, 3, -1, 3], barreFret: null, label: 'G7(b13) MPB' }],
  '7:maj7': [{ frets: [2, 0, 0, 0, 2, 3], barreFret: null, label: 'G7M aberto' }],
  '7:min': [{ frets: [3, 3, 3, 5, 5, 3], barreFret: 3, label: 'Gm pos 3' }],
  '7:m7': [{ frets: [3, 3, 3, 3, 5, 3], barreFret: 3, label: 'Gm7 pos 3' }],
  '7:m7b5': [{ frets: [-1, 2, 3, 3, -1, 3], barreFret: null, label: 'Gm7(b5) MPB' }],
  '7:dim': [{ frets: [-1, 2, 3, 2, -1, 3], barreFret: null, label: 'Gdim MPB' }],
  '7:sus4': [{ frets: [3, 1, 0, 0, 3, 3], barreFret: null, label: 'Gsus4 aberto' }],

  '8:maj': [{ frets: [4, 4, 5, 6, 6, 4], barreFret: 4, label: 'Ab pos 4' }],
  '8:min': [{ frets: [4, 4, 4, 6, 6, 4], barreFret: 4, label: 'G#m pos 4' }],
  '8:m7': [{ frets: [4, 4, 4, 4, 6, 4], barreFret: 4, label: 'G#m7 pos 4' }],
  '8:m7b5': [{ frets: [-1, 3, 4, 4, -1, 4], barreFret: null, label: 'G#m7(b5) MPB' }],
  '8:dim': [{ frets: [-1, 3, 4, 3, -1, 4], barreFret: null, label: 'G#dim MPB' }],
  '8:7(b13)': [{ frets: [-1, 5, 5, 4, -1, 4], barreFret: null, label: 'Ab7(b13) MPB' }],

  '9:maj': [
    { frets: [0, 2, 2, 2, 0, -1], barreFret: null, label: 'A aberto' },
    { frets: [0, 0, 2, 2, 0, -1], barreFret: null, label: 'Asus2 aberto' },
    { frets: [5, 5, 6, 7, 7, 5], barreFret: 5, label: 'A pos 5' },
  ],
  '9:add9': [{ frets: [0, 0, 2, 2, 0, -1], barreFret: null, label: 'Aadd9 aberto' }],
  '9:6/9': [{ frets: [2, 0, 4, 4, 0, -1], barreFret: null, label: 'A6/9 aberto MPB' }],
  '9:sus2': [{ frets: [0, 0, 2, 2, 0, -1], barreFret: null, label: 'Asus2 aberto' }],
  '9:sus4': [{ frets: [0, 3, 2, 2, 0, -1], barreFret: null, label: 'Asus4 aberto' }],
  '9:7': [{ frets: [0, 2, 0, 2, 0, -1], barreFret: null, label: 'A7 aberto' }],
  '9:7(9)': [{ frets: [0, 0, 0, 2, 0, -1], barreFret: null, label: 'A7(9) aberto MPB' }],
  '9:7(b13)': [{ frets: [1, 2, 0, 2, 0, -1], barreFret: null, label: 'A7(b13) aberto MPB' }],
  '9:maj7': [{ frets: [0, 2, 1, 2, 0, -1], barreFret: null, label: 'A7M aberto' }],
  '9:min': [
    { frets: [0, 1, 2, 2, 0, -1], barreFret: null, label: 'Am aberto' },
    { frets: [5, 5, 5, 7, 7, 5], barreFret: 5, label: 'Am pos 5' },
  ],
  '9:m7': [
    { frets: [0, 1, 0, 2, 0, -1], barreFret: null, label: 'Am7 aberto' },
    { frets: [3, 1, 0, 2, 0, -1], barreFret: null, label: 'Am7 aberto (sol)' },
  ],
  '9:m7b5': [{ frets: [0, 1, 0, 1, 0, -1], barreFret: null, label: 'Am7(b5) aberto MPB' }],
  '9:dim': [{ frets: [-1, 1, 2, 1, 0, -1], barreFret: null, label: 'Adim aberto MPB' }],

  '10:maj': [{ frets: [1, 3, 3, 3, 1, -1], barreFret: 1, label: 'Bb pos 1' }],
  '10:maj7': [{ frets: [1, 3, 2, 3, 1, -1], barreFret: 1, label: 'Bb7M pos 1' }],
  '10:min': [{ frets: [1, 2, 3, 3, 1, -1], barreFret: 1, label: 'Bbm pos 1' }],
  '10:m7': [{ frets: [1, 2, 1, 3, 1, -1], barreFret: 1, label: 'Bbm7 pos 1' }],
  '10:m7b5': [{ frets: [-1, 2, 1, 2, 1, -1], barreFret: null, label: 'Bbm7(b5) MPB' }],
  '10:dim': [{ frets: [-1, 2, 0, 2, 1, -1], barreFret: null, label: 'Bbdim MPB' }],
  '10:7(9)': [{ frets: [-1, 1, 1, 0, 1, -1], barreFret: null, label: 'Bb7(9) MPB' }],

  '11:maj': [
    { frets: [2, 4, 4, 4, 2, -1], barreFret: 2, label: 'B pos 2' },
    { frets: [0, 0, 4, 4, 2, -1], barreFret: null, label: 'Badd11 aberto' },
  ],
  '11:min': [
    { frets: [2, 3, 4, 4, 2, -1], barreFret: 2, label: 'Bm pos 2' },
    { frets: [0, 3, 4, 4, 2, -1], barreFret: null, label: 'Bm11 aberto' },
  ],
  '11:m7': [
    { frets: [2, 3, 2, 4, 2, -1], barreFret: 2, label: 'Bm7 pos 2' },
    { frets: [0, 3, 2, 4, 2, -1], barreFret: null, label: 'Bm7 aberto' },
  ],
  '11:m7b5': [{ frets: [1, 3, 2, 3, 2, -1], barreFret: null, label: 'Bm7(b5) MPB' }],
  '11:dim': [{ frets: [1, 3, 1, 3, 2, -1], barreFret: null, label: 'Bdim MPB' }],
  '11:7': [{ frets: [2, 0, 2, 1, 2, -1], barreFret: null, label: 'B7 aberto' }],
  '11:7(9)': [{ frets: [-1, 2, 2, 1, 2, -1], barreFret: null, label: 'B7(9) MPB' }],
  '11:7(b13)': [{ frets: [0, 0, 2, 1, 2, -1], barreFret: null, label: 'B7(b13) aberto MPB' }],
}

const SLASH_VOICINGS: Record<string, Voicing[]> = {
  '0:maj:4': [{ frets: [0, 1, 0, 2, 3, 0], barreFret: null, label: 'C/E aberto' }],
  '0:maj7:4': [{ frets: [0, 0, 0, 2, 3, 0], barreFret: null, label: 'C7M/E aberto' }],
  '0:maj:7': [{ frets: [0, 1, 0, 2, 3, 3], barreFret: null, label: 'C/G aberto' }],
  '0:add9:7': [{ frets: [3, 3, 0, 2, 3, 3], barreFret: null, label: 'Cadd9/G aberto' }],
  '0:maj7:7': [{ frets: [0, 0, 0, 2, 3, 3], barreFret: null, label: 'C7M/G aberto' }],
  '2:maj:6': [{ frets: [2, 3, 2, 0, 0, 2], barreFret: null, label: 'D/F# aberto' }],
  '2:add9:6': [{ frets: [0, 3, 2, 0, 0, 2], barreFret: null, label: 'D/F# aberto' }],
  '2:maj:9': [{ frets: [2, 3, 2, 0, 0, -1], barreFret: null, label: 'D/A aberto' }],
  '2:min:0': [{ frets: [1, 3, 2, 0, 3, -1], barreFret: null, label: 'Dm/C aberto' }],
  '2:min:5': [{ frets: [1, 3, 2, 3, -1, 1], barreFret: 1, label: 'Dm/F' }],
  '4:maj:8': [{ frets: [0, 0, 1, 2, -1, 4], barreFret: null, label: 'E/G# aberto' }],
  '4:min:2': [{ frets: [0, 0, 0, 0, -1, -1], barreFret: null, label: 'Em/D aberto' }],
  '4:min:11': [{ frets: [0, 0, 0, 2, 2, -1], barreFret: null, label: 'Em/B aberto' }],
  '5:maj:9': [{ frets: [0, 1, 2, 3, 0, -1], barreFret: null, label: 'F/A aberto MPB' }],
  '5:maj7:9': [{ frets: [0, 1, 2, 3, 0, -1], barreFret: null, label: 'F7M/A aberto MPB' }],
  '5:maj:0': [{ frets: [0, 1, 2, 3, 3, -1], barreFret: null, label: 'F/C aberto' }],
  '7:maj:11': [{ frets: [3, 3, 0, 0, 2, -1], barreFret: null, label: 'G/B aberto' }],
  '7:maj7:11': [{ frets: [2, 0, 0, 0, 2, -1], barreFret: null, label: 'G7M/B aberto' }],
  '7:maj:2': [{ frets: [3, 0, 0, 0, -1, -1], barreFret: null, label: 'G/D aberto' }],
  '9:min:7': [{ frets: [0, 1, 2, 2, 0, 3], barreFret: null, label: 'Am/G aberto' }],
  '9:m7:7': [{ frets: [0, 1, 0, 2, 0, 3], barreFret: null, label: 'Am7/G aberto' }],
  '9:min:4': [{ frets: [0, 1, 2, 2, 0, 0], barreFret: null, label: 'Am/E aberto' }],
  '9:maj:1': [{ frets: [0, 2, 2, 2, 4, -1], barreFret: null, label: 'A/C# aberto' }],
  '11:min:9': [{ frets: [2, 3, 4, 4, 0, -1], barreFret: null, label: 'Bm/A aberto' }],
}

function movableFallback(rootPc: number, quality: string): Voicing {
  const fretE = (rootPc - 4 + 12) % 12 || 12
  const fretA = (rootPc - 9 + 12) % 12 || 12
  if (fretA <= fretE && fretA <= 7) {
    const b = fretA
    if (quality === 'm7b5') return { frets: [-1, b + 1, b, b + 1, b, -1], barreFret: null, label: `m7(b5) pos ${b}` }
    if (quality === 'dim') {
      return { frets: [-1, b + 1, b > 0 ? b - 1 : 0, b + 1, b, -1], barreFret: null, label: `dim pos ${b}` }
    }
    const frets: [number, number, number, number, number, number] =
      quality === 'min' || quality === 'm7'
        ? [b, b + 1, quality === 'min' ? b + 2 : b, b + 2, b, -1]
        : ['7', '7(9)', '7(b13)'].includes(quality)
          ? [b, b + 2, b, b + 2, b, -1]
          : quality === 'maj7'
            ? [b, b + 2, b + 1, b + 2, b, -1]
            : [b, b + 2, b + 2, b + 2, b, -1]
    return { frets, barreFret: b, label: `A-shape pos ${b}` }
  }
  const b = Math.min(fretE, 10)
  const frets: [number, number, number, number, number, number] =
    quality === 'min' || quality === 'm7'
      ? [b, b, b, quality === 'min' ? b + 2 : b, b + 2, b]
      : ['7', '7(9)', '7(b13)'].includes(quality)
        ? [b, b, b + 1, b, b + 2, b]
        : [b, b, b + 1, b + 2, b + 2, b]
  return { frets, barreFret: b, label: `E-shape pos ${b}` }
}

function candidateVoicings(chord: ParsedChord): Voicing[] {
  const out: Voicing[] = []
  if (chord.bass && chord.bassPc !== chord.rootPc) {
    const baseQ = chord.quality === 'min' || chord.quality === 'm7' ? 'min' : 'maj'
    const s1 = SLASH_VOICINGS[`${chord.rootPc}:${chord.quality}:${chord.bassPc}`]
    const s2 = SLASH_VOICINGS[`${chord.rootPc}:${baseQ}:${chord.bassPc}`]
    if (s1) out.push(...s1)
    else if (s2) out.push(...s2)
  }
  const exact = OPEN_VOICINGS[`${chord.rootPc}:${chord.quality}`]
  if (exact) out.push(...exact)
  if (out.length === 0) {
    if (chord.quality === '7(9)' || chord.quality === '7(b13)') {
      const fb = OPEN_VOICINGS[`${chord.rootPc}:7`]
      if (fb) out.push(...fb)
    } else if (chord.quality === '6/9') {
      const fb = OPEN_VOICINGS[`${chord.rootPc}:maj7`] ?? OPEN_VOICINGS[`${chord.rootPc}:maj`]
      if (fb) out.push(...fb)
    } else {
      const baseQ = ['min', 'm7', 'dim', 'm7b5'].includes(chord.quality) ? 'min' : 'maj'
      const baseList = OPEN_VOICINGS[`${chord.rootPc}:${baseQ}`]
      if (baseList) out.push(...baseList)
    }
  }
  if (out.length === 0) out.push(movableFallback(chord.rootPc, chord.quality))
  const ergonomic = out.filter(isErgonomicVoicing)
  return ergonomic.length > 0 ? ergonomic : [movableFallback(chord.rootPc, chord.quality)]
}

function voiceLeadingCost(prev: Voicing, curr: Voicing): number {
  const handShift = Math.abs(centerFret(prev) - centerFret(curr)) * 1.4
  const topMove = Math.abs(topMidi(prev) - topMidi(curr)) * 0.55
  const prevP = midiPitches(prev)
  let common = 0
  for (const p of midiPitches(curr)) if (prevP.has(p)) common++
  const commonBonus = common * 0.65
  const openBonus = openStringCount(curr) * 0.35
  const barrePenalty = curr.barreFret !== null ? 0.7 : 0
  return handShift + topMove + barrePenalty - commonBonus - openBonus
}

export function chooseVoicingSequence(chords: ParsedChord[]): Voicing[] {
  if (chords.length === 0) return []
  const layers = chords.map(candidateVoicings)
  const dp: Array<Array<[number, number]>> = []

  dp.push(
    layers[0].map((v) => [
      centerFret(v) * 0.5 - openStringCount(v) * 0.5 + (v.barreFret !== null ? 0.8 : 0),
      -1,
    ]),
  )

  for (let i = 1; i < layers.length; i++) {
    const row: Array<[number, number]> = []
    for (const curr of layers[i]) {
      let bestC = Infinity
      let bestK = 0
      for (let k = 0; k < layers[i - 1].length; k++) {
        const c = dp[i - 1][k][0] + voiceLeadingCost(layers[i - 1][k], curr)
        if (c < bestC) {
          bestC = c
          bestK = k
        }
      }
      row.push([bestC, bestK])
    }
    dp.push(row)
  }

  const lastRow = dp[dp.length - 1]
  let cur = 0
  for (let j = 1; j < lastRow.length; j++) {
    if (lastRow[j][0] < lastRow[cur][0]) cur = j
  }
  const chosen: Voicing[] = [layers[layers.length - 1][cur]]
  for (let i = layers.length - 1; i > 0; i--) {
    cur = dp[i][cur][1]
    chosen.push(layers[i - 1][cur])
  }
  chosen.reverse()
  return chosen
}

// ── Parser de cifra com letra, seções, compasso e capo ──────────────────────────────────────────

function extractChordsFromLine(line: string): [ParsedChord[], boolean] {
  const rawTokens = line
    .trim()
    .split(/[\s|]+/)
    .filter(Boolean)
  if (rawTokens.length === 0) return [[], false]
  const parsed: ParsedChord[] = []
  for (const tok of rawTokens) {
    if (/^\(?x?\d+x?\)?$/i.test(tok)) continue
    const ch = parseChordSymbol(tok)
    if (!ch) return [[], false]
    parsed.push(ch)
  }
  return [parsed, parsed.length > 0]
}

function splitLyricForChords(lyric: string, count: number): string[] {
  if (!lyric || count <= 0) return Array(count).fill('')
  const words = lyric.split(/\s+/).filter(Boolean)
  if (words.length === 0) return Array(count).fill('')
  if (count === 1) return [lyric]
  const per = Math.max(1, Math.floor(words.length / count))
  const out: string[] = []
  let pos = 0
  for (let i = 0; i < count; i++) {
    if (i === count - 1) out.push(words.slice(pos).join(' '))
    else {
      out.push(words.slice(pos, pos + per).join(' '))
      pos += per
    }
  }
  return out
}

function parseTimeSigOption(opt?: TimeSignatureOption): [number, number] | null {
  if (!opt) return null
  if (opt === '3/4') return [3, 4]
  if (opt === '6/8') return [6, 8]
  return [4, 4]
}

export function parseChordSheet(
  text: string,
  overrides?: {
    title?: string
    artist?: string
    bpm?: number
    timeSig?: TimeSignatureOption
    capo?: number
  },
): SongSpec {
  const tsOverride = parseTimeSigOption(overrides?.timeSig)
  const spec: SongSpec = {
    title: overrides?.title?.trim() || 'Versao Acustica',
    artist: overrides?.artist?.trim() || 'Arranjo Acustico',
    bpm: overrides?.bpm ?? 108,
    timeNum: tsOverride ? tsOverride[0] : 4,
    timeDenom: tsOverride ? tsOverride[1] : 4,
    capo: overrides?.capo !== undefined ? Math.max(0, Math.min(9, Math.round(overrides.capo))) : 0,
    measures: [],
  }

  const lines = text.split(/\r?\n/)
  let currentSection = 'Intro'
  let pendingSectionStart = true

  let i = 0
  while (i < lines.length) {
    const raw = lines[i].trim()
    i++
    if (!raw) continue

    const metaM = META_RE.exec(raw)
    if (metaM) {
      const k = metaM[1].toLowerCase()
      const v = metaM[2].trim()
      if (['title', 'titulo', 'título'].includes(k) && !overrides?.title?.trim()) spec.title = v
      else if (['artist', 'artista'].includes(k) && !overrides?.artist?.trim()) spec.artist = v
      else if (['bpm', 'tempo'].includes(k) && !overrides?.bpm) {
        const d = /\d+/.exec(v)
        if (d) spec.bpm = Math.max(40, Math.min(240, Number(d[0])))
      } else if (['time', 'compasso'].includes(k) && !tsOverride) {
        const ts = /(\d+)\s*\/\s*(\d+)/.exec(v)
        if (ts) {
          const num = Number(ts[1])
          const denom = Number(ts[2])
          if ((num === 4 && denom === 4) || (num === 3 && denom === 4) || (num === 6 && denom === 8)) {
            spec.timeNum = num
            spec.timeDenom = denom
          }
        }
      } else if (['capo', 'capotraste'].includes(k) && overrides?.capo === undefined) {
        const d = /\d+/.exec(v)
        if (d) spec.capo = Math.max(0, Math.min(9, Number(d[0])))
      }
      continue
    }

    const secM = SECTION_RE.exec(raw)
    if (secM) {
      currentSection = secM[1].trim()
      pendingSectionStart = true
      continue
    }

    const [chords, isChordLine] = extractChordsFromLine(raw)
    if (isChordLine && chords.length > 0) {
      let lyricLine = ''
      if (i < lines.length) {
        const nxt = lines[i].trim()
        if (nxt && !SECTION_RE.test(nxt) && !META_RE.test(nxt)) {
          const [, nxtIsChord] = extractChordsFromLine(nxt)
          if (!nxtIsChord) {
            lyricLine = nxt
            i++
          }
        }
      }
      const slices = splitLyricForChords(lyricLine, chords.length)
      chords.forEach((ch, idx) => {
        spec.measures.push({
          chord: ch,
          section: currentSection,
          lyric: slices[idx],
          isSectionStart: pendingSectionStart && idx === 0,
        })
      })
      pendingSectionStart = false
    }
  }
  return spec
}

// ── Renderização das 3 ou 4 trilhas em alphaTex v1.8.2 (suporte a 4/4, 3/4 e 6/8) ──────────────

function sanitizeTexText(text: string): string {
  const cleaned = text.replace(/"/g, "'").replace(/\\/g, '').replace(/\s+/g, ' ').trim()
  return cleaned.length > 36 ? cleaned.slice(0, 33).trimEnd() + '...' : cleaned
}

function sectionEnergy(section: string): 'low' | 'medium' | 'high' {
  const s = section.toLowerCase()
  if (/refr|chorus|solo|climax|clímax|outro/.test(s)) return 'high'
  if (/pre|pré|ponte|bridge/.test(s)) return 'medium'
  return 'low'
}

function formatChordGroup(
  notes: Array<[number, number]>,
  duration: number,
  letRing = true,
  beatProps = '',
): string {
  const lr = letRing ? '{lr}' : ''
  if (notes.length === 1) {
    const [s, f] = notes[0]
    return `${f}.${s}${lr}.${duration}${beatProps}`
  }
  const inner = notes.map(([s, f]) => `${f}.${s}${lr}`).join(' ')
  return `(${inner}).${duration}${beatProps}`
}

function renderAcousticRhythmBar(
  measure: MeasureSpec,
  voicing: Voicing,
  style: ArrangementStyle,
  timeSig: [number, number],
  displayChordName?: string,
): string {
  const active = activeStrings(voicing)
  const [bassS, bassF] = active[0]
  const upper = active.length > 1 ? active.slice(1) : active
  const top3 = active.length >= 3 ? active.slice(-3) : active

  const chordLabel = displayChordName || measure.chord.displayName
  const propsParts: string[] = [`ch "${chordLabel}"`]
  const labelBits: string[] = []
  if (measure.isSectionStart && measure.section) labelBits.push(`[${measure.section}]`)
  if (measure.lyric) labelBits.push(measure.lyric)
  if (labelBits.length > 0) propsParts.push(`txt "${sanitizeTexText(labelBits.join(' '))}"`)
  const firstBeatProps = `{${propsParts.join(' ')}}`

  const energy = sectionEnergy(measure.section)
  const useStrum = style === 'strum' || (style === 'hybrid' && energy === 'high')

  const n0 = active[0]
  const n1 = upper[0] ?? n0
  const n2 = upper[1] ?? n1
  const n3 = upper[upper.length - 1] ?? n2
  const upper2 = upper.length >= 2 ? upper.slice(-2) : top3

  if (timeSig[0] === 6 && timeSig[1] === 8) {
    if (useStrum) {
      return [
        formatChordGroup(active, 4, true, firstBeatProps),
        formatChordGroup(top3, 8, true),
        formatChordGroup(active, 8, true),
        formatChordGroup(top3, 8, true),
        formatChordGroup(upper2, 8, true),
      ].join(' ')
    }
    const b1 = formatChordGroup(n2 !== n0 ? [n0, n2] : [n0], 8, true, firstBeatProps)
    const rest = [n1, n2, n3, n2, n1].map(([s, f]) => `${f}.${s}{lr}.8`)
    return [b1, ...rest].join(' ')
  }

  if (timeSig[0] === 3 && timeSig[1] === 4) {
    if (useStrum) {
      return [
        formatChordGroup(active, 4, true, firstBeatProps),
        formatChordGroup(top3, 8, true),
        formatChordGroup(upper2, 8, true),
        formatChordGroup(top3, 8, true),
        formatChordGroup(upper2, 8, true),
      ].join(' ')
    }
    const b1 = formatChordGroup([n0], 8, true, firstBeatProps)
    const rest = [n1, n2, n3, n2, n1].map(([s, f]) => `${f}.${s}{lr}.8`)
    return [b1, ...rest].join(' ')
  }

  if (useStrum) {
    return [
      formatChordGroup(active, 4, true, firstBeatProps),
      `${bassF}.${bassS}{lr}.8`,
      formatChordGroup(top3, 8, true),
      formatChordGroup(active, 8, true),
      formatChordGroup(top3, 8, true),
      formatChordGroup(upper2, 8, true),
      formatChordGroup(top3, 8, true),
    ].join(' ')
  }

  const b1 = formatChordGroup(n2 !== n0 ? [n0, n2] : [n0], 8, true, firstBeatProps)
  const rest = [n1, n2, n3, n1, n2, n3, n2].map(([s, f]) => `${f}.${s}{lr}.8`)
  return [b1, ...rest].join(' ')
}

function bassPosition(midiPitch: number, preferLow = true): [number, number] {
  let p = midiPitch
  while (p < 28) p += 12
  while (p > 52) p -= 12
  const candidates: Array<[number, number]> = []
  for (let idx = 0; idx < BASS_TUNING_TEX.length; idx++) {
    const fret = p - BASS_TUNING_TEX[idx]
    if (fret >= 0 && fret <= 12) candidates.push([idx + 1, fret])
  }
  if (candidates.length === 0) return [4, Math.max(0, Math.min(12, p - 28))]
  candidates.sort((a, b) => {
    const ca = a[1] + (preferLow ? 0 : -a[0] * 0.2)
    const cb = b[1] + (preferLow ? 0 : -b[0] * 0.2)
    return ca !== cb ? ca - cb : b[0] - a[0]
  })
  return candidates[0]
}

function renderBassBar(
  chord: ParsedChord,
  nextChord: ParsedChord | null,
  section: string,
  timeSig: [number, number],
): string {
  const bassPc = chord.bassPc
  const rootMidi = 28 + ((bassPc - 4 + 12) % 12)
  const fifthMidi = rootMidi + 7
  const octaveMidi = rootMidi + 12

  let approachMidi = fifthMidi
  if (nextChord && nextChord.bassPc !== bassPc) {
    let nextMidi = 28 + ((nextChord.bassPc - 4 + 12) % 12)
    if (Math.abs(nextMidi - rootMidi) > 6) {
      nextMidi = nextMidi > rootMidi ? nextMidi - 12 : nextMidi + 12
    }
    approachMidi = nextMidi > rootMidi ? nextMidi - 1 : nextMidi + 1
    if (approachMidi < 28) approachMidi = nextMidi + 2
  }

  const [sRoot, fRoot] = bassPosition(rootMidi)
  const [s5th, f5th] = bassPosition(fifthMidi)
  const [sOct, fOct] = bassPosition(octaveMidi, false)
  const [sApp, fApp] = bassPosition(approachMidi)
  const energy = sectionEnergy(section)

  if (timeSig[0] === 6 && timeSig[1] === 8) {
    if (energy === 'high') {
      return [
        `${fRoot}.${sRoot}.4`,
        `${f5th}.${s5th}.8`,
        `${fOct}.${sOct}.8`,
        `${f5th}.${s5th}.8`,
        `${fApp}.${sApp}.8`,
      ].join(' ')
    }
    return [
      `${fRoot}.${sRoot}.4{d}`,
      `${f5th}.${s5th}.8`,
      `${fOct}.${sOct}.8`,
      `${fApp}.${sApp}.8`,
    ].join(' ')
  }

  if (timeSig[0] === 3 && timeSig[1] === 4) {
    return [
      `${fRoot}.${sRoot}.4`,
      `${f5th}.${s5th}.4`,
      `${fOct}.${sOct}.8`,
      `${fApp}.${sApp}.8`,
    ].join(' ')
  }

  if (energy === 'high') {
    return [
      `${fRoot}.${sRoot}.4`,
      `${fRoot}.${sRoot}.8`,
      `${f5th}.${s5th}.8`,
      `${fOct}.${sOct}.4`,
      `${f5th}.${s5th}.8`,
      `${fApp}.${sApp}.8`,
    ].join(' ')
  }

  return [
    `${fRoot}.${sRoot}.4`,
    `${f5th}.${s5th}.4`,
    `${fRoot}.${sRoot}.8`,
    `${fOct}.${sOct}.8`,
    `${fApp}.${sApp}.4`,
  ].join(' ')
}

function guitarMelodyPos(midiPitch: number, minFret = 2, maxFret = 12): [number, number] {
  let p = midiPitch
  while (p < 57) p += 12
  while (p > 76) p -= 12
  const candidates: Array<[number, number]> = []
  for (const idx of [0, 1, 2]) {
    const fret = p - GUITAR_TUNING_TEX[idx]
    if (fret >= minFret && fret <= maxFret) candidates.push([idx + 1, fret])
  }
  if (candidates.length === 0) {
    for (const idx of [0, 1, 2, 3]) {
      const fret = p - GUITAR_TUNING_TEX[idx]
      if (fret >= 0 && fret <= 15) candidates.push([idx + 1, fret])
    }
  }
  candidates.sort((a, b) => Math.abs(a[1] - 7) - Math.abs(b[1] - 7))
  return candidates[0] ?? [2, 5]
}

function scaleNeighbors(rootPc: number, key: KeyAnalysis): number[] {
  let pool: number[] = []
  for (let m = 60; m <= 76; m++) {
    if (key.pentatonicPcs.includes(m % 12)) pool.push(m)
  }
  if (pool.length < 5) {
    pool = []
    for (let m = 60; m <= 76; m++) {
      if (key.scalePcs.includes(m % 12)) pool.push(m)
    }
  }
  let anchorIdx = 0
  let bestDist = Infinity
  pool.forEach((m, idx) => {
    const d = Math.abs((m % 12) - rootPc)
    if (d < bestDist) {
      bestDist = d
      anchorIdx = idx
    }
  })
  anchorIdx = Math.max(1, Math.min(pool.length - 4, anchorIdx))
  return pool.slice(anchorIdx - 1, anchorIdx + 4)
}

function renderLeadBar(
  chord: ParsedChord,
  key: KeyAnalysis,
  section: string,
  barIndex: number,
  timeSig: [number, number],
): string {
  const [, n1, n2, n3, n4] = scaleNeighbors(chord.rootPc, key)
  const sec = section.toLowerCase()

  const [sA, fA] = guitarMelodyPos(n1, 3, 10)
  const fB = Math.min(14, fA + (n2 - n1))
  const [sC, fC] = guitarMelodyPos(n2, 4, 11)
  const fD = Math.min(15, fC + (n3 - n2))
  const [sE, fE] = guitarMelodyPos(n4, 5, 12)

  if ((timeSig[0] === 6 && timeSig[1] === 8) || (timeSig[0] === 3 && timeSig[1] === 4)) {
    if (sec.includes('solo') || sec.includes('intro')) {
      if (barIndex % 2 === 0) {
        return [`${fA}.${sA}{h}.8`, `${fB}.${sA}.8`, `${fC}.${sC}{sl}.8`, `${fD}.${sC}.8`, `${fE}.${sE}{v}.4`].join(' ')
      }
      return [`${fD}.${sC}{h}.8`, `${fC}.${sC}.8`, `${fD}.${sC}{b (0 2)}.8`, `${fC}.${sC}.8`, `${fA}.${sA}{v}.4`].join(' ')
    }
    if (sec.includes('refr') || sec.includes('chorus')) {
      if (barIndex % 2 === 0) {
        return ['r.4', `${fC}.${sC}{h}.8`, `${fD}.${sC}.8`, `${fE}.${sE}{v}.4`].join(' ')
      }
      return ['r.4', `${fC}.${sC}{sl}.8`, `${fD}.${sC}.8`, `${fE}.${sE}{v}.4`].join(' ')
    }
    if (barIndex % 2 === 0) {
      return timeSig[0] === 6 ? `r.4{d} ${fC}.${sC}{lr}.4{d}` : `r.4 ${fC}.${sC}{lr}.2`
    }
    return ['r.4', `${fA}.${sA}{h}.8`, `${fB}.${sA}.8`, `${fC}.${sC}{v}.4`].join(' ')
  }

  if (sec.includes('solo') || sec.includes('intro')) {
    if (barIndex % 2 === 0) {
      return [
        `${fA}.${sA}{h}.8`,
        `${fB}.${sA}.8`,
        `${fC}.${sC}{sl}.8`,
        `${fD}.${sC}.8`,
        `${fE}.${sE}{v}.4`,
        `${fD}.${sC}{b (0 2)}.8`,
        `${fC}.${sC}.8`,
      ].join(' ')
    }
    return [`${fD}.${sC}{h}.8`, `${fC}.${sC}.8`, `${fB}.${sA}{sl}.8`, `${fA}.${sA}.8`, `${fA}.${sA}{v}.2`].join(' ')
  }

  if (sec.includes('refr') || sec.includes('chorus')) {
    if (barIndex % 2 === 0) {
      return ['r.4', `${fC}.${sC}{h}.8`, `${fD}.${sC}.8`, `${fE}.${sE}{v}.4`, `${fD}.${sC}.4`].join(' ')
    }
    return ['r.2', `${fC}.${sC}{sl}.8`, `${fD}.${sC}.8`, `${fE}.${sE}{v}.4`].join(' ')
  }

  if (barIndex % 2 === 0) return `r.2 ${fC}.${sC}{lr}.2`

  return ['r.2', `${fA}.${sA}{h}.8`, `${fB}.${sA}.8`, `${fC}.${sC}{v}.4`].join(' ')
}

function renderPercussionBar(section: string, timeSig: [number, number]): string {
  const energy = sectionEnergy(section)
  const snare = energy === 'high' ? 'SnareHit' : 'SnareSideStick'

  if (timeSig[0] === 6 && timeSig[1] === 8) {
    return [
      '(KickHit HiHatClosed).8',
      'HiHatClosed.8',
      'HiHatClosed.8',
      `(${snare} HiHatClosed).8`,
      'HiHatClosed.8',
      'HiHatClosed.8',
    ].join(' ')
  }

  if (timeSig[0] === 3 && timeSig[1] === 4) {
    return [
      '(KickHit HiHatClosed).4',
      `(${snare} HiHatClosed).4`,
      'HiHatClosed.8',
      `(${snare} HiHatClosed).8`,
    ].join(' ')
  }

  if (energy === 'high') {
    return [
      '(KickHit HiHatClosed).8',
      'HiHatClosed.8',
      `(${snare} HiHatClosed).8`,
      'HiHatClosed.8',
      '(KickHit HiHatClosed).8',
      '(KickHit HiHatClosed).8',
      `(${snare} HiHatClosed).8`,
      'HiHatClosed.8',
    ].join(' ')
  }
  return [
    '(KickHit HiHatClosed).8',
    'HiHatClosed.8',
    `(${snare} HiHatClosed).8`,
    'HiHatClosed.8',
    '(KickHit HiHatClosed).8',
    'HiHatClosed.8',
    `(${snare} HiHatClosed).8`,
    'HiHatClosed.8',
  ].join(' ')
}

function escapeMeta(text: string): string {
  return text.replace(/"/g, "'").replace(/\\/g, '').trim()
}

export interface BuildFromSpecOptions {
  style?: ArrangementStyle
  capo?: number
  timeSig?: TimeSignatureOption
  includePercussion?: boolean
  /** Compassos pré-renderizados em alphaTex para a Trilha 2 (Baixo) preservando linha original quando não-nulo. */
  overrideBassBars?: Array<string | null>
  /** Compassos pré-renderizados em alphaTex para a Trilha 3 (Riffs/Solos) preservando solo original quando não-nulo. */
  overrideLeadBars?: Array<string | null>
}

export function buildAcousticFromSpec(
  inputSong: SongSpec,
  options?: BuildFromSpecOptions,
): AcousticArrangementResult {
  const style: ArrangementStyle = options?.style ?? 'hybrid'
  const includePercussion = options?.includePercussion ?? false
  const tsOverride = parseTimeSigOption(options?.timeSig)

  const song: SongSpec = {
    ...inputSong,
    timeNum: tsOverride ? tsOverride[0] : inputSong.timeNum,
    timeDenom: tsOverride ? tsOverride[1] : inputSong.timeDenom,
    capo: options?.capo !== undefined ? Math.max(0, Math.min(9, Math.round(options.capo))) : inputSong.capo,
    measures: inputSong.measures.map((m) => ({ ...m })),
  }

  if (song.measures.length === 0) {
    throw new Error('Nenhum acorde válido foi encontrado para gerar o arranjo acústico.')
  }

  const effectiveCapo = Math.max(0, Math.min(9, song.capo))
  song.capo = effectiveCapo

  const key = detectKey(song.measures.map((m) => m.chord))
  const convertedPowerChords: Array<[string, string]> = []
  const seenPairs = new Set<string>()

  song.measures = song.measures.map((m) => {
    const adapted = translatePowerChord(m.chord, key)
    if (m.chord.isPowerChord) {
      const k = `${m.chord.raw}->${adapted.displayName}`
      if (!seenPairs.has(k)) {
        seenPairs.add(k)
        convertedPowerChords.push([m.chord.raw, adapted.displayName])
      }
    }
    return { ...m, chord: adapted }
  })

  // Shapes relativos ao capotraste no Violão Base (`-capo` semitons); `\capo N` mantém o tom real no MIDI!
  const shapeChords = song.measures.map((m) =>
    effectiveCapo > 0 ? transposeChord(m.chord, -effectiveCapo) : m.chord,
  )
  const voicings = chooseVoicingSequence(shapeChords)

  const ts: [number, number] = [song.timeNum, song.timeDenom]
  const rhythmBars: string[] = []
  const bassBars: string[] = []
  const leadBars: string[] = []
  const percBars: string[] = []

  song.measures.forEach((m, i) => {
    const nextChord = i + 1 < song.measures.length ? song.measures[i + 1].chord : null
    const chordLabel = effectiveCapo > 0 ? shapeChords[i].displayName : m.chord.displayName
    rhythmBars.push(renderAcousticRhythmBar(m, voicings[i], style, ts, chordLabel))

    const customBass = options?.overrideBassBars?.[i]
    bassBars.push(customBass && customBass.trim() ? customBass : renderBassBar(m.chord, nextChord, m.section, ts))

    const customLead = options?.overrideLeadBars?.[i]
    leadBars.push(customLead && customLead.trim() ? customLead : renderLeadBar(m.chord, key, m.section, i, ts))

    if (includePercussion) percBars.push(renderPercussionBar(m.section, ts))
  })

  const rhythmHeader = [
    `\\title "${escapeMeta(song.title)}"`,
    `\\artist "${escapeMeta(song.artist)}"`,
    `\\tempo ${song.bpm}`,
    `\\track ("Violao Base (Harmonia Acustica)" "Violao")`,
    `\\staff {score tabs}`,
    `\\instrument 25`,
    `\\tuning (e4 b3 g3 d3 a2 e2)`,
    ...(effectiveCapo > 0 ? [`\\capo ${effectiveCapo}`] : []),
    `\\ks ${key.alphatexKs}`,
    `\\ts (${song.timeNum} ${song.timeDenom})`,
    rhythmBars.join(' |\n') + ' |',
  ]

  const sections = [
    ...rhythmHeader,
    `\\track ("Linha de Baixo" "Baixo")`,
    `\\staff {score tabs}`,
    `\\instrument 33`,
    `\\tuning (g2 d2 a1 e1)`,
    bassBars.join(' |\n') + ' |',
    `\\track ("Segunda Guitarra / Riffs / Solos" "Riffs")`,
    `\\staff {score tabs}`,
    `\\instrument 24`,
    `\\tuning (e4 b3 g3 d3 a2 e2)`,
    leadBars.join(' |\n') + ' |',
  ]

  if (includePercussion) {
    sections.push(
      `\\track ("Percussao Acustica" "Perc")`,
      `\\staff {score}`,
      `\\instrument percussion`,
      `\\articulation defaults`,
      percBars.join(' |\n') + ' |',
    )
  }

  const alphatex = sections.join('\n') + '\n'

  const settings = new Settings()
  const imp = new importer.AlphaTexImporter()
  imp.logErrors = false
  imp.initFromString(alphatex, settings)
  const score = imp.readScore()
  score.finish(settings)

  return {
    song,
    key,
    voicings,
    convertedPowerChords,
    capo: effectiveCapo,
    includePercussion,
    alphatex,
    score,
  }
}

export function buildAcousticArrangement(
  chordSheet: string,
  options?: {
    title?: string
    artist?: string
    bpm?: number
    style?: ArrangementStyle
    capo?: number
    timeSig?: TimeSignatureOption
    includePercussion?: boolean
  },
): AcousticArrangementResult {
  const song = parseChordSheet(chordSheet, options)
  if (song.measures.length === 0) {
    throw new Error('Nenhum acorde válido foi encontrado na cifra fornecida.')
  }
  return buildAcousticFromSpec(song, options)
}

/** Preview rápido (sem compilar o Score) para exibir análise harmônica ao vivo no modal. */
export function previewChordSheet(
  chordSheet: string,
  capoOverride?: number,
): {
  measureCount: number
  key: KeyAnalysis | null
  shapeKeyLabel: string | null
  convertedPowerChords: Array<[string, string]>
  detectedTitle: string
  detectedArtist: string
  detectedBpm: number
  detectedTimeSig: TimeSignatureOption
  detectedCapo: number
} {
  const song = parseChordSheet(chordSheet)
  const detectedTimeSig: TimeSignatureOption =
    song.timeNum === 3 && song.timeDenom === 4
      ? '3/4'
      : song.timeNum === 6 && song.timeDenom === 8
        ? '6/8'
        : '4/4'
  const effectiveCapo = capoOverride !== undefined ? capoOverride : song.capo

  if (song.measures.length === 0) {
    return {
      measureCount: 0,
      key: null,
      shapeKeyLabel: null,
      convertedPowerChords: [],
      detectedTitle: song.title,
      detectedArtist: song.artist,
      detectedBpm: song.bpm,
      detectedTimeSig,
      detectedCapo: song.capo,
    }
  }

  const key = detectKey(song.measures.map((m) => m.chord))
  const shapeKeyLabel =
    effectiveCapo > 0
      ? buildKeyAnalysis((key.tonicPc - effectiveCapo + 12) % 12, key.mode).label
      : null

  const seen = new Set<string>()
  const convertedPowerChords: Array<[string, string]> = []
  for (const m of song.measures) {
    if (m.chord.isPowerChord) {
      const adapted = translatePowerChord(m.chord, key)
      const k = `${m.chord.raw}->${adapted.displayName}`
      if (!seen.has(k)) {
        seen.add(k)
        convertedPowerChords.push([m.chord.raw, adapted.displayName])
      }
    }
  }
  return {
    measureCount: song.measures.length,
    key,
    shapeKeyLabel,
    convertedPowerChords,
    detectedTitle: song.title,
    detectedArtist: song.artist,
    detectedBpm: song.bpm,
    detectedTimeSig,
    detectedCapo: song.capo,
  }
}

export async function createAcousticArrangementFile(
  chordSheet: string,
  options?: {
    title?: string
    artist?: string
    bpm?: number
    style?: ArrangementStyle
    capo?: number
    timeSig?: TimeSignatureOption
    includePercussion?: boolean
    muteRhythmOnOpen?: boolean
  },
): Promise<AcousticArrangementResult> {
  const result = buildAcousticArrangement(chordSheet, options)
  const bytes = exportGp7Bytes(result.score, new Settings())
  const safeName = (result.song.title || 'Versao Acustica').replace(/[/\\:*?"<>|]/g, '').trim() || 'Versao Acustica'
  const meta = await addFile(`${safeName} (Acustico).gp`, bytes.slice().buffer as ArrayBuffer)
  const list = await listFiles()
  if (options?.muteRhythmOnOpen) {
    schedulePendingTrackMute(0)
  }
  store.setState({ files: list, currentFileId: meta.id, error: null })
  return result
}

let pendingMuteTracks: number[] = []

export function schedulePendingTrackMute(trackIndex: number): void {
  if (!pendingMuteTracks.includes(trackIndex)) pendingMuteTracks.push(trackIndex)
}

export function consumePendingTrackMutes(): number[] {
  const out = pendingMuteTracks
  pendingMuteTracks = []
  return out
}
