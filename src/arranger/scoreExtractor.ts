/**
 * Extrator `scoreToAcousticSpec`: lê um `model.Score` já carregado no `AlphaTabApi`
 * (.gp, .gp3–.gp8, .gpx, MusicXML, Capella, alphaTex) e extrai:
 *  - Título, artista, BPM e fórmula de compasso
 *  - Seções reais (`masterBar.section`) ou inferidas dinamicamente pela densidade/estrutura
 *  - Acorde dominante por compasso (detectando power chords distorcidos p/ tradução acústica)
 *  - Linha de baixo original (quando houver trilha de baixo GM 32–39)
 *  - Riffs e solos originais com preservação de hammer-on/pull-off, slide, vibrato e bend
 */
import { Settings, model } from '@coderline/alphatab'
import { exportGp7Bytes } from '../persistence/export'
import { addFile, listFiles } from '../persistence/db'
import { store } from '../editor/store'
import {
  buildAcousticFromSpec,
  detectKey,
  parseChordSymbol,
  schedulePendingTrackMute,
  translatePowerChord,
  type AcousticArrangementResult,
  type ArrangementStyle,
  type KeyAnalysis,
  type MeasureSpec,
  type ParsedChord,
  type SongSpec,
  type TimeSignatureOption,
} from './acousticArranger'

const PC_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const
const STD_GUITAR_TUNING = [64, 59, 55, 50, 45, 40] as const // alphaTex string 1..6
const STD_BASS_TUNING = [43, 38, 33, 28] as const // alphaTex string 1..4

export interface ExtractedTrackRoles {
  harmonicTrackIndices: number[]
  bassTrackIndex: number | null
  leadTrackIndex: number | null
  hadPercussion: boolean
  bassTrackName: string | null
  leadTrackName: string | null
}

export interface ExtractedScoreSpec {
  song: SongSpec
  key: KeyAnalysis
  roles: ExtractedTrackRoles
  /** Compassos de baixo extraídos da trilha original (ou null nos compassos vazios). */
  extractedBassBars: Array<string | null>
  /** Compassos de riff/solo extraídos da trilha solo original (ou null nos compassos vazios). */
  extractedLeadBars: Array<string | null>
  preservedLeadBarCount: number
  preservedBassBarCount: number
  convertedPowerChords: Array<[string, string]>
  detectedTimeSig: TimeSignatureOption
}

export interface AdaptScoreOptions {
  style?: ArrangementStyle
  capo?: number
  timeSig?: TimeSignatureOption
  includePercussion?: boolean
  preserveOriginalLead?: boolean
  preserveOriginalBass?: boolean
  muteRhythmOnOpen?: boolean
}

function noteMidiPitch(note: model.Note, staff: model.Staff): number {
  const rv = (note as unknown as { realValue?: number }).realValue
  if (typeof rv === 'number' && Number.isFinite(rv) && rv > 0) return rv
  const tuning = staff.stringTuning?.tunings ?? staff.tuning ?? []
  // alphaTab Note.string: 1 = corda mais grave (último índice de tuning), N = corda mais aguda (índice 0)
  const idx = tuning.length - note.string
  const open = tuning[idx]
  if (typeof open === 'number' && Number.isFinite(open)) {
    return open + note.fret + (staff.capo ?? 0)
  }
  return 60
}

function isBassTrack(track: model.Track): boolean {
  const staff = track.staves[0]
  if (!staff || staff.isPercussion || track.playbackInfo.primaryChannel === 9) return false
  const prog = track.playbackInfo.program
  if (prog >= 32 && prog <= 39) return true
  const name = (track.name || '').toLowerCase()
  if (/\b(bass|baixo|contrabaixo)\b/.test(name)) return true
  const tuning = staff.stringTuning?.tunings ?? staff.tuning ?? []
  if (tuning.length >= 4 && tuning.length <= 5 && Math.min(...tuning) <= 35) return true
  return false
}

