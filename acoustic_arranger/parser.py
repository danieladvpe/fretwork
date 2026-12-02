"""Parser de cifras com letra/estrutura, metadados (BPM, Compasso, Capo) ou listas de acordes."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import List, Optional, Tuple

from .theory import ParsedChord, parse_chord_symbol

SECTION_RE = re.compile(r"^\[(?P<name>[^\]]+)\]\s*$")
META_RE = re.compile(
    r"^(?P<key>title|t[ií]tulo|artist|artista|bpm|tempo|time|compasso|capo|capotraste)\s*:\s*(?P<val>.+)$",
    re.IGNORECASE,
)


@dataclass
class MeasureSpec:
    chord: ParsedChord
    section: str = ""
    lyric: str = ""
    is_section_start: bool = False


@dataclass
class SongSpec:
    title: str = "Versao Acustica"
    artist: str = "Arranjo Acustico"
    bpm: int = 108
    time_num: int = 4
    time_denom: int = 4
    capo: int = 0
    measures: List[MeasureSpec] = field(default_factory=list)


def _extract_chords_from_line(line: str) -> Tuple[List[ParsedChord], bool]:
    raw_tokens = [t for t in re.split(r"[\s|]+", line.strip()) if t]
    if not raw_tokens:
        return [], False

    parsed: List[ParsedChord] = []
    valid_count = 0
    for tok in raw_tokens:
        if re.match(r"^\(?x?\d+x?\)?$", tok, re.IGNORECASE):
            continue
        ch = parse_chord_symbol(tok)
        if ch is not None:
            parsed.append(ch)
            valid_count += 1
        else:
            return [], False

    return parsed, (valid_count > 0)


def parse_chord_sheet(
    text: str,
    title: Optional[str] = None,
    artist: Optional[str] = None,
    bpm: Optional[int] = None,
    time_sig: Optional[Tuple[int, int]] = None,
    capo: Optional[int] = None,
) -> SongSpec:
    """Converte uma cifra com letra/estrutura (ou lista de acordes por compasso) em `SongSpec`."""
    spec = SongSpec(
        title=title or "Versao Acustica",
        artist=artist or "Arranjo Acustico",
        bpm=bpm or 108,
        time_num=time_sig[0] if time_sig else 4,
        time_denom=time_sig[1] if time_sig else 4,
        capo=max(0, min(9, capo)) if capo is not None else 0,
    )

    lines = text.splitlines()
    current_section = "Intro"
    pending_section_start = True

    i = 0
    while i < len(lines):
        raw = lines[i].strip()
        i += 1
        if not raw:
            continue

        meta_m = META_RE.match(raw)
        if meta_m:
            k = meta_m.group("key").lower()
            v = meta_m.group("val").strip()
            if k in ("title", "titulo", "título") and not title:
                spec.title = v
            elif k in ("artist", "artista") and not artist:
                spec.artist = v
            elif k in ("bpm", "tempo") and not bpm:
                digits = re.search(r"\d+", v)
                if digits:
                    spec.bpm = max(40, min(240, int(digits.group(0))))
            elif k in ("time", "compasso") and not time_sig:
                ts_m = re.match(r"(\d+)\s*/\s*(\d+)", v)
                if ts_m:
                    num, denom = int(ts_m.group(1)), int(ts_m.group(2))
                    if (num, denom) in ((4, 4), (3, 4), (6, 8)):
                        spec.time_num = num
                        spec.time_denom = denom
            elif k in ("capo", "capotraste") and capo is None:
                digits = re.search(r"\d+", v)
                if digits:
                    spec.capo = max(0, min(9, int(digits.group(0))))
            continue

        sec_m = SECTION_RE.match(raw)
        if sec_m:
            current_section = sec_m.group("name").strip()
            pending_section_start = True
            continue

        chords, is_chord_line = _extract_chords_from_line(raw)
        if is_chord_line and chords:
            lyric_line = ""
            if i < len(lines):
                nxt = lines[i].strip()
                if nxt and not SECTION_RE.match(nxt) and not META_RE.match(nxt):
                    _, nxt_is_chord = _extract_chords_from_line(nxt)
                    if not nxt_is_chord:
                        lyric_line = nxt
                        i += 1

            lyric_slices = _split_lyric_for_chords(lyric_line, len(chords))
            for idx, ch in enumerate(chords):
                spec.measures.append(
                    MeasureSpec(
                        chord=ch,
                        section=current_section,
                        lyric=lyric_slices[idx],
                        is_section_start=(pending_section_start and idx == 0),
                    )
                )
            pending_section_start = False

    return spec


def _split_lyric_for_chords(lyric: str, count: int) -> List[str]:
    if not lyric or count <= 0:
        return [""] * count
    words = lyric.split()
    if not words:
        return [""] * count
    if count == 1:
        return [lyric]
    chunks: List[str] = []
    per = max(1, len(words) // count)
    pos = 0
    for idx in range(count):
        if idx == count - 1:
            part = words[pos:]
        else:
            part = words[pos : pos + per]
            pos += per
        chunks.append(" ".join(part))
    return chunks
