"""Acoustic Arranger — gera arranjos multi-trilha no formato nativo alphaTex (.alphatab) do fretwork."""

from .theory import (
    ParsedChord,
    KeyAnalysis,
    parse_chord_symbol,
    detect_key,
    translate_power_chord,
    transpose_chord,
)
from .voicings import (
    Voicing,
    choose_voicing_sequence,
    is_ergonomic,
)
from .parser import (
    MeasureSpec,
    SongSpec,
    parse_chord_sheet,
)
from .exporter import (
    ArrangementStyle,
    TimeSignature,
    ArrangementResult,
    arrange_acoustic,
    generate_alphatab,
)
from .score_extractor import adapt_alphatab_to_acoustic

__all__ = [
    "ParsedChord",
    "KeyAnalysis",
    "parse_chord_symbol",
    "detect_key",
    "translate_power_chord",
    "transpose_chord",
    "Voicing",
    "choose_voicing_sequence",
    "is_ergonomic",
    "MeasureSpec",
    "SongSpec",
    "parse_chord_sheet",
    "ArrangementStyle",
    "TimeSignature",
    "ArrangementResult",
    "arrange_acoustic",
    "generate_alphatab",
    "adapt_alphatab_to_acoustic",
]
