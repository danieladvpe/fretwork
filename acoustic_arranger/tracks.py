"""Gerador das trilhas sincronizadas da Versão Acústica Completa (suporta 4/4, 3/4 e 6/8):
  1. Violão Base (Harmonia Acústica) — voicings abertos (ou relativos ao capo), dedilhado ou levada dinâmica
  2. Linha de Baixo — tônica, 5ª, oitava e notas de passagem suaves (sempre no tom real)
  3. Segunda Guitarra / Riffs / Solos — riffs, fills melódicos e solo com técnicas (h, sl, v, b)
  4. Percussão Acústica (opcional) — groove leve de GM Percussion sincronizado ao compasso
"""

from __future__ import annotations

from typing import List, Optional, Sequence, Tuple

from .parser import MeasureSpec
from .theory import KeyAnalysis, ParsedChord
from .voicings import GUITAR_TUNING_TEX, Voicing

BASS_TUNING_TEX: Tuple[int, ...] = (43, 38, 33, 28)


def _sanitize_tex_text(text: str) -> str:
    cleaned = text.replace('"', "'").replace("\\", "").replace("\n", " ").strip()
    if len(cleaned) > 36:
        cleaned = cleaned[:33].rstrip() + "..."
    return cleaned


def _section_energy(section_name: str) -> str:
    s = section_name.lower()
    if any(k in s for k in ("refr", "chorus", "solo", "climax", "clímax", "outro")):
        return "high"
    if any(k in s for k in ("pre", "pré", "ponte", "bridge")):
        return "medium"
    return "low"


def _format_chord_group(
    notes: Sequence[Tuple[int, int]],
    duration: int,
    let_ring: bool = True,
    beat_props: str = "",
) -> str:
    lr = "{lr}" if let_ring else ""
    if len(notes) == 1:
        s, f = notes[0]
        return f"{f}.{s}{lr}.{duration}{beat_props}"
    inner = " ".join(f"{f}.{s}{lr}" for s, f in notes)
    return f"({inner}).{duration}{beat_props}"


def render_acoustic_rhythm_bar(
    measure: MeasureSpec,
    voicing: Voicing,
    style: str = "hybrid",
    time_sig: Tuple[int, int] = (4, 4),
    display_chord_name: Optional[str] = None,
) -> str:
    """Gera 1 compasso (4/4, 3/4 ou 6/8) da Trilha 1 — Violão Base (Harmonia Acústica)."""
    active = voicing.active_strings
    bass_s, bass_f = active[0]
    upper = active[1:] if len(active) > 1 else active
    top3 = active[-3:] if len(active) >= 3 else active

    chord_label = display_chord_name or measure.chord.display_name
    props_parts: List[str] = [f'ch "{chord_label}"']
    label_bits: List[str] = []
    if measure.is_section_start and measure.section:
        label_bits.append(f"[{measure.section}]")
    if measure.lyric:
        label_bits.append(measure.lyric)
    if label_bits:
        props_parts.append(f'txt "{_sanitize_tex_text(" ".join(label_bits))}"')
    first_beat_props = "{" + " ".join(props_parts) + "}"

    energy = _section_energy(measure.section)
    use_strum = style == "strum" or (style == "hybrid" and energy == "high")

    n0 = active[0]
    n1 = upper[0] if len(upper) >= 1 else n0
    n2 = upper[1] if len(upper) >= 2 else n1
    n3 = upper[-1] if len(upper) >= 1 else n2

    # ── 6/8 (Compasso composto: 2 pulsos ternários 1-2-3 / 4-5-6 = 6 colcheias) ──
    if time_sig == (6, 8):
        if use_strum:
            # Levada 6/8 acústica: TUM (semínima) - ti (8) | TÁ (8) - ti (8) - ti (8) = 6 colcheias
            return " ".join([
                _format_chord_group(active, 4, True, first_beat_props),
                _format_chord_group(top3, 8, True),
                _format_chord_group(active, 8, True),
                _format_chord_group(top3, 8, True),
                _format_chord_group(upper[-2:] if len(upper) >= 2 else top3, 8, True),
            ])
        # Dedilhado composto clássico 6/8: (baixo+média) - i - m - a - m - i = 6 colcheias
        b1 = _format_chord_group([n0, n2] if n2 != n0 else [n0], 8, True, first_beat_props)
        rest = [f"{f}.{s}{{lr}}.8" for s, f in (n1, n2, n3, n2, n1)]
        return " ".join([b1] + rest)

    # ── 3/4 (Compasso ternário: 3 semínimas = 6 colcheias) ──
    if time_sig == (3, 4):
        if use_strum:
            # Levada valsa/ternária acústica: TUM (4) - tá-tá (8+8) - tá-tá (8+8) = 6 colcheias
            return " ".join([
                _format_chord_group(active, 4, True, first_beat_props),
                _format_chord_group(top3, 8, True),
                _format_chord_group(upper[-2:] if len(upper) >= 2 else top3, 8, True),
                _format_chord_group(top3, 8, True),
                _format_chord_group(upper[-2:] if len(upper) >= 2 else top3, 8, True),
            ])
        # Dedilhado ternário 3/4: P - i - m - a - m - i = 6 colcheias
        b1 = _format_chord_group([n0], 8, True, first_beat_props)
        rest = [f"{f}.{s}{{lr}}.8" for s, f in (n1, n2, n3, n2, n1)]
        return " ".join([b1] + rest)

    # ── 4/4 (Padrão: 8 colcheias) ──
    if use_strum:
        return " ".join([
            _format_chord_group(active, 4, True, first_beat_props),
            f"{bass_f}.{bass_s}{{lr}}.8",
            _format_chord_group(top3, 8, True),
            _format_chord_group(active, 8, True),
            _format_chord_group(top3, 8, True),
            _format_chord_group(upper[-2:] if len(upper) >= 2 else top3, 8, True),
            _format_chord_group(top3, 8, True),
        ])

    b1 = _format_chord_group([n0, n2] if n2 != n0 else [n0], 8, True, first_beat_props)
    rest = [f"{f}.{s}{{lr}}.8" for s, f in (n1, n2, n3, n1, n2, n3, n2)]
    return " ".join([b1] + rest)


