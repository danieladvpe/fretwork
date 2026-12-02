"""Orquestrador e exportador alphaTex multi-trilha (.alphatab) com Capo, 4/4, 3/4, 6/8 e Percussão."""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Literal, Optional, Tuple

from .parser import MeasureSpec, SongSpec, parse_chord_sheet
from .theory import KeyAnalysis, detect_key, translate_power_chord, transpose_chord
from .tracks import (
    render_acoustic_rhythm_bar,
    render_bass_bar,
    render_lead_bar,
    render_percussion_bar,
)
from .voicings import Voicing, choose_voicing_sequence

ArrangementStyle = Literal["hybrid", "arpeggio", "strum"]
TimeSignature = Literal["4/4", "3/4", "6/8"]


@dataclass
class ArrangementResult:
    song: SongSpec
    key: KeyAnalysis
    voicings: List[Voicing]
    converted_power_chords: List[Tuple[str, str]]
    capo: int
    include_percussion: bool
    alphatex: str


def _escape_meta(text: str) -> str:
    return text.replace('"', "'").replace("\\", "").strip()


def _parse_time_sig(time_sig: Optional[TimeSignature]) -> Optional[Tuple[int, int]]:
    if not time_sig:
        return None
    if time_sig == "3/4":
        return (3, 4)
    if time_sig == "6/8":
        return (6, 8)
    return (4, 4)


def arrange_acoustic(
    chord_sheet: str,
    title: Optional[str] = None,
    artist: Optional[str] = None,
    bpm: Optional[int] = None,
    style: ArrangementStyle = "hybrid",
    capo: Optional[int] = None,
    time_sig: Optional[TimeSignature] = None,
    include_percussion: bool = False,
) -> ArrangementResult:
    """Pipeline completo: cifra -> análise tonal -> power chords -> capo/voice leading -> alphaTex 3 ou 4 trilhas."""
    parsed_ts = _parse_time_sig(time_sig)
    song = parse_chord_sheet(
        chord_sheet,
        title=title,
        artist=artist,
        bpm=bpm,
        time_sig=parsed_ts,
        capo=capo,
    )
    if not song.measures:
        raise ValueError("Nenhum acorde válido foi encontrado na cifra fornecida.")

    effective_capo = max(0, min(9, song.capo))
    song.capo = effective_capo

    raw_chords = [m.chord for m in song.measures]
    key = detect_key(raw_chords)

    converted_power: List[Tuple[str, str]] = []
    adapted_measures: List[MeasureSpec] = []
    for m in song.measures:
        adapted = translate_power_chord(m.chord, key)
        if m.chord.is_power_chord:
            pair = (m.chord.raw, adapted.display_name)
            if pair not in converted_power:
                converted_power.append(pair)
        adapted_measures.append(
            MeasureSpec(
                chord=adapted,
                section=m.section,
                lyric=m.lyric,
                is_section_start=m.is_section_start,
            )
        )

    song.measures = adapted_measures

    # Se houver capotraste, transpor os shapes do Violão Base por `-capo` semitons;
    # o `\capo N` no alphaTex faz o alphaTab soar no tom real em total sincronia com Baixo e Riffs!
    shape_chords = [
        transpose_chord(m.chord, -effective_capo) if effective_capo > 0 else m.chord
        for m in adapted_measures
    ]
    voicings = choose_voicing_sequence(shape_chords)
    alphatex = generate_alphatab(
        song,
        key,
        voicings,
        style=style,
        shape_chords=shape_chords,
        include_percussion=include_percussion,
    )
    return ArrangementResult(
        song=song,
        key=key,
        voicings=voicings,
        converted_power_chords=converted_power,
        capo=effective_capo,
        include_percussion=include_percussion,
        alphatex=alphatex,
    )


def generate_alphatab(
    song: SongSpec,
    key: KeyAnalysis,
    voicings: List[Voicing],
    style: ArrangementStyle = "hybrid",
    shape_chords: Optional[List] = None,
    include_percussion: bool = False,
) -> str:
    """Serializa o arranjo (3 ou 4 trilhas) no formato alphaTex nativo suportado pelo alphaTab v1.8.2."""
    rhythm_bars: List[str] = []
    bass_bars: List[str] = []
    lead_bars: List[str] = []
    perc_bars: List[str] = []

    ts = (song.time_num, song.time_denom)
    measures = song.measures
    for i, m in enumerate(measures):
        nxt_chord = measures[i + 1].chord if i + 1 < len(measures) else None
        chord_label = shape_chords[i].display_name if (shape_chords and song.capo > 0) else m.chord.display_name
        rhythm_bars.append(
            render_acoustic_rhythm_bar(m, voicings[i], style=style, time_sig=ts, display_chord_name=chord_label)
        )
        bass_bars.append(render_bass_bar(m.chord, nxt_chord, m.section, time_sig=ts))
        lead_bars.append(render_lead_bar(m.chord, key, m.section, i, time_sig=ts))
        if include_percussion:
            perc_bars.append(render_percussion_bar(m.section, time_sig=ts))

    rhythm_header = [
        f'\\title "{_escape_meta(song.title)}"',
        f'\\artist "{_escape_meta(song.artist)}"',
        f"\\tempo {song.bpm}",
        '\\track ("Violao Base (Harmonia Acustica)" "Violao")',
        "\\staff {score tabs}",
        "\\instrument 25",
        "\\tuning (e4 b3 g3 d3 a2 e2)",
    ]
    if song.capo > 0:
        rhythm_header.append(f"\\capo {song.capo}")
    rhythm_header.extend([
        f"\\ks {key.alphatex_ks}",
        f"\\ts ({song.time_num} {song.time_denom})",
        " |\n".join(rhythm_bars) + " |",
    ])

    lines: List[str] = [
        *rhythm_header,
        '\\track ("Linha de Baixo" "Baixo")',
        "\\staff {score tabs}",
        "\\instrument 33",
        "\\tuning (g2 d2 a1 e1)",
        " |\n".join(bass_bars) + " |",
        '\\track ("Segunda Guitarra / Riffs / Solos" "Riffs")',
        "\\staff {score tabs}",
        "\\instrument 24",
        "\\tuning (e4 b3 g3 d3 a2 e2)",
        " |\n".join(lead_bars) + " |",
    ]

    if include_percussion:
        lines.extend([
            '\\track ("Percussao Acustica" "Perc")',
            "\\staff {score}",
            "\\instrument percussion",
            "\\articulation defaults",
            " |\n".join(perc_bars) + " |",
        ])

    return "\n".join(lines) + "\n"