function analyzeTrackProfile(track: model.Track): {
  noteCount: number
  avgNotesPerActiveBeat: number
  avgPitch: number
  highPitchRatio: number
  techniqueCount: number
  chordAnnotationCount: number
} {
  const staff = track.staves[0]
  if (!staff) {
    return {
      noteCount: 0,
      avgNotesPerActiveBeat: 0,
      avgPitch: 60,
      highPitchRatio: 0,
      techniqueCount: 0,
      chordAnnotationCount: 0,
    }
  }
  let noteCount = 0
  let activeBeats = 0
  let pitchSum = 0
  let highCount = 0
  let techniqueCount = 0
  let chordAnnotationCount = 0

  for (const bar of staff.bars) {
    const voice = bar.voices[0]
    if (!voice) continue
    for (const beat of voice.beats) {
      if (beat.chordId || beat.chord) chordAnnotationCount++
      if (beat.isRest || beat.notes.length === 0) continue
      activeBeats++
      for (const n of beat.notes) {
        if (n.isDead) continue
        noteCount++
        const p = noteMidiPitch(n, staff)
        pitchSum += p
        if (p >= 62) highCount++
        if (
          n.isHammerPullOrigin ||
          n.slideOutType !== model.SlideOutType.None ||
          n.vibrato !== model.VibratoType.None ||
          n.hasBend
        ) {
          techniqueCount++
        }
      }
    }
  }

  return {
    noteCount,
    avgNotesPerActiveBeat: activeBeats > 0 ? noteCount / activeBeats : 0,
    avgPitch: noteCount > 0 ? pitchSum / noteCount : 60,
    highPitchRatio: noteCount > 0 ? highCount / noteCount : 0,
    techniqueCount,
    chordAnnotationCount,
  }
}

export function classifyScoreTracks(score: model.Score): ExtractedTrackRoles {
  let bassTrackIndex: number | null = null
  let hadPercussion = false
  const nonBass: Array<{ index: number; track: model.Track; profile: ReturnType<typeof analyzeTrackProfile> }> = []

  score.tracks.forEach((track, idx) => {
    const staff = track.staves[0]
    if (!staff) return
    if (staff.isPercussion || track.playbackInfo.primaryChannel === 9) {
      hadPercussion = true
      return
    }
    if (isBassTrack(track)) {
      if (bassTrackIndex === null) bassTrackIndex = idx
      return
    }
    const profile = analyzeTrackProfile(track)
    if (profile.noteCount > 0 || profile.chordAnnotationCount > 0) {
      nonBass.push({ index: idx, track, profile })
    }
  })

  if (nonBass.length === 0) {
    return {
      harmonicTrackIndices: bassTrackIndex !== null ? [bassTrackIndex] : [],
      bassTrackIndex,
      leadTrackIndex: null,
      hadPercussion,
      bassTrackName: bassTrackIndex !== null ? score.tracks[bassTrackIndex].name : null,
      leadTrackName: null,
    }
  }

  if (nonBass.length === 1) {
    const only = nonBass[0]
    const hasLeadActivity = only.profile.techniqueCount > 0 || only.profile.highPitchRatio >= 0.35
    return {
      harmonicTrackIndices: [only.index],
      bassTrackIndex,
      leadTrackIndex: hasLeadActivity ? only.index : null,
      hadPercussion,
      bassTrackName: bassTrackIndex !== null ? score.tracks[bassTrackIndex].name : null,
      leadTrackName: hasLeadActivity ? only.track.name : null,
    }
  }

  // Múltiplas trilhas melódicas/harmônicas: eleger a melhor trilha de Solo/Riffs e as trilhas harmônicas
  const leadScored = nonBass
    .map((item) => {
      const name = (item.track.name || '').toLowerCase()
      let leadScore = 0
      if (/solo|lead|melod|riff|vocal|guit.*2|overdrive|dist/.test(name)) leadScore += 4
      if (/rhythm|base|acoust|viol|chord|piano|pad/.test(name)) leadScore -= 2
      if (item.profile.avgNotesPerActiveBeat <= 1.65) leadScore += 3
      leadScore += item.profile.highPitchRatio * 3
      leadScore += Math.min(4, item.profile.techniqueCount * 0.4)
      return { ...item, leadScore }
    })
    .sort((a, b) => b.leadScore - a.leadScore)

  const leadCandidate = leadScored[0]
  const leadTrackIndex = leadCandidate.leadScore >= 1.5 ? leadCandidate.index : null

  const harmonicTrackIndices = nonBass
    .filter((item) => item.index !== leadTrackIndex)
    .map((item) => item.index)
  if (harmonicTrackIndices.length === 0) harmonicTrackIndices.push(nonBass[0].index)

  return {
    harmonicTrackIndices,
    bassTrackIndex,
    leadTrackIndex,
    hadPercussion,
    bassTrackName: bassTrackIndex !== null ? score.tracks[bassTrackIndex].name : null,
    leadTrackName: leadTrackIndex !== null ? score.tracks[leadTrackIndex].name : null,
  }
}

