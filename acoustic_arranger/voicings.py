"""Voicings acústicos ergonômicos (Pop/Rock + MPB/Bossa) e condução de vozes (voice leading)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple

from .theory import ParsedChord

# Afinação padrão do violão em ordem alphaTex:
# índice 0 = corda 1 (e4 = MIDI 64) ... índice 5 = corda 6 (E2 = MIDI 40)
GUITAR_TUNING_TEX: Tuple[int, ...] = (64, 59, 55, 50, 45, 40)


@dataclass(frozen=True)
class Voicing:
    """Posição de acorde no violão.

    `frets` usa ordem de cordas alphaTex: (corda1_e4, corda2_B3, corda3_G3, corda4_D3, corda5_A2, corda6_E2).
    `-1` = corda abafada/não tocada; `0` = corda solta.
    """
    frets: Tuple[int, int, int, int, int, int]
    barre_fret: Optional[int] = None
    label: str = ""

    @property
    def active_strings(self) -> List[Tuple[int, int]]:
        """Retorna pares (string_alphatex_1_a_6, fret) da corda mais grave (6) para a mais aguda (1)."""
        out: List[Tuple[int, int]] = []
        for idx in range(5, -1, -1):
            f = self.frets[idx]
            if f >= 0:
                out.append((idx + 1, f))
        return out

    @property
    def bass_note(self) -> Tuple[int, int]:
        active = self.active_strings
        return active[0] if active else (6, 0)

    @property
    def open_string_count(self) -> int:
        return sum(1 for f in self.frets if f == 0)

    @property
    def center_fret(self) -> float:
        fretted = [f for f in self.frets if f > 0]
        if not fretted:
            return 0.0
        return sum(fretted) / len(fretted)

    @property
    def top_midi(self) -> int:
        for idx in range(6):
            if self.frets[idx] >= 0:
                return GUITAR_TUNING_TEX[idx] + self.frets[idx]
        return 64

    @property
    def midi_pitches(self) -> Tuple[int, ...]:
        return tuple(
            GUITAR_TUNING_TEX[idx] + self.frets[idx]
            for idx in range(5, -1, -1)
            if self.frets[idx] >= 0
        )


def is_ergonomic(voicing: Voicing) -> bool:
    """Valida a regra ergonômica: abertura máxima de 4 casas sem pestana (e <= 3 casas acima da pestana)."""
    fretted = [f for f in voicing.frets if f > 0]
    if not fretted:
        return True
    span = max(fretted) - min(fretted)
    if voicing.barre_fret is None:
        return span <= 4
    return min(fretted) >= voicing.barre_fret and (max(fretted) - voicing.barre_fret) <= 3


# Catálogo expandido de voicings acústicos abertos + MPB (7M, m7(b5), dim, 6/9, 7(9), 7(b13), sus4, add9).
# Ordem das casas: [corda1(e), corda2(B), corda3(G), corda4(D), corda5(A), corda6(E)]
OPEN_VOICINGS: Dict[Tuple[int, str], List[Voicing]] = {
    # C (0)
    (0, "maj"): [
        Voicing((0, 1, 0, 2, 3, -1), label="C aberto"),
        Voicing((3, 5, 5, 5, 3, -1), barre_fret=3, label="C pos 3"),
    ],
    (0, "add9"): [
        Voicing((3, 3, 0, 2, 3, -1), label="Cadd9 aberto"),
        Voicing((0, 3, 0, 2, 3, -1), label="Cadd9 (mi solta)"),
    ],
    (0, "6/9"): [
        Voicing((0, 3, 2, 2, 3, -1), label="C6/9 MPB"),
        Voicing((3, 3, 2, 2, 3, -1), label="C6/9 fechado"),
    ],
    (0, "maj7"): [
        Voicing((0, 0, 0, 2, 3, -1), label="C7M aberto"),
        Voicing((3, 5, 4, 5, 3, -1), barre_fret=3, label="C7M pos 3"),
    ],
    (0, "7"): [Voicing((0, 1, 3, 2, 3, -1), label="C7 aberto")],
    (0, "7(9)"): [Voicing((0, 3, 3, 2, 3, -1), label="C7(9) MPB")],
    (0, "7(b13)"): [Voicing((-1, 1, 3, 2, 3, -1), label="C7(b13) MPB")],
    (0, "min"): [Voicing((3, 4, 5, 5, 3, -1), barre_fret=3, label="Cm pos 3")],
    (0, "m7"): [Voicing((3, 4, 3, 5, 3, -1), barre_fret=3, label="Cm7 pos 3")],
    (0, "m7b5"): [Voicing((-1, 4, 3, 4, 3, -1), label="Cm7(b5) MPB")],
    (0, "dim"): [Voicing((-1, 4, 2, 4, 3, -1), label="Cdim MPB")],
    (0, "sus2"): [Voicing((3, 3, 0, 0, 3, -1), label="Csus2")],
    (0, "sus4"): [Voicing((0, 1, 0, 3, 3, -1), label="Csus4")],

    # C# / Db (1)
    (1, "maj"): [Voicing((4, 6, 6, 6, 4, -1), barre_fret=4, label="C# pos 4")],
    (1, "maj7"): [Voicing((4, 6, 5, 6, 4, -1), barre_fret=4, label="Db7M pos 4")],
    (1, "min"): [
        Voicing((4, 5, 6, 6, 4, -1), barre_fret=4, label="C#m pos 4"),
        Voicing((0, 5, 6, 6, 4, -1), label="C#m aberto"),
    ],
    (1, "m7"): [
        Voicing((0, 5, 4, 6, 4, -1), label="C#m7 aberto"),
        Voicing((4, 5, 4, 6, 4, -1), barre_fret=4, label="C#m7 pos 4"),
    ],
    (1, "m7b5"): [Voicing((0, 5, 4, 5, 4, -1), label="C#m7(b5) aberto MPB")],
    (1, "dim"): [Voicing((-1, 5, 3, 5, 4, -1), label="C#dim MPB")],
    (1, "7(9)"): [Voicing((-1, 4, 4, 3, 4, -1), label="C#7(9) MPB")],
    (1, "7(b13)"): [Voicing((-1, 6, 4, 3, 4, -1), label="C#7(b13) MPB")],

    # D (2)
    (2, "maj"): [
        Voicing((2, 3, 2, 0, -1, -1), label="D aberto"),
        Voicing((5, 7, 7, 7, 5, -1), barre_fret=5, label="D pos 5"),
    ],
    (2, "add9"): [Voicing((0, 3, 2, 0, -1, -1), label="Dadd9/sus2 aberto")],
    (2, "6/9"): [Voicing((0, 0, 2, 0, 0, -1), label="D6/9 aberto MPB")],
    (2, "sus2"): [Voicing((0, 3, 2, 0, -1, -1), label="Dsus2 aberto")],
    (2, "sus4"): [Voicing((3, 3, 2, 0, -1, -1), label="Dsus4 aberto")],
    (2, "maj7"): [Voicing((2, 2, 2, 0, -1, -1), label="D7M aberto")],
    (2, "7"): [Voicing((2, 1, 2, 0, -1, -1), label="D7 aberto")],
    (2, "7(9)"): [
        Voicing((0, 1, 2, 0, -1, -1), label="D7(9) aberto MPB"),
        Voicing((-1, 5, 5, 4, 5, -1), label="D7(9) pos 5"),
    ],
    (2, "7(b13)"): [Voicing((2, 1, 3, 0, -1, -1), label="D7(b13) aberto MPB")],
    (2, "min"): [
        Voicing((1, 3, 2, 0, -1, -1), label="Dm aberto"),
        Voicing((5, 6, 7, 7, 5, -1), barre_fret=5, label="Dm pos 5"),
    ],
    (2, "m7"): [Voicing((1, 1, 2, 0, -1, -1), label="Dm7 aberto")],
    (2, "m7b5"): [Voicing((1, 1, 1, 0, -1, -1), label="Dm7(b5) aberto MPB")],
    (2, "dim"): [Voicing((1, 0, 1, 0, -1, -1), label="Ddim aberto MPB")],

    # D# / Eb (3)
    (3, "maj"): [Voicing((6, 8, 8, 8, 6, -1), barre_fret=6, label="Eb pos 6")],
    (3, "maj7"): [Voicing((3, 3, 3, 1, -1, -1), label="Eb7M aberto")],
    (3, "min"): [Voicing((6, 7, 8, 8, 6, -1), barre_fret=6, label="Ebm pos 6")],
    (3, "dim"): [Voicing((2, 1, 2, 1, -1, -1), label="D#dim MPB")],
    (3, "m7b5"): [Voicing((2, 2, 2, 1, -1, -1), label="D#m7(b5) MPB")],

    # E (4)
    (4, "maj"): [
        Voicing((0, 0, 1, 2, 2, 0), label="E aberto"),
        Voicing((0, 5, 4, 6, 7, 0), label="E aberto médio"),
    ],
    (4, "6/9"): [Voicing((2, 2, 1, 2, 2, 0), label="E6/9 MPB")],
    (4, "min"): [
        Voicing((0, 0, 0, 2, 2, 0), label="Em aberto"),
        Voicing((3, 3, 0, 2, 2, 0), label="Em7 aberto"),
    ],
    (4, "m7"): [
        Voicing((3, 3, 0, 2, 2, 0), label="Em7 pop rock"),
        Voicing((0, 0, 0, 0, 2, 0), label="Em7 aberto simples"),
    ],
    (4, "m7b5"): [Voicing((0, 3, 0, 2, 1, 0), label="Em7(b5) aberto MPB")],
    (4, "dim"): [Voicing((0, 2, 0, 2, 1, 0), label="Edim aberto MPB")],
    (4, "7"): [Voicing((0, 0, 1, 0, 2, 0), label="E7 aberto")],
    (4, "7(9)"): [Voicing((2, 3, 1, 2, 2, 0), label="E7(9) aberto MPB")],
    (4, "7(b13)"): [Voicing((0, 1, 1, 0, 2, 0), label="E7(b13) aberto MPB")],
    (4, "maj7"): [Voicing((0, 0, 1, 1, 2, 0), label="E7M aberto")],
    (4, "sus4"): [Voicing((0, 0, 2, 2, 2, 0), label="Esus4 aberto")],
    (4, "add9"): [Voicing((2, 0, 1, 2, 2, 0), label="Eadd9 aberto")],

    # F (5)
    (5, "maj"): [
        Voicing((0, 1, 2, 3, 3, -1), label="Fmaj7/F aberto"),
        Voicing((1, 1, 2, 3, 3, 1), barre_fret=1, label="F pestana"),
    ],
    (5, "maj7"): [Voicing((0, 1, 2, 3, -1, -1), label="F7M aberto")],
    (5, "6/9"): [Voicing((3, 3, 2, 3, 0, 1), label="F6/9 MPB")],
    (5, "add9"): [Voicing((3, 1, 2, 3, -1, -1), label="Fadd9 aberto")],
    (5, "min"): [Voicing((1, 1, 1, 3, 3, 1), barre_fret=1, label="Fm pestana")],
    (5, "m7"): [Voicing((1, 1, 1, 1, 3, 1), barre_fret=1, label="Fm7 pestana")],
    (5, "m7b5"): [Voicing((-1, 0, 1, 1, -1, 1), label="Fm7(b5) MPB")],
    (5, "dim"): [Voicing((1, 0, 1, 0, -1, 1), label="Fdim MPB")],
    (5, "7(9)"): [Voicing((3, 4, 2, 1, 3, 1), barre_fret=1, label="F7(9)")],
    (5, "7(b13)"): [Voicing((-1, 2, 2, 1, -1, 1), label="F7(b13) MPB")],

    # F# / Gb (6)
    (6, "maj"): [Voicing((2, 2, 3, 4, 4, 2), barre_fret=2, label="F# pestana")],
    (6, "min"): [
        Voicing((2, 2, 2, 4, 4, 2), barre_fret=2, label="F#m pestana"),
        Voicing((0, 2, 2, 4, 4, 2), label="F#m11 aberto"),
    ],
    (6, "m7"): [
        Voicing((0, 2, 2, 2, 4, 2), label="F#m7 aberto"),
        Voicing((2, 2, 2, 2, 4, 2), barre_fret=2, label="F#m7 pestana"),
    ],
    (6, "m7b5"): [Voicing((0, 1, 2, 2, -1, 2), label="F#m7(b5) MPB")],
    (6, "dim"): [Voicing((-1, 1, 2, 1, -1, 2), label="F#dim MPB")],
    (6, "7(b13)"): [Voicing((-1, 3, 3, 2, -1, 2), label="F#7(b13) MPB")],

    # G (7)
    (7, "maj"): [
        Voicing((3, 3, 0, 0, 2, 3), label="G aberto (pop rock)"),
        Voicing((3, 0, 0, 0, 2, 3), label="G aberto clássico"),
        Voicing((3, 3, 4, 5, 5, 3), barre_fret=3, label="G pos 3"),
    ],
    (7, "add9"): [Voicing((3, 0, 2, 0, 2, 3), label="Gadd9 aberto")],
    (7, "6/9"): [Voicing((0, 0, 2, 0, 2, 3), label="G6/9 aberto MPB")],
    (7, "7"): [Voicing((1, 0, 0, 0, 2, 3), label="G7 aberto")],
    (7, "7(9)"): [Voicing((1, 0, 2, 0, 2, 3), label="G7(9) aberto MPB")],
    (7, "7(b13)"): [Voicing((-1, 4, 4, 3, -1, 3), label="G7(b13) MPB")],
    (7, "maj7"): [Voicing((2, 0, 0, 0, 2, 3), label="G7M aberto")],
    (7, "min"): [Voicing((3, 3, 3, 5, 5, 3), barre_fret=3, label="Gm pos 3")],
    (7, "m7"): [Voicing((3, 3, 3, 3, 5, 3), barre_fret=3, label="Gm7 pos 3")],
    (7, "m7b5"): [Voicing((-1, 2, 3, 3, -1, 3), label="Gm7(b5) MPB")],
    (7, "dim"): [Voicing((-1, 2, 3, 2, -1, 3), label="Gdim MPB")],
    (7, "sus4"): [Voicing((3, 1, 0, 0, 3, 3), label="Gsus4 aberto")],

    # G# / Ab (8)
    (8, "maj"): [Voicing((4, 4, 5, 6, 6, 4), barre_fret=4, label="Ab pos 4")],
    (8, "min"): [Voicing((4, 4, 4, 6, 6, 4), barre_fret=4, label="G#m pos 4")],
    (8, "m7"): [Voicing((4, 4, 4, 4, 6, 4), barre_fret=4, label="G#m7 pos 4")],
    (8, "m7b5"): [Voicing((-1, 3, 4, 4, -1, 4), label="G#m7(b5) MPB")],
    (8, "dim"): [Voicing((-1, 3, 4, 3, -1, 4), label="G#dim MPB")],
    (8, "7(b13)"): [Voicing((-1, 5, 5, 4, -1, 4), label="Ab7(b13) MPB")],

    # A (9)
    (9, "maj"): [
        Voicing((0, 2, 2, 2, 0, -1), label="A aberto"),
        Voicing((0, 0, 2, 2, 0, -1), label="Asus2 aberto"),
        Voicing((5, 5, 6, 7, 7, 5), barre_fret=5, label="A pos 5"),
    ],
    (9, "add9"): [Voicing((0, 0, 2, 2, 0, -1), label="Aadd9/Asus2 aberto")],
    (9, "6/9"): [Voicing((2, 0, 4, 4, 0, -1), label="A6/9 aberto MPB")],
    (9, "sus2"): [Voicing((0, 0, 2, 2, 0, -1), label="Asus2 aberto")],
    (9, "sus4"): [Voicing((0, 3, 2, 2, 0, -1), label="Asus4 aberto")],
    (9, "7"): [Voicing((0, 2, 0, 2, 0, -1), label="A7 aberto")],
    (9, "7(9)"): [Voicing((0, 0, 0, 2, 0, -1), label="A7(9) aberto MPB")],
    (9, "7(b13)"): [Voicing((1, 2, 0, 2, 0, -1), label="A7(b13) aberto MPB")],
    (9, "maj7"): [Voicing((0, 2, 1, 2, 0, -1), label="A7M aberto")],
    (9, "min"): [
        Voicing((0, 1, 2, 2, 0, -1), label="Am aberto"),
        Voicing((5, 5, 5, 7, 7, 5), barre_fret=5, label="Am pos 5"),
    ],
    (9, "m7"): [
        Voicing((0, 1, 0, 2, 0, -1), label="Am7 aberto"),
        Voicing((3, 1, 0, 2, 0, -1), label="Am7 (sol na ponta)"),
    ],
    (9, "m7b5"): [Voicing((0, 1, 0, 1, 0, -1), label="Am7(b5) aberto MPB")],
    (9, "dim"): [Voicing((-1, 1, 2, 1, 0, -1), label="Adim aberto MPB")],

    # A# / Bb (10)
    (10, "maj"): [Voicing((1, 3, 3, 3, 1, -1), barre_fret=1, label="Bb pos 1")],
    (10, "maj7"): [Voicing((1, 3, 2, 3, 1, -1), barre_fret=1, label="Bb7M pos 1")],
    (10, "min"): [Voicing((1, 2, 3, 3, 1, -1), barre_fret=1, label="Bbm pos 1")],
    (10, "m7"): [Voicing((1, 2, 1, 3, 1, -1), barre_fret=1, label="Bbm7 pos 1")],
    (10, "m7b5"): [Voicing((-1, 2, 1, 2, 1, -1), label="Bbm7(b5) MPB")],
    (10, "dim"): [Voicing((-1, 2, 0, 2, 1, -1), label="Bbdim MPB")],
    (10, "7(9)"): [Voicing((-1, 1, 1, 0, 1, -1), label="Bb7(9) MPB")],

    # B (11)
    (11, "maj"): [
        Voicing((2, 4, 4, 4, 2, -1), barre_fret=2, label="B pos 2"),
        Voicing((0, 0, 4, 4, 2, -1), label="Badd11 aberto"),
    ],
    (11, "min"): [
        Voicing((2, 3, 4, 4, 2, -1), barre_fret=2, label="Bm pos 2"),
        Voicing((0, 3, 4, 4, 2, -1), label="Bm11 aberto"),
    ],
    (11, "m7"): [
        Voicing((2, 3, 2, 4, 2, -1), barre_fret=2, label="Bm7 pos 2"),
        Voicing((0, 3, 2, 4, 2, -1), label="Bm7 aberto"),
    ],
    (11, "m7b5"): [Voicing((1, 3, 2, 3, 2, -1), label="Bm7(b5) MPB")],
    (11, "dim"): [Voicing((1, 3, 1, 3, 2, -1), label="Bdim MPB")],
    (11, "7"): [Voicing((2, 0, 2, 1, 2, -1), label="B7 aberto")],
    (11, "7(9)"): [Voicing((-1, 2, 2, 1, 2, -1), label="B7(9) MPB")],
    (11, "7(b13)"): [Voicing((0, 0, 2, 1, 2, -1), label="B7(b13) aberto MPB")],
}

# Inversões comuns no violão acústico e MPB (slash chords)
SLASH_VOICINGS: Dict[Tuple[int, str, int], List[Voicing]] = {
    (0, "maj", 4): [Voicing((0, 1, 0, 2, 3, 0), label="C/E aberto")],
    (0, "maj7", 4): [Voicing((0, 0, 0, 2, 3, 0), label="C7M/E aberto")],
    (0, "maj", 7): [Voicing((0, 1, 0, 2, 3, 3), label="C/G aberto")],
    (0, "add9", 7): [Voicing((3, 3, 0, 2, 3, 3), label="Cadd9/G aberto")],
    (0, "maj7", 7): [Voicing((0, 0, 0, 2, 3, 3), label="C7M/G aberto")],
    (2, "maj", 6): [Voicing((2, 3, 2, 0, 0, 2), label="D/F# aberto")],
    (2, "add9", 6): [Voicing((0, 3, 2, 0, 0, 2), label="D/F# aberto")],
    (2, "maj", 9): [Voicing((2, 3, 2, 0, 0, -1), label="D/A aberto")],
    (2, "min", 0): [Voicing((1, 3, 2, 0, 3, -1), label="Dm/C aberto")],
    (2, "min", 5): [Voicing((1, 3, 2, 3, -1, 1), barre_fret=1, label="Dm/F")],
    (4, "maj", 8): [Voicing((0, 0, 1, 2, -1, 4), label="E/G# aberto")],
    (4, "min", 2): [Voicing((0, 0, 0, 0, -1, -1), label="Em/D aberto")],
    (4, "min", 11): [Voicing((0, 0, 0, 2, 2, -1), label="Em/B aberto")],
    (5, "maj", 9): [Voicing((0, 1, 2, 3, 0, -1), label="F/A aberto MPB")],
    (5, "maj7", 9): [Voicing((0, 1, 2, 3, 0, -1), label="F7M/A aberto MPB")],
    (5, "maj", 0): [Voicing((0, 1, 2, 3, 3, -1), label="F/C aberto")],
    (7, "maj", 11): [Voicing((3, 3, 0, 0, 2, -1), label="G/B aberto")],
    (7, "maj7", 11): [Voicing((2, 0, 0, 0, 2, -1), label="G7M/B aberto")],
    (7, "maj", 2): [Voicing((3, 0, 0, 0, -1, -1), label="G/D aberto")],
    (9, "min", 7): [Voicing((0, 1, 2, 2, 0, 3), label="Am/G aberto")],
    (9, "m7", 7): [Voicing((0, 1, 0, 2, 0, 3), label="Am7/G aberto")],
    (9, "min", 4): [Voicing((0, 1, 2, 2, 0, 0), label="Am/E aberto")],
    (9, "maj", 1): [Voicing((0, 2, 2, 2, 4, -1), label="A/C# aberto")],
    (11, "min", 9): [Voicing((2, 3, 4, 4, 0, -1), label="Bm/A aberto")],
}


def _movable_fallback(root_pc: int, quality: str) -> Voicing:
    """Forma móvel ergonômica com pestana (E-shape ou A-shape) caso o acorde não esteja no catálogo aberto."""
    fret_e = (root_pc - 4) % 12 or 12
    fret_a = (root_pc - 9) % 12 or 12

    if fret_a <= fret_e and fret_a <= 7:
        b = fret_a
        if quality == "m7b5":
            return Voicing((-1, b + 1, b, b + 1, b, -1), label=f"m7(b5) pos {b}")
        if quality == "dim":
            return Voicing((-1, b + 1, b - 1 if b > 0 else 0, b + 1, b, -1), label=f"dim pos {b}")
        if quality in ("min", "m7"):
            frets = (b, b + 1, b + 2 if quality == "min" else b, b + 2, b, -1)
        elif quality in ("7", "7(9)", "7(b13)"):
            frets = (b, b + 2, b, b + 2, b, -1)
        elif quality == "maj7":
            frets = (b, b + 2, b + 1, b + 2, b, -1)
        else:
            frets = (b, b + 2, b + 2, b + 2, b, -1)
        return Voicing(frets, barre_fret=b, label=f"A-shape pos {b}")

    b = min(fret_e, 10)
    if quality in ("min", "m7"):
        frets = (b, b, b, b + 2 if quality == "min" else b, b + 2, b)
    elif quality in ("7", "7(9)", "7(b13)"):
        frets = (b, b, b + 1, b, b + 2, b)
    else:
        frets = (b, b, b + 1, b + 2, b + 2, b)
    return Voicing(frets, barre_fret=b, label=f"E-shape pos {b}")


def candidate_voicings(chord: ParsedChord) -> List[Voicing]:
    """Retorna todos os voicings acústicos ergonômicos válidos para o acorde."""
    candidates: List[Voicing] = []

    if chord.bass is not None and chord.bass_pc != chord.root_pc:
        slash = SLASH_VOICINGS.get((chord.root_pc, chord.quality, chord.bass_pc))
        if not slash:
            base_q = "min" if chord.quality in ("min", "m7") else "maj"
            slash = SLASH_VOICINGS.get((chord.root_pc, base_q, chord.bass_pc))
        if slash:
            candidates.extend(slash)

    exact = OPEN_VOICINGS.get((chord.root_pc, chord.quality))
    if exact:
        candidates.extend(exact)

    if not candidates:
        if chord.quality in ("7(9)", "7(b13)"):
            fb = OPEN_VOICINGS.get((chord.root_pc, "7"))
            if fb:
                candidates.extend(fb)
        elif chord.quality == "6/9":
            fb = OPEN_VOICINGS.get((chord.root_pc, "maj7")) or OPEN_VOICINGS.get((chord.root_pc, "maj"))
            if fb:
                candidates.extend(fb)
        else:
            base_q = "min" if chord.quality in ("min", "m7", "dim", "m7b5") else "maj"
            base_list = OPEN_VOICINGS.get((chord.root_pc, base_q))
            if base_list:
                candidates.extend(base_list)

    if not candidates:
        candidates.append(_movable_fallback(chord.root_pc, chord.quality))

    ergonomic = [v for v in candidates if is_ergonomic(v)]
    return ergonomic if ergonomic else [_movable_fallback(chord.root_pc, chord.quality)]


def _voice_leading_cost(prev: Voicing, curr: Voicing) -> float:
    hand_shift = abs(prev.center_fret - curr.center_fret) * 1.4
    top_move = abs(prev.top_midi - curr.top_midi) * 0.55
    prev_pitches = set(prev.midi_pitches)
    curr_pitches = set(curr.midi_pitches)
    common_bonus = len(prev_pitches & curr_pitches) * 0.65
    open_bonus = curr.open_string_count * 0.35
    barre_penalty = 0.7 if curr.barre_fret is not None else 0.0
    return hand_shift + top_move + barre_penalty - common_bonus - open_bonus


def choose_voicing_sequence(chords: Sequence[ParsedChord]) -> List[Voicing]:
    """Seleciona a sequência ótima de voicings via programação dinâmica (Viterbi) para condução de vozes."""
    if not chords:
        return []

    layers: List[List[Voicing]] = [candidate_voicings(ch) for ch in chords]
    dp: List[List[Tuple[float, int]]] = []
    dp.append([
        (v.center_fret * 0.5 - v.open_string_count * 0.5 + (0.8 if v.barre_fret is not None else 0.0), -1)
        for v in layers[0]
    ])

    for i in range(1, len(layers)):
        row: List[Tuple[float, int]] = []
        for curr in layers[i]:
            best_c = 1e9
            best_k = 0
            for k, prev in enumerate(layers[i - 1]):
                c = dp[i - 1][k][0] + _voice_leading_cost(prev, curr)
                if c < best_c:
                    best_c = c
                    best_k = k
            row.append((best_c, best_k))
        dp.append(row)

    last_row = dp[-1]
    cur = min(range(len(last_row)), key=lambda idx: last_row[idx][0])
    chosen: List[Voicing] = [layers[-1][cur]]
    for i in range(len(layers) - 1, 0, -1):
        cur = dp[i][cur][1]
        chosen.append(layers[i - 1][cur])
    chosen.reverse()
    return chosen