def _bass_position(midi_pitch: int, prefer_low: bool = True) -> Tuple[int, int]:
    p = midi_pitch
    while p < 28:
        p += 12
    while p > 52:
        p -= 12

    candidates: List[Tuple[int, int]] = []
    for idx, open_midi in enumerate(BASS_TUNING_TEX):
        fret = p - open_midi
        if 0 <= fret <= 12:
            candidates.append((idx + 1, fret))
    if not candidates:
        return (4, max(0, min(12, p - 28)))
    candidates.sort(key=lambda sf: (sf[1] + (0 if prefer_low else -sf[0] * 0.2), -sf[0]))
    return candidates[0]


def render_bass_bar(
    chord: ParsedChord,
    next_chord: Optional[ParsedChord],
    section: str,
    time_sig: Tuple[int, int] = (4, 4),
) -> str:
    """Gera 1 compasso (4/4, 3/4 ou 6/8) da Trilha 2 — Linha de Baixo (sempre no tom real)."""
    bass_pc = chord.bass_pc
    root_midi = 28 + ((bass_pc - 4) % 12)
    fifth_midi = root_midi + 7
    octave_midi = root_midi + 12

    if next_chord is not None and next_chord.bass_pc != bass_pc:
        next_midi = 28 + ((next_chord.bass_pc - 4) % 12)
        if abs(next_midi - root_midi) > 6:
            next_midi = next_midi - 12 if next_midi > root_midi else next_midi + 12
        approach_midi = next_midi - 1 if next_midi > root_midi else next_midi + 1
        if approach_midi < 28:
            approach_midi = next_midi + 2
    else:
        approach_midi = fifth_midi

    s_root, f_root = _bass_position(root_midi)
    s_5th, f_5th = _bass_position(fifth_midi)
    s_oct, f_oct = _bass_position(octave_midi, prefer_low=False)
    s_app, f_app = _bass_position(approach_midi)

    energy = _section_energy(section)

    if time_sig == (6, 8):
        # 6/8 = 6 colcheias: semínima pontuada (3 colcheias) + 3 colcheias conduzindo à próxima tônica
        if energy == "high":
            return " ".join([
                f"{f_root}.{s_root}.4",
                f"{f_5th}.{s_5th}.8",
                f"{f_oct}.{s_oct}.8",
                f"{f_5th}.{s_5th}.8",
                f"{f_app}.{s_app}.8",
            ])
        return " ".join([
            f"{f_root}.{s_root}.4{{d}}",
            f"{f_5th}.{s_5th}.8",
            f"{f_oct}.{s_oct}.8",
            f"{f_app}.{s_app}.8",
        ])

    if time_sig == (3, 4):
        # 3/4 = 6 colcheias: tônica (4) + 5ª (4) + oitava (8) + passagem (8)
        return " ".join([
            f"{f_root}.{s_root}.4",
            f"{f_5th}.{s_5th}.4",
            f"{f_oct}.{s_oct}.8",
            f"{f_app}.{s_app}.8",
        ])

    # 4/4 = 8 colcheias
    if energy == "high":
        return " ".join([
            f"{f_root}.{s_root}.4",
            f"{f_root}.{s_root}.8",
            f"{f_5th}.{s_5th}.8",
            f"{f_oct}.{s_oct}.4",
            f"{f_5th}.{s_5th}.8",
            f"{f_app}.{s_app}.8",
        ])

    return " ".join([
        f"{f_root}.{s_root}.4",
        f"{f_5th}.{s_5th}.4",
        f"{f_root}.{s_root}.8",
        f"{f_oct}.{s_oct}.8",
        f"{f_app}.{s_app}.4",
    ])