// ── Inferência de Acorde por Compasso ───────────────────────────────────────────────────────────

interface ChordTemplate {
  quality: string
  suffix: string
  intervals: readonly number[]
}

const CHORD_TEMPLATES: readonly ChordTemplate[] = [
  { quality: 'maj', suffix: '', intervals: [0, 4, 7] },
  { quality: 'min', suffix: 'm', intervals: [0, 3, 7] },
  { quality: '7', suffix: '7', intervals: [0, 4, 7, 10] },
  { quality: 'maj7', suffix: '7M', intervals: [0, 4, 7, 11] },
  { quality: 'm7', suffix: 'm7', intervals: [0, 3, 7, 10] },
  { quality: 'm7b5', suffix: 'm7(b5)', intervals: [0, 3, 6, 10] },
  { quality: 'dim', suffix: 'dim', intervals: [0, 3, 6] },
  { quality: 'sus4', suffix: 'sus4', intervals: [0, 5, 7] },
  { quality: 'sus2', suffix: 'sus2', intervals: [0, 2, 7] },
  { quality: 'add9', suffix: 'add9', intervals: [0, 2, 4, 7] },
]

function inferChordForBar(
  score: model.Score,
  barIndex: number,
  roles: ExtractedTrackRoles,
): ParsedChord | null {
  // 1. Checar se há cifra/acorde anotado diretamente em algum beat do compasso
  for (const tIdx of roles.harmonicTrackIndices) {
    const bar = score.tracks[tIdx]?.staves[0]?.bars[barIndex]
    const voice = bar?.voices[0]
    if (!voice) continue
    for (const beat of voice.beats) {
      const chordName = beat.chord?.name || beat.chordId
      if (chordName) {
        const parsed = parseChordSymbol(chordName)
        if (parsed) return parsed
      }
    }
  }

  // 2. Coletar histograma ponderado de pitch classes + nota mais grave (baixo)
  const pcWeights = new Array<number>(12).fill(0)
  let lowestMidi = Infinity
  let lowestBassMidi = Infinity
  let totalWeight = 0

  const sourceIndices = [
    ...roles.harmonicTrackIndices,
    ...(roles.bassTrackIndex !== null ? [roles.bassTrackIndex] : []),
  ]

  for (const tIdx of sourceIndices) {
    const track = score.tracks[tIdx]
    const staff = track?.staves[0]
    const bar = staff?.bars[barIndex]
    const voice = bar?.voices[0]
    if (!staff || !voice) continue
    const isBass = tIdx === roles.bassTrackIndex

    voice.beats.forEach((beat, bIdx) => {
      if (beat.isRest || beat.notes.length === 0) return
      const beatWeight = (bIdx === 0 ? 1.8 : 1.0) * (isBass ? 1.3 : 1.0)
      for (const n of beat.notes) {
        if (n.isDead) continue
        const midi = noteMidiPitch(n, staff)
        const pc = ((midi % 12) + 12) % 12
        pcWeights[pc] += beatWeight
        totalWeight += beatWeight
        if (midi < lowestMidi) lowestMidi = midi
        if (isBass && midi < lowestBassMidi) lowestBassMidi = midi
      }
    })
  }

  if (totalWeight === 0) return null

  const bassMidi = lowestBassMidi < Infinity ? lowestBassMidi : lowestMidi
  const bassPc = ((bassMidi % 12) + 12) % 12

  // 3. Detectar Power Chord puro (ex: guitarra distorcida tocando só tônica + 5ª, sem terça)
  const activePcs = pcWeights
    .map((w, pc) => ({ pc, w }))
    .filter((x) => x.w >= totalWeight * 0.12)
    .sort((a, b) => b.w - a.w)

  if (activePcs.length === 2) {
    const a = activePcs[0].pc
    const b = activePcs[1].pc
    const diffAB = (b - a + 12) % 12
    const diffBA = (a - b + 12) % 12
    if (diffAB === 7) {
      return parseChordSymbol(`${PC_NAMES[a]}5`)
    }
    if (diffBA === 7) {
      return parseChordSymbol(`${PC_NAMES[b]}5`)
    }
  }

  // 4. Pontuar templates de acordes contra o histograma do compasso
  let bestScore = -1e9
  let bestRootPc = bassPc
  let bestTemplate: ChordTemplate = CHORD_TEMPLATES[0]

  for (let rootPc = 0; rootPc < 12; rootPc++) {
    for (const tpl of CHORD_TEMPLATES) {
      const chordSet = new Set(tpl.intervals.map((i) => (rootPc + i) % 12))
      let inChord = 0
      let outChord = 0
      for (let pc = 0; pc < 12; pc++) {
        if (chordSet.has(pc)) inChord += pcWeights[pc]
        else outChord += pcWeights[pc]
      }
      // Cobertura das notas essenciais da tríade (evita escolher acordes de 4 notas sem evidência)
      const presentCount = tpl.intervals.filter((i) => pcWeights[(rootPc + i) % 12] > 0).length
      const coverage = presentCount / tpl.intervals.length
      const rootBonus = rootPc === bassPc ? 1.4 : chordSet.has(bassPc) ? 0.45 : -0.6
      const complexityPenalty = tpl.intervals.length > 3 ? 0.35 : 0
      const scoreVal = inChord * 2.0 - outChord * 1.35 + coverage * 1.8 + rootBonus - complexityPenalty

      if (scoreVal > bestScore) {
        bestScore = scoreVal
        bestRootPc = rootPc
        bestTemplate = tpl
      }
    }
  }

  const rootName = PC_NAMES[bestRootPc]
  const bassName = bassPc !== bestRootPc ? PC_NAMES[bassPc] : null
  const symbol = `${rootName}${bestTemplate.suffix}${bassName ? `/${bassName}` : ''}`
  return parseChordSymbol(symbol) ?? parseChordSymbol(`${rootName}${bestTemplate.suffix}`)
}

