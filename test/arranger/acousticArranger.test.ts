import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { Settings, importer, exporter, midi, model } from '@coderline/alphatab'
import {
  MPB_6_8_EXAMPLE,
  POP_ROCK_BR_2000S_EXAMPLE,
  buildAcousticArrangement,
  isErgonomicVoicing,
  parseChordSymbol,
  previewChordSheet,
} from '../../src/arranger/acousticArranger'
import {
  buildAcousticFromScore,
  scoreToAcousticSpec,
} from '../../src/arranger/scoreExtractor'

function generateMidiInfo(score: model.Score, settings: Settings): { count: number; channels: number[] } {
  const midiFile = new midi.MidiFile()
  const handler = new midi.AlphaSynthMidiFileHandler(midiFile)
  const gen = new midi.MidiFileGenerator(score, settings, handler)
  gen.generate()
  const channels = new Set<number>()
  for (const ev of midiFile.events) {
    const ch = (ev as unknown as { channel?: number }).channel
    if (typeof ch === 'number') channels.add(ch)
  }
  return { count: midiFile.events.length, channels: [...channels].sort((a, b) => a - b) }
}

describe('acousticArranger — Versão Acústica Completa (3/4 trilhas, Capo, 3/4, 6/8, MPB)', () => {
  it('detecta tom, campo harmônico e traduz power chords em cifra Pop Rock BR anos 2000', () => {
    const prev = previewChordSheet(POP_ROCK_BR_2000S_EXAMPLE)
    expect(prev.measureCount).toBe(28)
    expect(prev.detectedTimeSig).toBe('4/4')
    expect(prev.key?.tonicName).toBe('G')
    expect(prev.key?.mode).toBe('major')
    expect(prev.key?.harmonicField).toContain('Em')
    expect(prev.key?.harmonicField).toContain('C')

    const map = new Map(prev.convertedPowerChords)
    expect(map.get('G5')).toBe('G')
    expect(map.get('D5')).toBe('D')
    expect(map.get('E5')).toBe('Em7')
    expect(map.get('C5')).toBe('Cadd9')
  })

  it('gera 3 trilhas sincronizadas com ergonomia estrita, técnicas, round-trip GP7 e MIDI válido', () => {
    const result = buildAcousticArrangement(POP_ROCK_BR_2000S_EXAMPLE, { style: 'hybrid' })
    const { score, voicings } = result

    for (const v of voicings) expect(isErgonomicVoicing(v)).toBe(true)

    expect(score.title).toBe('Dias de Sol (Acustico 2000s)')
    expect(score.tempo).toBe(108)
    expect(score.tracks).toHaveLength(3)
    expect(score.masterBars).toHaveLength(28)

    const [rhythm, bass, lead] = score.tracks
    expect(rhythm.name).toContain('Violao Base')
    expect(rhythm.playbackInfo.program).toBe(25)
    expect(rhythm.staves[0].stringTuning.tunings).toEqual([64, 59, 55, 50, 45, 40])
    expect(rhythm.staves[0].bars).toHaveLength(28)

    expect(bass.name).toContain('Baixo')
    expect(bass.playbackInfo.program).toBe(33)
    expect(bass.staves[0].stringTuning.tunings).toEqual([43, 38, 33, 28])
    expect(bass.staves[0].bars).toHaveLength(28)

    expect(lead.name).toContain('Segunda Guitarra')
    expect(lead.playbackInfo.program).toBe(24)
    expect(lead.staves[0].stringTuning.tunings).toEqual([64, 59, 55, 50, 45, 40])
    expect(lead.staves[0].bars).toHaveLength(28)

    const leadNotes = lead.staves[0].bars.flatMap((bar) =>
      bar.voices[0].beats.flatMap((beat) => beat.notes),
    )
    expect(leadNotes.some((n) => n.isHammerPullOrigin)).toBe(true)
    expect(leadNotes.some((n) => n.slideOutType !== model.SlideOutType.None)).toBe(true)
    expect(leadNotes.some((n) => n.vibrato !== model.VibratoType.None)).toBe(true)
    expect(leadNotes.some((n) => n.hasBend)).toBe(true)

    const settings = new Settings()
    const gp7Bytes = new exporter.Gp7Exporter().export(score, settings)
    const reloaded = importer.ScoreLoader.loadScoreFromBytes(gp7Bytes, settings)
    reloaded.finish(settings)
    expect(reloaded.tracks).toHaveLength(3)
    expect(reloaded.masterBars).toHaveLength(28)
    expect(generateMidiInfo(reloaded, settings).count).toBeGreaterThan(500)
  })

  it('suporta Capotraste (0..9): transpõe shapes mantendo tom real no MIDI e preserva capo no GP7', () => {
    const sheet = 'Title: Balada em La\nBPM: 100\n[Verso]\nA  E  F#m  D'
    const prev = previewChordSheet(sheet, 2)
    expect(prev.key?.label).toBe('A Maior')
    expect(prev.shapeKeyLabel).toBe('G Maior')

    const result = buildAcousticArrangement(sheet, { capo: 2, style: 'arpeggio' })
    expect(result.capo).toBe(2)
    expect(result.alphatex).toContain('\\capo 2')
    expect(result.alphatex).toContain('ch "G"')
    expect(result.score.tracks[0].staves[0].capo).toBe(2)

    const settings = new Settings()
    const gp7 = new exporter.Gp7Exporter().export(result.score, settings)
    const reloaded = importer.ScoreLoader.loadScoreFromBytes(gp7, settings)
    reloaded.finish(settings)
    expect(reloaded.tracks[0].staves[0].capo).toBe(2)
    expect(generateMidiInfo(reloaded, settings).count).toBeGreaterThan(100)
  })

  it('suporta acordes complexos de MPB, compasso 6/8, 3/4 e Trilha 4 de Percussão Acústica (canal MIDI 9)', () => {
    for (const sym of ['C7M', 'Bm7(b5)', 'C#dim', 'C6/9', 'G7(9)', 'E7(b13)', 'C/E', 'F/A', 'Am/G']) {
      expect(parseChordSymbol(sym)).not.toBeNull()
    }

    const res68 = buildAcousticArrangement(MPB_6_8_EXAMPLE, {
      style: 'hybrid',
      includePercussion: true,
    })
    expect(res68.song.timeNum).toBe(6)
    expect(res68.song.timeDenom).toBe(8)
    expect(res68.score.tracks).toHaveLength(4)
    expect(res68.score.masterBars[0].timeSignatureNumerator).toBe(6)
    expect(res68.score.masterBars[0].timeSignatureDenominator).toBe(8)
    expect(res68.score.tracks[3].staves[0].isPercussion).toBe(true)
    for (const v of res68.voicings) expect(isErgonomicVoicing(v)).toBe(true)

    const settings = new Settings()
    const gp7 = new exporter.Gp7Exporter().export(res68.score, settings)
    const reloaded = importer.ScoreLoader.loadScoreFromBytes(gp7, settings)
    reloaded.finish(settings)
    expect(reloaded.tracks).toHaveLength(4)
    expect(reloaded.tracks[3].staves[0].isPercussion).toBe(true)

    const midiInfo = generateMidiInfo(reloaded, settings)
    expect(midiInfo.count).toBeGreaterThan(600)
    expect(midiInfo.channels).toContain(9) // GM Percussion channel

    // Validar também compasso ternário 3/4 com percussão
    const res34 = buildAcousticArrangement('Title: Valsa\nCompasso: 3/4\n[Verso]\nG  Em7  C6/9  D7(9)', {
      style: 'strum',
      includePercussion: true,
    })
    expect(res34.score.masterBars[0].timeSignatureNumerator).toBe(3)
    expect(res34.score.masterBars[0].timeSignatureDenominator).toBe(4)
    expect(res34.score.tracks).toHaveLength(4)
    expect(generateMidiInfo(res34.score, settings).channels).toContain(9)
  })

  it(
    'interoperabilidade: saída do módulo Python com --capo, 6/8 e --percussion importa e gera MIDI no alphaTab',
    () => {
      const exampleFile = resolve(process.cwd(), 'acoustic_arranger/examples/mpb_6_8.txt')
      const pyTex = execFileSync(
        'python',
        ['-m', 'acoustic_arranger', exampleFile, '--style', 'hybrid', '--capo', '3', '--percussion'],
        { encoding: 'utf-8' },
      )

      const settings = new Settings()
      const imp = new importer.AlphaTexImporter()
      imp.initFromString(pyTex, settings)
      const score = imp.readScore()
      score.finish(settings)

      expect(score.tracks).toHaveLength(4)
      expect(score.tracks[0].staves[0].capo).toBe(3)
      expect(score.tracks[3].staves[0].isPercussion).toBe(true)
      expect(score.masterBars[0].timeSignatureNumerator).toBe(6)
      expect(score.masterBars[0].timeSignatureDenominator).toBe(8)

      const gp7 = new exporter.Gp7Exporter().export(score, settings)
      const reloaded = importer.ScoreLoader.loadScoreFromBytes(gp7, settings)
      reloaded.finish(settings)
      const midiInfo = generateMidiInfo(reloaded, settings)
      expect(midiInfo.count).toBeGreaterThan(600)
      expect(midiInfo.channels).toContain(9)
    },
    15000,
  )

  it('adapta um Score elétrico multi-trilha (power chords distorcidos + baixo + solo) para Versão Acústica preservando o solo, GP7 e MIDI', () => {
    // Monta um Score elétrico real no alphaTab com:
    //  - Track 0: Distortion Guitar (GM 30) tocando power chords G5, D5, E5, C5
    //  - Track 1: Electric Bass (GM 33) tocando linha de baixo em G, D, E, C
    //  - Track 2: Lead Guitar (GM 29) tocando solo com hammer-on, slide, bend e vibrato
    const electricTex = `\\title "Rock Eletrico Original"
\\artist "Banda Rock"
\\tempo 124
\\track ("Guitarra Base Distorcida" "Guit 1")
\\staff {score tabs}
\\instrument 30
\\tuning (e4 b3 g3 d3 a2 e2)
\\ts (4 4)
(3.6 5.5).4 (3.6 5.5).4 (3.6 5.5).4 (3.6 5.5).4 |
(5.5 7.4).4 (5.5 7.4).4 (5.5 7.4).4 (5.5 7.4).4 |
(0.6 2.5).4 (0.6 2.5).4 (0.6 2.5).4 (0.6 2.5).4 |
(3.5 5.4).4 (3.5 5.4).4 (3.5 5.4).4 (3.5 5.4).4 |
\\track ("Baixo Eletrico" "Baixo")
\\staff {score tabs}
\\instrument 33
\\tuning (g2 d2 a1 e1)
3.4.4 3.4.4 3.4.8 5.4.8 3.4.4 |
5.3.4 5.3.4 5.3.8 7.3.8 5.3.4 |
0.4.4 0.4.4 0.4.8 2.4.8 0.4.4 |
3.3.4 3.3.4 3.3.8 5.3.8 3.3.4 |
\\track ("Guitarra Solo" "Solo")
\\staff {score tabs}
\\instrument 29
\\tuning (e4 b3 g3 d3 a2 e2)
7.3{h}.8 9.3.8 7.2{sl}.8 8.2.8 10.2{v}.4 8.2{b (0 4)}.4 |
10.2{h}.8 8.2.8 7.2{v}.4 r.2 |
r.1 |
7.3{sl}.4 9.3{v}.4 8.2{b (0 2)}.4 7.2.4 |
`
    const settings = new Settings()
    const imp = new importer.AlphaTexImporter()
    imp.initFromString(electricTex, settings)
    const originalScore = imp.readScore()
    originalScore.finish(settings)

    // 1. Extração de harmonia, papéis de trilha e riffs/solos
    const extracted = scoreToAcousticSpec(originalScore)
    expect(extracted.song.bpm).toBe(124)
    expect(extracted.detectedTimeSig).toBe('4/4')
    expect(extracted.roles.bassTrackIndex).toBe(1)
    expect(extracted.roles.leadTrackIndex).toBe(2)
    expect(extracted.preservedBassBarCount).toBe(4)
    expect(extracted.preservedLeadBarCount).toBe(3) // bar 2 era pausa (r.1) -> 3 compassos com solo

    // Power chords detectados e traduzidos p/ violão aberto em G Maior
    const convertedMap = new Map(extracted.convertedPowerChords)
    expect(convertedMap.get('G5')).toBe('G')
    expect(convertedMap.get('D5')).toBe('D')
    expect(convertedMap.get('E5')).toBe('Em7')
    expect(convertedMap.get('C5')).toBe('Cadd9')

    // 2. Conversão completa para Versão Acústica (com Capo 2 e Percussão Acústica)
    const adapted = buildAcousticFromScore(originalScore, {
      style: 'hybrid',
      capo: 2,
      includePercussion: true,
      preserveOriginalLead: true,
      preserveOriginalBass: true,
    })

    expect(adapted.score.title).toBe('Rock Eletrico Original (Versao Acustica)')
    expect(adapted.score.tracks).toHaveLength(4)
    expect(adapted.score.tracks[0].playbackInfo.program).toBe(25) // Violão acústico
    expect(adapted.score.tracks[0].staves[0].capo).toBe(2)
    expect(adapted.score.tracks[1].playbackInfo.program).toBe(33) // Baixo preservado
    expect(adapted.score.tracks[2].playbackInfo.program).toBe(24) // Solo adaptado p/ acústico
    expect(adapted.score.tracks[3].staves[0].isPercussion).toBe(true)

    for (const v of adapted.voicings) expect(isErgonomicVoicing(v)).toBe(true)

    // Preservação das técnicas originais do solo na Trilha 3
    const leadBar0Notes = adapted.score.tracks[2].staves[0].bars[0].voices[0].beats.flatMap((b) => b.notes)
    expect(leadBar0Notes.some((n) => n.isHammerPullOrigin)).toBe(true)
    expect(leadBar0Notes.some((n) => n.slideOutType !== model.SlideOutType.None)).toBe(true)
    expect(leadBar0Notes.some((n) => n.vibrato !== model.VibratoType.None)).toBe(true)
    expect(leadBar0Notes.some((n) => n.hasBend)).toBe(true)

    // 3. Round-trip GP7 + Geração de MIDI com canal 9 (percussão)
    const gp7 = new exporter.Gp7Exporter().export(adapted.score, settings)
    const reloaded = importer.ScoreLoader.loadScoreFromBytes(gp7, settings)
    reloaded.finish(settings)
    expect(reloaded.tracks).toHaveLength(4)
    expect(reloaded.tracks[0].staves[0].capo).toBe(2)

    const midiInfo = generateMidiInfo(reloaded, settings)
    expect(midiInfo.count).toBeGreaterThan(200)
    expect(midiInfo.channels).toContain(9)
  })
})