def _guitar_melody_pos(midi_pitch: int, min_fret: int = 2, max_fret: int = 12) -> Tuple[int, int]:
    p = midi_pitch
    while p < 57:
        p += 12
    while p > 76:
        p -= 12

    candidates: List[Tuple[int, int]] = []
    for idx in (0, 1, 2):
        fret = p - GUITAR_TUNING_TEX[idx]
        if min_fret <= fret <= max_fret:
            candidates.append((idx + 1, fret))
    if not candidates:
        for idx in (0, 1, 2, 3):
            fret = p - GUITAR_TUNING_TEX[idx]
            if 0 <= fret <= 15:
                candidates.append((idx + 1, fret))
    candidates.sort(key=lambda sf: abs(sf[1] - 7))
    return candidates[0] if candidates else (2, 5)


def _scale_neighbors(root_pc: int, key: KeyAnalysis) -> List[int]:
    pool = [m for m in range(60, 77) if (m % 12) in key.pentatonic_pcs]
    if len(pool) < 5:
        pool = [m for m in range(60, 77) if (m % 12) in key.scale_pcs]
    anchor_idx = min(range(len(pool)), key=lambda idx: abs((pool[idx] % 12) - root_pc))
    anchor_idx = max(1, min(len(pool) - 4, anchor_idx))
    return pool[anchor_idx - 1 : anchor_idx + 4]