// ── Serialização Fiel de Compassos (Riffs/Solos & Baixo) para alphaTex v1.8.2 ───────────────────

function durationToDenom(dur: model.Duration): number {
  switch (dur) {
    case model.Duration.Whole:
      return 1
    case model.Duration.Half:
      return 2
    case model.Duration.Quarter:
      return 4
    case model.Duration.Eighth:
      return 8
    case model.Duration.Sixteenth:
      return 16
    case model.Duration.ThirtySecond:
      return 32
    default:
      return 8
  }
}

function mapPitchToTuning(
  midiPitch: number,
  tuningTex: readonly number[],
  preferredAnchorFret: number,
  maxFret = 19,
): [number, number] {
  const minOpen = Math.min(...tuningTex)
  const maxPlayable = Math.max(...tuningTex) + maxFret
  let p = midiPitch
  while (p < minOpen) p += 12
  while (p > maxPlayable) p -= 12

  const candidates: Array<[number, number]> = []
  for (let idx = 0; idx < tuningTex.length; idx++) {
    const fret = p - tuningTex[idx]
    if (fret >= 0 && fret <= maxFret) candidates.push([idx + 1, fret])
  }
  if (candidates.length === 0) return [tuningTex.length, 0]
  candidates.sort((a, b) => Math.abs(a[1] - preferredAnchorFret) - Math.abs(b[1] - preferredAnchorFret))
  return candidates[0]
}

function isStandardTuning(staff: model.Staff, target: readonly number[]): boolean {
  const t = staff.stringTuning?.tunings ?? staff.tuning ?? []
  return t.length === target.length && t.every((v, i) => v === target[i]) && (staff.capo ?? 0) === 0
}

