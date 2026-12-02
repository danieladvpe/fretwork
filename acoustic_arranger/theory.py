"""Teoria musical: parsing de cifras (incluindo MPB/alterados), detecção de tom, transposição p/ capo e power chords."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple

NOTE_TO_PC: Dict[str, int] = {
    "C": 0, "C#": 1, "Db": 1,
    "D": 2, "D#": 3, "Eb": 3,
    "E": 4, "Fb": 4, "E#": 5,
    "F": 5, "F#": 6, "Gb": 6,
    "G": 7, "G#": 8, "Ab": 8,
    "A": 9, "A#": 10, "Bb": 10,
    "B": 11, "Cb": 11, "B#": 0,
}

PC_TO_SHARP: Tuple[str, ...] = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
PC_TO_FLAT: Tuple[str, ...] = ("C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B")

MAJOR_SCALE = (0, 2, 4, 5, 7, 9, 11)
MINOR_SCALE = (0, 2, 3, 5, 7, 8, 10)
MAJOR_PENTATONIC = (0, 2, 4, 7, 9)
MINOR_PENTATONIC = (0, 3, 5, 7, 10)

MAJOR_HARMONIC_FIELD: Tuple[Tuple[int, str], ...] = (
    (0, "maj"),   # I
    (2, "min"),   # ii
    (4, "min"),   # iii
    (5, "maj"),   # IV
    (7, "maj"),   # V
    (9, "min"),   # vi
    (11, "dim"),  # vii°
)

MINOR_HARMONIC_FIELD: Tuple[Tuple[int, str], ...] = (
    (0, "min"),   # i
    (2, "dim"),   # ii°
    (3, "maj"),   # III
    (5, "min"),   # iv
    (7, "min"),   # v (ou V maior)
    (8, "maj"),   # VI
    (10, "maj"),  # VII
)

MAJOR_KS_LABELS: Dict[int, str] = {
    0: "C", 1: "Db", 2: "D", 3: "Eb", 4: "E", 5: "F",
    6: "F#", 7: "G", 8: "Ab", 9: "A", 10: "Bb", 11: "B",
}
MINOR_KS_LABELS: Dict[int, str] = {
    0: "CMinor", 1: "C#Minor", 2: "DMinor", 3: "EbMinor", 4: "EMinor", 5: "FMinor",
    6: "F#Minor", 7: "GMinor", 8: "G#Minor", 9: "AMinor", 10: "BbMinor", 11: "BMinor",
}

# Suporta acordes pop/rock e MPB/bossa: 7M, m7(b5), ø, dim, sus4, add9, 6/9, 7(9), 7(b13), m9, m6, slash chords
CHORD_RE = re.compile(
    r"^(?P<root>[A-G][#b]?)"
    r"(?P<qual>(?:"
    r"m7\(b5\)|m7b5|ø7|ø|"
    r"7\(b13\)|7b13|7\(#5\)|7#5|"
    r"7\(9\)|7/9|7\(13\)|7\(b9\)|"
    r"6/9|6\(9\)|"
    r"maj9|maj7|M7|7M|7\+|maj|"
    r"m9|m7|min7|m6|m|min|"
    r"dim7|dim|°|aug|\+|"
    r"sus2|sus4|sus|add9|add11|"
    r"7|9|6|5"
    r")?)"
    r"(?P<ext>(?:\([0-9#b+/\-]+\)|add9|sus4|sus2)?)"
    r"(?:/(?P<bass>[A-G][#b]?))?$"
)


@dataclass(frozen=True)
class ParsedChord:
    raw: str
    root: str
    root_pc: int
    quality: str          # maj, min, 7, maj7, m7, m7b5, dim, aug, sus2, sus4, add9, 6/9, 7(9), 7(b13), power
    bass: Optional[str]   # ex: "F#" em "D/F#"
    bass_pc: int
    is_power_chord: bool = False

    @property
    def display_name(self) -> str:
        suffix_map = {
            "maj": "",
            "min": "m",
            "7": "7",
            "maj7": "7M",
            "m7": "m7",
            "m7b5": "m7(b5)",
            "dim": "dim",
            "aug": "aug",
            "sus2": "sus2",
            "sus4": "sus4",
            "add9": "add9",
            "6/9": "6/9",
            "7(9)": "7(9)",
            "7(b13)": "7(b13)",
            "power": "5",
        }
        name = f"{self.root}{suffix_map.get(self.quality, '')}"
        if self.bass and self.bass != self.root:
            name = f"{name}/{self.bass}"
        return name


@dataclass(frozen=True)
class KeyAnalysis:
    tonic_pc: int
    tonic_name: str
    mode: str             # "major" ou "minor"
    scale_pcs: Tuple[int, ...]
    pentatonic_pcs: Tuple[int, ...]
    alphatex_ks: str
    harmonic_field: Tuple[str, ...]

    @property
    def label(self) -> str:
        return f"{self.tonic_name} {'Maior' if self.mode == 'major' else 'Menor'}"


def normalize_quality(qual: str, ext: str = "") -> Tuple[str, bool]:
    q = (qual or "").strip()
    e = (ext or "").strip()
    combined = f"{q}{e}"

    if q == "5":
        return "power", True
    if q in ("m7(b5)", "m7b5", "ø", "ø7") or ("m7" in q and "b5" in e):
        return "m7b5", False
    if q in ("7(b13)", "7b13", "7(#5)", "7#5") or (q == "7" and ("b13" in e or "#5" in e)):
        return "7(b13)", False
    if q in ("7(9)", "7/9", "9") or (q == "7" and "(9)" in e):
        return "7(9)", False
    if q in ("6/9", "6(9)") or (q == "6" and "9" in e):
        return "6/9", False
    if q in ("maj7", "M7", "7M", "7+", "maj9"):
        return "maj7", False
    if q in ("m7", "min7", "m9", "m6"):
        return "m7", False
    if q in ("m", "min"):
        return "min", False
    if q in ("dim", "dim7", "°"):
        return "dim", False
    if q in ("aug", "+"):
        return "aug", False
    if q in ("sus2",):
        return "sus2", False
    if q in ("sus4", "sus"):
        return "sus4", False
    if q in ("add9",) or "add9" in e or (q == "" and "9" in e):
        return "add9", False
    if q in ("7", "7(13)", "7(b9)"):
        return "7", False
    if q == "6":
        return "6/9", False
    if "b13" in combined:
        return "7(b13)", False
    return "maj", False


def parse_chord_symbol(token: str) -> Optional[ParsedChord]:
    cleaned = token.strip().strip("|,.;:")
    if not cleaned:
        return None
    m = CHORD_RE.match(cleaned)
    if not m:
        return None
    root = m.group("root")
    if root not in NOTE_TO_PC:
        return None
    bass = m.group("bass")
    if bass is not None and bass not in NOTE_TO_PC:
        return None
    quality, is_power = normalize_quality(m.group("qual") or "", m.group("ext") or "")
    root_pc = NOTE_TO_PC[root]
    bass_pc = NOTE_TO_PC[bass] if bass else root_pc
    return ParsedChord(
        raw=cleaned,
        root=root,
        root_pc=root_pc,
        quality=quality,
        bass=bass,
        bass_pc=bass_pc,
        is_power_chord=is_power,
    )


def transpose_chord(chord: ParsedChord, semitones: int, prefer_flats: bool = False) -> ParsedChord:
    """Transpõe um acorde por `semitones` (usado para calcular shapes relativos ao capotraste: `-capo`)."""
    shift = semitones % 12
    if shift == 0:
        return chord
    names = PC_TO_FLAT if prefer_flats else PC_TO_SHARP
    new_root_pc = (chord.root_pc + semitones) % 12
    new_root = names[new_root_pc]
    if chord.bass is not None and chord.bass_pc != chord.root_pc:
        new_bass_pc = (chord.bass_pc + semitones) % 12
        new_bass = names[new_bass_pc]
    else:
        new_bass_pc = new_root_pc
        new_bass = None
    return ParsedChord(
        raw=chord.raw,
        root=new_root,
        root_pc=new_root_pc,
        quality=chord.quality,
        bass=new_bass,
        bass_pc=new_bass_pc,
        is_power_chord=chord.is_power_chord,
    )


def _base_triad_quality(quality: str) -> str:
    if quality in ("min", "m7"):
        return "min"
    if quality in ("dim", "m7b5"):
        return "dim"
    if quality == "power":
        return "power"
    return "maj"


def detect_key(chords: Sequence[ParsedChord]) -> KeyAnalysis:
    """Identifica o tom (tônica + modo) e o campo harmônico da progressão de acordes."""
    if not chords:
        return _build_key_analysis(7, "major")

    best_score = -1e9
    best_tonic = chords[0].root_pc
    best_mode = "major"

    first_pc = chords[0].root_pc
    last_pc = chords[-1].root_pc

    for tonic in range(12):
        for mode, field in (("major", MAJOR_HARMONIC_FIELD), ("minor", MINOR_HARMONIC_FIELD)):
            degree_map = {(tonic + offset) % 12: q for offset, q in field}
            score = 0.0
            for idx, ch in enumerate(chords):
                triad = _base_triad_quality(ch.quality)
                expected = degree_map.get(ch.root_pc)
                if expected is not None:
                    if triad == "power":
                        score += 1.5
                    elif triad == expected:
                        score += 3.0
                    elif mode == "minor" and (ch.root_pc - tonic) % 12 == 7 and triad == "maj":
                        score += 2.6
                    else:
                        score += 0.5
                else:
                    # Dominante secundário comum em MPB (ex: V7/ii, V7/vi) penaliza menos
                    if ch.quality in ("7", "7(9)", "7(b13)", "dim"):
                        score -= 0.4
                    else:
                        score -= 1.5
                if ch.root_pc == tonic:
                    if idx == 0:
                        score += 2.5 if (triad == ("maj" if mode == "major" else "min") or triad == "power") else 0.5
                    if idx == len(chords) - 1:
                        score += 2.0
            if first_pc == tonic:
                score += 0.8
            if last_pc == tonic:
                score += 0.6

            if score > best_score:
                best_score = score
                best_tonic = tonic
                best_mode = mode

    return _build_key_analysis(best_tonic, best_mode)


def _build_key_analysis(tonic_pc: int, mode: str) -> KeyAnalysis:
    use_flats = tonic_pc in (1, 3, 5, 8, 10)
    names = PC_TO_FLAT if use_flats else PC_TO_SHARP
    tonic_name = names[tonic_pc]
    scale_offsets = MAJOR_SCALE if mode == "major" else MINOR_SCALE
    penta_offsets = MAJOR_PENTATONIC if mode == "major" else MINOR_PENTATONIC
    field = MAJOR_HARMONIC_FIELD if mode == "major" else MINOR_HARMONIC_FIELD

    field_names: List[str] = []
    for offset, qual in field:
        n = names[(tonic_pc + offset) % 12]
        suffix = "" if qual == "maj" else ("m" if qual == "min" else "m7(b5)")
        field_names.append(f"{n}{suffix}")

    return KeyAnalysis(
        tonic_pc=tonic_pc,
        tonic_name=tonic_name,
        mode=mode,
        scale_pcs=tuple((tonic_pc + o) % 12 for o in scale_offsets),
        pentatonic_pcs=tuple((tonic_pc + o) % 12 for o in penta_offsets),
        alphatex_ks=MAJOR_KS_LABELS[tonic_pc] if mode == "major" else MINOR_KS_LABELS[tonic_pc],
        harmonic_field=tuple(field_names),
    )


def translate_power_chord(chord: ParsedChord, key: KeyAnalysis) -> ParsedChord:
    """Traduz power chords (ex: E5, C5, D5) para acordes abertos/ricos coerentes com o campo harmônico."""
    if not chord.is_power_chord:
        return chord

    field = MAJOR_HARMONIC_FIELD if key.mode == "major" else MINOR_HARMONIC_FIELD
    degree_map = {(key.tonic_pc + offset) % 12: q for offset, q in field}
    diatonic = degree_map.get(chord.root_pc)

    if diatonic == "min":
        new_qual = "m7" if chord.root_pc in (4, 9, 2) else "min"
    elif diatonic == "maj":
        interval = (chord.root_pc - key.tonic_pc) % 12
        new_qual = "add9" if interval == 5 and chord.root_pc in (0, 7, 2) else "maj"
    else:
        new_qual = "maj"

    return ParsedChord(
        raw=chord.raw,
        root=chord.root,
        root_pc=chord.root_pc,
        quality=new_qual,
        bass=chord.bass,
        bass_pc=chord.bass_pc,
        is_power_chord=False,
    )
