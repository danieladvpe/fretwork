"""Equivalente Python do extrator `scoreToAcousticSpec`: lê arquivos `.alphatab` multi-trilha
(tablaturas carregadas/exportadas), extrai acordes por compasso, baixo e riffs/solos originais,
e gera a Versão Acústica Completa mantendo ergonomia, voice leading, capo e percussão opcional.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from .exporter import ArrangementResult, ArrangementStyle, TimeSignature, generate_alphatab
from .parser import MeasureSpec, SongSpec
from .theory import ParsedChord, detect_key, parse_chord_symbol, translate_power_chord, transpose_chord
from .voicings import GUITAR_TUNING_TEX, choose_voicing_sequence

PC_NAMES: Tuple[str, ...] = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
NOTE_TOKEN_RE = re.compile(r"(?P<fret>\d+)\.(?P<string>[1-6])")
CHORD_PROP_RE = re.compile(r'ch\s+"([^"]+)"')
TXT_PROP_RE = re.compile(r'txt\s+"([^"]+)"')

CHORD_TEMPLATES: Tuple[Tuple[str, str, Tuple[int, ...]], ...] = (
    ("maj", "", (0, 4, 7)),
    ("min", "m", (0, 3, 7)),
    ("7", "7", (0, 4, 7, 10)),
    ("maj7", "7M", (0, 4, 7, 11)),
    ("m7", "m7", (0, 3, 7, 10)),
    ("m7b5", "m7(b5)", (0, 3, 6, 10)),
    ("dim", "dim", (0, 3, 6)),
    ("sus4", "sus4", (0, 5, 7)),
    ("sus2", "sus2", (0, 2, 7)),
    ("add9", "add9", (0, 2, 4, 7)),
)


@dataclass
class ExtractedAlphaTexTrack:
    name: str
    instrument: int
    is_percussion: bool
    bars: List[str]


def _infer_chord_from_bar_text(bar_text: str) -> Optional[ParsedChord]:
    ch_m = CHORD_PROP_RE.search(bar_text)
    if ch_m:
        parsed = parse_chord_symbol(ch_m.group(1))
        if parsed:
            return parsed

    weights: List[float] = [0.0] * 12
    lowest_midi = 999
    total = 0.0
    for idx, m in enumerate(NOTE_TOKEN_RE.finditer(bar_text)):
        fret = int(m.group("fret"))
        string_num = int(m.group("string"))
        if 1 <= string_num <= 6:
            midi = GUITAR_TUNING_TEX[string_num - 1] + fret
            pc = midi % 12
            w = 1.6 if idx < 3 else 1.0
            weights[pc] += w
            total += w
            if midi < lowest_midi:
                lowest_midi = midi

    if total == 0:
        return None

    bass_pc = lowest_midi % 12
    active = sorted([(pc, w) for pc, w in enumerate(weights) if w >= total * 0.12], key=lambda x: -x[1])
    if len(active) == 2:
        a, b = active[0][0], active[1][0]
        if (b - a) % 12 == 7:
            return parse_chord_symbol(f"{PC_NAMES[a]}5")
        if (a - b) % 12 == 7:
            return parse_chord_symbol(f"{PC_NAMES[b]}5")

    best_score = -1e9
    best_root = bass_pc
    best_suffix = ""
    for root in range(12):
        for _, suffix, intervals in CHORD_TEMPLATES:
            cset = {(root + iv) % 12 for iv in intervals}
            in_c = sum(weights[pc] for pc in cset)
            out_c = sum(weights[pc] for pc in range(12) if pc not in cset)
            cov = sum(1 for iv in intervals if weights[(root + iv) % 12] > 0) / len(intervals)
            r_bonus = 1.4 if root == bass_pc else (0.45 if bass_pc in cset else -0.6)
            sc = in_c * 2.0 - out_c * 1.35 + cov * 1.8 + r_bonus - (0.35 if len(intervals) > 3 else 0.0)
            if sc > best_score:
                best_score = sc
                best_root = root
                best_suffix = suffix

    bass_str = f"/{PC_NAMES[bass_pc]}" if bass_pc != best_root else ""
    return parse_chord_symbol(f"{PC_NAMES[best_root]}{best_suffix}{bass_str}") or parse_chord_symbol(
        f"{PC_NAMES[best_root]}{best_suffix}"
    )


def _split_alphatex_tracks(tex: str) -> Tuple[Dict[str, str], List[ExtractedAlphaTexTrack]]:
    meta: Dict[str, str] = {"title": "Tablatura", "artist": "Adaptacao Acustica", "tempo": "108", "ts": "4/4"}
    tracks: List[ExtractedAlphaTexTrack] = []
    cur_name = "Track 1"
    cur_inst = 25
    cur_perc = False
    cur_bar_lines: List[str] = []

    def flush() -> None:
        if not cur_bar_lines:
            return
        joined = " ".join(cur_bar_lines)
        bars = [b.strip() for b in joined.split("|") if b.strip()]
        if bars:
            tracks.append(ExtractedAlphaTexTrack(cur_name, cur_inst, cur_perc, bars))

    for raw in tex.splitlines():
        line = raw.strip()
        if not line or line == ".":
            continue
        if line.startswith("\\title"):
            m = re.search(r'"([^"]+)"', line)
            if m:
                meta["title"] = m.group(1)
        elif line.startswith("\\artist"):
            m = re.search(r'"([^"]+)"', line)
            if m:
                meta["artist"] = m.group(1)
        elif line.startswith("\\tempo"):
            m = re.search(r"\d+", line)
            if m:
                meta["tempo"] = m.group(0)
        elif line.startswith("\\ts"):
            m = re.search(r"(\d+)\s+(\d+)", line)
            if m:
                meta["ts"] = f"{m.group(1)}/{m.group(2)}"
        elif line.startswith("\\track"):
            flush()
            cur_bar_lines = []
            m = re.search(r'"([^"]+)"', line)
            cur_name = m.group(1) if m else f"Track {len(tracks) + 1}"
            cur_inst = 25
            cur_perc = False
        elif line.startswith("\\instrument"):
            if "percussion" in line.lower():
                cur_perc = True
                cur_inst = 0
            else:
                m = re.search(r"\d+", line)
                if m:
                    cur_inst = int(m.group(0))
        elif line.startswith("\\"):
            continue
        else:
            cur_bar_lines.append(line)
    flush()
    return meta, tracks


def adapt_alphatab_to_acoustic(
    alphatex_source: str,
    style: ArrangementStyle = "hybrid",
    capo: int = 0,
    time_sig: Optional[TimeSignature] = None,
    include_percussion: Optional[bool] = None,
) -> ArrangementResult:
    """Extrai harmonia e estrutura de um arquivo `.alphatab` e gera a Versão Acústica Completa."""
    meta, tracks = _split_alphatex_tracks(alphatex_source)
    melodic = [t for t in tracks if not t.is_percussion]
    if not melodic:
        raise ValueError("Nenhuma trilha melódica/harmônica encontrada no arquivo alphaTex.")

    had_perc = any(t.is_percussion for t in tracks)
    harmonic = melodic[0]
    bar_count = len(harmonic.bars)

    chords: List[ParsedChord] = []
    last = parse_chord_symbol("G")
    assert last is not None
    sections: List[Tuple[str, bool]] = []
    cur_sec = "Intro"

    for idx, bar_txt in enumerate(harmonic.bars):
        inferred = _infer_chord_from_bar_text(bar_txt) or last
        last = inferred
        chords.append(inferred)

        tm = TXT_PROP_RE.search(bar_txt)
        sec_m = re.search(r"\[([^\]]+)\]", tm.group(1)) if tm else None
        if sec_m:
            cur_sec = sec_m.group(1).strip()
            sections.append((cur_sec, True))
        else:
            if idx == 0:
                sections.append(("Intro", True))
            elif idx % 4 == 0 and idx >= 4:
                cur_sec = "Refrao" if (idx // 4) % 2 == 0 else f"Verso {idx // 8 + 1}"
                sections.append((cur_sec, True))
            else:
                sections.append((cur_sec, False))

    key = detect_key(chords)
    converted_power: List[Tuple[str, str]] = []
    measures: List[MeasureSpec] = []
    for idx, ch in enumerate(chords):
        adapted = translate_power_chord(ch, key)
        if ch.is_power_chord:
            pair = (ch.raw, adapted.display_name)
            if pair not in converted_power:
                converted_power.append(pair)
        sec_name, is_start = sections[idx]
        measures.append(MeasureSpec(chord=adapted, section=sec_name, lyric="", is_section_start=is_start))

    ts_str = time_sig or (meta["ts"] if meta["ts"] in ("4/4", "3/4", "6/8") else "4/4")
    t_num, t_denom = (3, 4) if ts_str == "3/4" else ((6, 8) if ts_str == "6/8" else (4, 4))
    eff_capo = max(0, min(9, capo))

    song = SongSpec(
        title=f"{meta['title']} (Versao Acustica)",
        artist=meta["artist"],
        bpm=max(40, min(240, int(meta["tempo"]))),
        time_num=t_num,
        time_denom=t_denom,
        capo=eff_capo,
        measures=measures,
    )

    shape_chords = [transpose_chord(m.chord, -eff_capo) if eff_capo > 0 else m.chord for m in measures]
    voicings = choose_voicing_sequence(shape_chords)
    use_perc = include_percussion if include_percussion is not None else had_perc

    out_tex = generate_alphatab(
        song,
        key,
        voicings,
        style=style,
        shape_chords=shape_chords,
        include_percussion=use_perc,
    )
    return ArrangementResult(
        song=song,
        key=key,
        voicings=voicings,
        converted_power_chords=converted_power,
        capo=eff_capo,
        include_percussion=use_perc,
        alphatex=out_tex,
    )