function serializeBarToAlphaTex(
  bar: model.Bar,
  staff: model.Staff,
  targetTuningTex: readonly number[],
  mode: 'lead' | 'bass',
): string | null {
  const voice = bar.voices[0]
  if (!voice || voice.beats.length === 0) return null

  const activeNotes = voice.beats.flatMap((b) => (b.isRest ? [] : b.notes.filter((n) => !n.isDead)))
  if (activeNotes.length === 0) return null

  // No modo lead: se o compasso for apenas acordes cheios (média >= 3 notas simultâneas e sem técnicas),
  // deixar o gerador acústico criar fills limpos para não duplicar o Violão Base!
  if (mode === 'lead') {
    const nonRestBeats = voice.beats.filter((b) => !b.isRest && b.notes.length > 0)
    const avgSimul = activeNotes.length / Math.max(1, nonRestBeats.length)
    const hasTech = activeNotes.some(
      (n) =>
        n.isHammerPullOrigin ||
        n.slideOutType !== model.SlideOutType.None ||
        n.vibrato !== model.VibratoType.None ||
        n.hasBend,
    )
    if (avgSimul >= 3 && !hasTech) return null
  }

  const sameTuning = isStandardTuning(staff, targetTuningTex)
  const stringCount = targetTuningTex.length
  let anchorFret = mode === 'lead' ? 7 : 3

  const tokens: string[] = []
  let hadSoundedPrev = false

  for (const beat of voice.beats) {
    if (beat.graceType !== model.GraceType.None) continue
    const denom = durationToDenom(beat.duration)
    const beatProps: string[] = []
    if (beat.dots > 0) beatProps.push('d')
    if (beat.tupletNumerator === 3 && beat.tupletDenominator === 2) beatProps.push('tu 3')
    const beatPropStr = beatProps.length > 0 ? `{${beatProps.join(' ')}}` : ''

    const validNotes = beat.isRest ? [] : beat.notes.filter((n) => !n.isDead)
    if (validNotes.length === 0) {
      tokens.push(`r.${denom}${beatPropStr}`)
      hadSoundedPrev = false
      continue
    }

    // No baixo, manter monofônico (nota mais grave); no lead, até 2 notas (melodia / double-stops)
    const pickedNotes =
      mode === 'bass'
        ? [validNotes.reduce((low, n) => (noteMidiPitch(n, staff) < noteMidiPitch(low, staff) ? n : low))]
        : validNotes.slice(0, 2)

    const usedStrings = new Set<number>()
    const noteParts: string[] = []

    for (const n of pickedNotes) {
      let texStr: number
      let fret: number

      if (sameTuning && n.string >= 1 && n.string <= stringCount) {
        // alphaTab Note.string (1=grave..N=aguda) -> alphaTex string (1=aguda..N=grave)
        texStr = stringCount - n.string + 1
        fret = Math.max(0, Math.min(22, n.fret))
      } else {
        const midi = noteMidiPitch(n, staff)
        const mapped = mapPitchToTuning(midi, targetTuningTex, anchorFret, mode === 'bass' ? 12 : 19)
        texStr = mapped[0]
        fret = mapped[1]
      }

      if (usedStrings.has(texStr)) continue
      usedStrings.add(texStr)
      if (fret > 0) anchorFret = fret

      // Tie só é emitido se houve nota imediatamente anterior no mesmo compasso
      if (n.isTieDestination && hadSoundedPrev) {
        noteParts.push(`-.${texStr}`)
        continue
      }

      const nProps: string[] = []
      if (mode === 'lead') {
        if (n.isHammerPullOrigin) nProps.push('h')
        if (n.slideOutType === model.SlideOutType.Legato) nProps.push('sl')
        else if (n.slideOutType === model.SlideOutType.Shift) nProps.push('s')
        if (n.vibrato !== model.VibratoType.None) nProps.push('v')
        if (n.hasBend) {
          const maxVal = n.bendPoints
            ? Math.max(...n.bendPoints.map((p) => p.value), 2)
            : 4
          const clamped = maxVal >= 4 ? 4 : 2
          nProps.push(`b (0 ${clamped})`)
        }
        if (n.isLetRing) nProps.push('lr')
      }
      const nPropStr = nProps.length > 0 ? `{${nProps.join(' ')}}` : ''
      noteParts.push(`${fret}.${texStr}${nPropStr}`)
    }

    if (noteParts.length === 0) {
      tokens.push(`r.${denom}${beatPropStr}`)
      hadSoundedPrev = false
    } else if (noteParts.length === 1) {
      tokens.push(`${noteParts[0]}.${denom}${beatPropStr}`)
      hadSoundedPrev = true
    } else {
      tokens.push(`(${noteParts.join(' ')}).${denom}${beatPropStr}`)
      hadSoundedPrev = true
    }
  }

  return tokens.length > 0 ? tokens.join(' ') : null
}

// ── Inferência de Seções (quando o arquivo não tiver MasterBar.section) ─────────────────────────