def render_lead_bar(
    chord: ParsedChord,
    key: KeyAnalysis,
    section: str,
    bar_index: int,
    time_sig: Tuple[int, int] = (4, 4),
) -> str:
    """Gera 1 compasso (4/4, 3/4 ou 6/8) da Trilha 3 — Segunda Guitarra / Riffs / Solos."""
    notes = _scale_neighbors(chord.root_pc, key)
    _, n1, n2, n3, n4 = notes[0], notes[1], notes[2], notes[3], notes[4]
    sec_lower = section.lower()

    s_a, f_a = _guitar_melody_pos(n1, min_fret=3, max_fret=10)
    f_b = min(14, f_a + (n2 - n1))
    s_c, f_c = _guitar_melody_pos(n2, min_fret=4, max_fret=11)
    f_d = min(15, f_c + (n3 - n2))
    s_e, f_e = _guitar_melody_pos(n4, min_fret=5, max_fret=12)

    # ── 6/8 e 3/4 (ambos somam exatamente 6 colcheias) ──
    if time_sig in ((6, 8), (3, 4)):
        if "solo" in sec_lower or "intro" in sec_lower:
            if bar_index % 2 == 0:
                return " ".join([
                    f"{f_a}.{s_a}{{h}}.8",
                    f"{f_b}.{s_a}.8",
                    f"{f_c}.{s_c}{{sl}}.8",
                    f"{f_d}.{s_c}.8",
                    f"{f_e}.{s_e}{{v}}.4",
                ])
            return " ".join([
                f"{f_d}.{s_c}{{h}}.8",
                f"{f_c}.{s_c}.8",
                f"{f_d}.{s_c}{{b (0 2)}}.8",
                f"{f_c}.{s_c}.8",
                f"{f_a}.{s_a}{{v}}.4",
            ])
        if "refr" in sec_lower or "chorus" in sec_lower:
            if bar_index % 2 == 0:
                return " ".join([
                    "r.4",
                    f"{f_c}.{s_c}{{h}}.8",
                    f"{f_d}.{s_c}.8",
                    f"{f_e}.{s_e}{{v}}.4",
                ])
            return " ".join([
                "r.4",
                f"{f_c}.{s_c}{{sl}}.8",
                f"{f_d}.{s_c}.8",
                f"{f_e}.{s_e}{{v}}.4",
            ])
        if bar_index % 2 == 0:
            if time_sig == (6, 8):
                return f"r.4{{d}} {f_c}.{s_c}{{lr}}.4{{d}}"
            return f"r.4 {f_c}.{s_c}{{lr}}.2"
        return " ".join([
            "r.4",
            f"{f_a}.{s_a}{{h}}.8",
            f"{f_b}.{s_a}.8",
            f"{f_c}.{s_c}{{v}}.4",
        ])

    # ── 4/4 (8 colcheias) ──
    if "solo" in sec_lower or "intro" in sec_lower:
        if bar_index % 2 == 0:
            return " ".join([
                f"{f_a}.{s_a}{{h}}.8",
                f"{f_b}.{s_a}.8",
                f"{f_c}.{s_c}{{sl}}.8",
                f"{f_d}.{s_c}.8",
                f"{f_e}.{s_e}{{v}}.4",
                f"{f_d}.{s_c}{{b (0 2)}}.8",
                f"{f_c}.{s_c}.8",
            ])
        return " ".join([
            f"{f_d}.{s_c}{{h}}.8",
            f"{f_c}.{s_c}.8",
            f"{f_b}.{s_a}{{sl}}.8",
            f"{f_a}.{s_a}.8",
            f"{f_a}.{s_a}{{v}}.2",
        ])

    if "refr" in sec_lower or "chorus" in sec_lower:
        if bar_index % 2 == 0:
            return " ".join([
                "r.4",
                f"{f_c}.{s_c}{{h}}.8",
                f"{f_d}.{s_c}.8",
                f"{f_e}.{s_e}{{v}}.4",
                f"{f_d}.{s_c}.4",
            ])
        return " ".join([
            "r.2",
            f"{f_c}.{s_c}{{sl}}.8",
            f"{f_d}.{s_c}.8",
            f"{f_e}.{s_e}{{v}}.4",
        ])

    if bar_index % 2 == 0:
        return f"r.2 {f_c}.{s_c}{{lr}}.2"

    return " ".join([
        "r.2",
        f"{f_a}.{s_a}{{h}}.8",
        f"{f_b}.{s_a}.8",
        f"{f_c}.{s_c}{{v}}.4",
    ])


def render_percussion_bar(section: str, time_sig: Tuple[int, int] = (4, 4)) -> str:
    """Gera 1 compasso da Trilha 4 opcional — Percussão Acústica (GM Percussion, canal 9)."""
    energy = _section_energy(section)
    snare = "SnareHit" if energy == "high" else "SnareSideStick"

    if time_sig == (6, 8):
        # 6/8: acento no 1 (bumbo) e no 4 (caixa/aro) com condução leve de chimbal
        return " ".join([
            "(KickHit HiHatClosed).8",
            "HiHatClosed.8",
            "HiHatClosed.8",
            f"({snare} HiHatClosed).8",
            "HiHatClosed.8",
            "HiHatClosed.8",
        ])

    if time_sig == (3, 4):
        # 3/4: valsa/MPB ternária (bumbo no 1, aro/caixa leve no 2 e 3)
        return " ".join([
            "(KickHit HiHatClosed).4",
            f"({snare} HiHatClosed).4",
            "HiHatClosed.8",
            f"({snare} HiHatClosed).8",
        ])

    # 4/4: groove acústico pop-rock / cajón (8 colcheias)
    if energy == "high":
        return " ".join([
            "(KickHit HiHatClosed).8",
            "HiHatClosed.8",
            f"({snare} HiHatClosed).8",
            "HiHatClosed.8",
            "(KickHit HiHatClosed).8",
            "(KickHit HiHatClosed).8",
            f"({snare} HiHatClosed).8",
            "HiHatClosed.8",
        ])
    return " ".join([
        "(KickHit HiHatClosed).8",
        "HiHatClosed.8",
        f"({snare} HiHatClosed).8",
        "HiHatClosed.8",
        "(KickHit HiHatClosed).8",
        "HiHatClosed.8",
        f"({snare} HiHatClosed).8",
        "HiHatClosed.8",
    ])