function inferSectionNames(
  score: model.Score,
  barCount: number,
  roles: ExtractedTrackRoles,
  extractedLeadBars: Array<string | null>,
): Array<{ section: string; isStart: boolean }> {
  // 1. Verificar se o Score original já possui marcadores de seção
  const explicit: Array<string | null> = score.masterBars.map((mb) => {
    const label = mb.section?.text?.trim() || mb.section?.marker?.trim() || ''
    return label || null
  })
  const hasAnyExplicit = explicit.some(Boolean)

  if (hasAnyExplicit) {
    let current = 'Intro'
    return explicit.map((label, idx) => {
      if (label) {
        current = label
        return { section: current, isStart: true }
      }
      return { section: current, isStart: idx === 0 }
    })
  }

  // 2. Inferir seções em blocos de 4 compassos pela densidade harmônica e atividade do Solo/Lead
  const densities: number[] = []
  for (let b = 0; b < barCount; b++) {
    let count = 0
    for (const tIdx of roles.harmonicTrackIndices) {
      const voice = score.tracks[tIdx]?.staves[0]?.bars[b]?.voices[0]
      if (!voice) continue
      for (const beat of voice.beats) {
        if (!beat.isRest) count += beat.notes.length
      }
    }
    densities.push(count)
  }
  const avgDensity = densities.reduce((a, b) => a + b, 0) / Math.max(1, densities.length)

  const out: Array<{ section: string; isStart: boolean }> = []
  let verseNum = 1
  for (let start = 0; start < barCount; start += 4) {
    const end = Math.min(barCount, start + 4)
    const len = end - start
    const blockDensity = densities.slice(start, end).reduce((a, b) => a + b, 0) / Math.max(1, len)
    const leadActive = extractedLeadBars.slice(start, end).filter(Boolean).length

    let name: string
    if (start === 0 && barCount > 4) {
      name = 'Intro'
    } else if (leadActive >= Math.ceil(len * 0.75) && start >= 8) {
      name = 'Solo'
    } else if (blockDensity >= avgDensity * 1.1) {
      name = 'Refrao'
    } else {
      name = `Verso ${verseNum++}`
    }

    for (let b = start; b < end; b++) {
      out.push({ section: name, isStart: b === start })
    }
  }
  return out
}

// ── API Pública do Extrator ─────────────────────────────────────────────────────────────────────

export function scoreToAcousticSpec(score: model.Score): ExtractedScoreSpec {
  const barCount = score.masterBars.length
  if (barCount === 0) {
    throw new Error('A tablatura carregada não possui compassos.')
  }

  const roles = classifyScoreTracks(score)
  const firstMb = score.masterBars[0]
  const rawNum = firstMb?.timeSignatureNumerator || 4
  const rawDenom = firstMb?.timeSignatureDenominator || 4
  const detectedTimeSig: TimeSignatureOption =
    rawNum === 3 && rawDenom === 4
      ? '3/4'
      : rawNum === 6 && rawDenom === 8
        ? '6/8'
        : '4/4'
  const [timeNum, timeDenom] =
    detectedTimeSig === '3/4' ? [3, 4] : detectedTimeSig === '6/8' ? [6, 8] : [4, 4]

  // Extrair compassos de baixo e de lead/solo originais
  const extractedBassBars: Array<string | null> = []
  const extractedLeadBars: Array<string | null> = []

  const bassStaff = roles.bassTrackIndex !== null ? score.tracks[roles.bassTrackIndex]?.staves[0] ?? null : null
  const leadStaff = roles.leadTrackIndex !== null ? score.tracks[roles.leadTrackIndex]?.staves[0] ?? null : null

  for (let b = 0; b < barCount; b++) {
    const bassBar = bassStaff?.bars[b]
    extractedBassBars.push(
      bassBar && bassStaff ? serializeBarToAlphaTex(bassBar, bassStaff, STD_BASS_TUNING, 'bass') : null,
    )
    const leadBar = leadStaff?.bars[b]
    extractedLeadBars.push(
      leadBar && leadStaff ? serializeBarToAlphaTex(leadBar, leadStaff, STD_GUITAR_TUNING, 'lead') : null,
    )
  }

  // Extrair acorde dominante por compasso (com herança em compassos vazios)
  const rawChords: Array<ParsedChord | null> = []
  for (let b = 0; b < barCount; b++) {
    rawChords.push(inferChordForBar(score, b, roles))
  }
  const firstValid = rawChords.find((c): c is ParsedChord => c !== null) ?? parseChordSymbol('G')!
  let lastChord = firstValid
  const filledChords: ParsedChord[] = rawChords.map((c) => {
    if (c) {
      lastChord = c
      return c
    }
    return lastChord
  })

  const key = detectKey(filledChords)
  const convertedPowerChords: Array<[string, string]> = []
  const seenPower = new Set<string>()
  for (const ch of filledChords) {
    if (ch.isPowerChord) {
      const adapted = translatePowerChord(ch, key)
      const k = `${ch.raw}->${adapted.displayName}`
      if (!seenPower.has(k)) {
        seenPower.add(k)
        convertedPowerChords.push([ch.raw, adapted.displayName])
      }
    }
  }

  const sectionMap = inferSectionNames(score, barCount, roles, extractedLeadBars)
  const measures: MeasureSpec[] = filledChords.map((chord, idx) => ({
    chord,
    section: sectionMap[idx].section,
    lyric: '',
    isSectionStart: sectionMap[idx].isStart,
  }))

  const baseTitle = score.title?.trim() || 'Tablatura'
  const song: SongSpec = {
    title: `${baseTitle} (Versao Acustica)`,
    artist: score.artist?.trim() || 'Adaptacao Acustica',
    bpm: score.tempo > 0 ? Math.max(40, Math.min(240, Math.round(score.tempo))) : 108,
    timeNum,
    timeDenom,
    capo: 0,
    measures,
  }

  return {
    song,
    key,
    roles,
    extractedBassBars,
    extractedLeadBars,
    preservedLeadBarCount: extractedLeadBars.filter(Boolean).length,
    preservedBassBarCount: extractedBassBars.filter(Boolean).length,
    convertedPowerChords,
    detectedTimeSig,
  }
}

export function buildAcousticFromScore(
  score: model.Score,
  options?: AdaptScoreOptions,
): AcousticArrangementResult & { extracted: ExtractedScoreSpec } {
  const extracted = scoreToAcousticSpec(score)
  const preserveLead = options?.preserveOriginalLead ?? true
  const preserveBass = options?.preserveOriginalBass ?? true

  // Só reutilizar compassos originais de baixo/lead se a fórmula de compasso não tiver sido sobrescrita
  const tsUnchanged = !options?.timeSig || options.timeSig === extracted.detectedTimeSig

  const result = buildAcousticFromSpec(extracted.song, {
    style: options?.style ?? 'hybrid',
    capo: options?.capo ?? 0,
    timeSig: options?.timeSig ?? extracted.detectedTimeSig,
    includePercussion: options?.includePercussion ?? extracted.roles.hadPercussion,
    overrideBassBars: preserveBass && tsUnchanged ? extracted.extractedBassBars : undefined,
    overrideLeadBars: preserveLead && tsUnchanged ? extracted.extractedLeadBars : undefined,
  })

  return { ...result, extracted }
}

/**
 * Adapta a tablatura atualmente carregada no `AlphaTabApi` para uma nova faixa no IndexedDB
 * (`"<Nome Original> (Versão Acústica).gp"`), sem sobrescrever o arquivo original, e abre no player.
 */
export async function adaptCurrentScoreToAcoustic(
  options?: AdaptScoreOptions,
): Promise<AcousticArrangementResult & { extracted: ExtractedScoreSpec }> {
  const { api, currentFileId, files } = store.getState()
  const score = api?.score
  if (!score) {
    throw new Error('Nenhuma tablatura carregada no player para adaptar.')
  }

  const adapted = buildAcousticFromScore(score, options)
  const bytes = exportGp7Bytes(adapted.score, new Settings())

  const currentMeta = files.find((f) => f.id === currentFileId)
  const rawBase = currentMeta
    ? currentMeta.name.replace(/\.(gp[3-8]?|gpx|musicxml|mxl|xml|capx?|alphatab)$/i, '')
    : score.title?.trim() || 'Tablatura'
  const safeBase = rawBase.replace(/[/\\:*?"<>|]/g, '').trim() || 'Tablatura'
  const fileName = `${safeBase} (Versao Acustica).gp`

  const meta = await addFile(fileName, bytes.slice().buffer as ArrayBuffer)
  const list = await listFiles()
  if (options?.muteRhythmOnOpen) {
    schedulePendingTrackMute(0)
  }
  store.setState({ files: list, currentFileId: meta.id, error: null })
  return adapted
}
