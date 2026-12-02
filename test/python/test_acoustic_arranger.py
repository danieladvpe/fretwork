"""Testes unitários e de integração do módulo Python `acoustic_arranger`."""

from __future__ import annotations

import unittest
from pathlib import Path

from acoustic_arranger import (
    adapt_alphatab_to_acoustic,
    arrange_acoustic,
    choose_voicing_sequence,
    detect_key,
    is_ergonomic,
    parse_chord_sheet,
    parse_chord_symbol,
    translate_power_chord,
    transpose_chord,
)

EXAMPLES_DIR = Path(__file__).resolve().parents[2] / "acoustic_arranger" / "examples"
EXAMPLE_POP_ROCK = EXAMPLES_DIR / "pop_rock_br_2000s.txt"
EXAMPLE_MPB_6_8 = EXAMPLES_DIR / "mpb_6_8.txt"


class TestAcousticArranger(unittest.TestCase):
    def test_detects_key_and_translates_power_chords(self) -> None:
        text = EXAMPLE_POP_ROCK.read_text(encoding="utf-8")
        res = arrange_acoustic(text, style="hybrid")

        self.assertEqual(res.key.tonic_name, "G")
        self.assertEqual(res.key.mode, "major")
        self.assertEqual(res.key.alphatex_ks, "G")
        self.assertIn("Em", res.key.harmonic_field)
        self.assertIn("D", res.key.harmonic_field)
        self.assertIn("C", res.key.harmonic_field)

        converted = dict(res.converted_power_chords)
        self.assertEqual(converted["G5"], "G")
        self.assertEqual(converted["D5"], "D")
        self.assertEqual(converted["E5"], "Em7")
        self.assertEqual(converted["C5"], "Cadd9")

    def test_ergonomic_voicings_and_voice_leading(self) -> None:
        text = EXAMPLE_POP_ROCK.read_text(encoding="utf-8")
        res = arrange_acoustic(text, style="hybrid")

        self.assertEqual(len(res.voicings), len(res.song.measures))
        for v in res.voicings:
            self.assertTrue(is_ergonomic(v), f"Voicing não ergonômico: {v}")
            fretted = [f for f in v.frets if f > 0]
            if v.barre_fret is None and fretted:
                self.assertLessEqual(max(fretted) - min(fretted), 4)

        shifts = [
            abs(res.voicings[i].center_fret - res.voicings[i - 1].center_fret)
            for i in range(1, len(res.voicings))
        ]
        self.assertLess(sum(shifts) / len(shifts), 2.5)

    def test_generates_three_synchronized_tracks_and_guitar_techniques(self) -> None:
        text = EXAMPLE_POP_ROCK.read_text(encoding="utf-8")
        res = arrange_acoustic(text, style="hybrid")
        tex = res.alphatex

        self.assertIn('\\track ("Violao Base (Harmonia Acustica)" "Violao")', tex)
        self.assertIn("\\instrument 25", tex)
        self.assertIn('\\track ("Linha de Baixo" "Baixo")', tex)
        self.assertIn("\\instrument 33", tex)
        self.assertIn('\\track ("Segunda Guitarra / Riffs / Solos" "Riffs")', tex)
        self.assertIn("\\instrument 24", tex)
        self.assertNotIn("\\instrument percussion", tex)

        self.assertIn("{h}", tex)
        self.assertIn("{sl}", tex)
        self.assertIn("{v}", tex)
        self.assertIn("{b (0 2)}", tex)
        self.assertIn("{lr}", tex)
        self.assertEqual(len(res.song.measures), 28)

    def test_capo_transposes_guitar_shapes_preserving_real_key(self) -> None:
        sheet = "Title: Em La Maior\nBPM: 100\n[Verso]\nA  E  F#m  D"
        res = arrange_acoustic(sheet, capo=2, style="arpeggio")
        self.assertEqual(res.capo, 2)
        self.assertEqual(res.key.tonic_name, "A")
        self.assertIn("\\capo 2", res.alphatex)
        # Shapes relativos ao Capo 2 (A -> G, E -> D, F#m -> Em, D -> C)
        self.assertIn('ch "G"', res.alphatex)
        self.assertIn('ch "D"', res.alphatex)
        self.assertIn('ch "Em"', res.alphatex)
        self.assertIn('ch "C"', res.alphatex)
        for v in res.voicings:
            self.assertTrue(is_ergonomic(v))
            self.assertGreaterEqual(v.open_string_count, 1)

        a_chord = parse_chord_symbol("A")
        assert a_chord is not None
        self.assertEqual(transpose_chord(a_chord, -2).root, "G")

    def test_mpb_complex_chords_and_6_8_with_percussion(self) -> None:
        text = EXAMPLE_MPB_6_8.read_text(encoding="utf-8")
        res = arrange_acoustic(text, style="hybrid", include_percussion=True)

        self.assertEqual(res.song.time_num, 6)
        self.assertEqual(res.song.time_denom, 8)
        self.assertEqual(res.key.tonic_name, "C")
        self.assertEqual(res.key.mode, "major")
        self.assertIn("\\ts (6 8)", res.alphatex)
        self.assertIn('\\track ("Percussao Acustica" "Perc")', res.alphatex)
        self.assertIn("\\instrument percussion", res.alphatex)
        self.assertIn("\\articulation defaults", res.alphatex)
        self.assertIn("KickHit", res.alphatex)
        self.assertIn("HiHatClosed", res.alphatex)

        for v in res.voicings:
            self.assertTrue(is_ergonomic(v), f"Voicing MPB não ergonômico: {v}")

        # Validar acordes complexos específicos da MPB e baixos invertidos
        for sym, expected_qual in (
            ("C7M", "maj7"),
            ("Bm7(b5)", "m7b5"),
            ("C#dim", "dim"),
            ("C6/9", "6/9"),
            ("G7(9)", "7(9)"),
            ("E7(b13)", "7(b13)"),
            ("C/E", "maj"),
            ("F/A", "maj"),
            ("Am/G", "min"),
        ):
            parsed = parse_chord_symbol(sym)
            self.assertIsNotNone(parsed, f"Falha ao parsear {sym}")
            assert parsed is not None
            self.assertEqual(parsed.quality, expected_qual)

    def test_ternary_3_4_time_signature_and_percussion(self) -> None:
        sheet = "Title: Valsa Acustica\nCompasso: 3/4\nBPM: 96\n[Verso]\nG  Em7  C6/9  D7(9)"
        res = arrange_acoustic(sheet, style="strum", include_percussion=True)
        self.assertEqual((res.song.time_num, res.song.time_denom), (3, 4))
        self.assertIn("\\ts (3 4)", res.alphatex)
        self.assertIn("\\instrument percussion", res.alphatex)

    def test_parses_compact_bar_chord_list_and_minor_power_chords(self) -> None:
        compact = "Title: Balada Em\nBPM: 92\n| Em | C | G | D |"
        spec = parse_chord_sheet(compact)
        self.assertEqual(spec.title, "Balada Em")
        self.assertEqual(spec.bpm, 92)
        self.assertEqual([m.chord.display_name for m in spec.measures], ["Em", "C", "G", "D"])

        key = detect_key([m.chord for m in spec.measures])
        self.assertEqual(key.tonic_name, "E")
        self.assertEqual(key.mode, "minor")

        res = arrange_acoustic(compact, style="arpeggio")
        self.assertIn("\\ks EMinor", res.alphatex)

        a5 = parse_chord_symbol("A5")
        assert a5 is not None
        key_am = detect_key([c for c in (parse_chord_symbol(x) for x in ("Am", "F", "C", "G")) if c])
        translated = translate_power_chord(a5, key_am)
        self.assertEqual(translated.quality, "m7")
        self.assertTrue(is_ergonomic(choose_voicing_sequence([translated])[0]))

    def test_adapt_alphatab_electric_power_chords_to_acoustic(self) -> None:
        electric_tex = (
            '\\title "Rock Eletrico"\n\\artist "Banda"\n\\tempo 120\n'
            '\\track ("Base" "B")\n\\instrument 30\n\\ts (4 4)\n'
            '(3.6 5.5).4 (3.6 5.5).4 (3.6 5.5).4 (3.6 5.5).4 |\n'
            '(5.5 7.4).4 (5.5 7.4).4 (5.5 7.4).4 (5.5 7.4).4 |\n'
            '(0.6 2.5).4 (0.6 2.5).4 (0.6 2.5).4 (0.6 2.5).4 |\n'
            '(3.5 5.4).4 (3.5 5.4).4 (3.5 5.4).4 (3.5 5.4).4 |\n'
        )
        res = adapt_alphatab_to_acoustic(electric_tex, capo=2, include_percussion=True)
        self.assertEqual(res.key.tonic_name, "G")
        self.assertEqual(res.capo, 2)
        self.assertIn("\\capo 2", res.alphatex)
        self.assertIn("\\instrument percussion", res.alphatex)
        converted = dict(res.converted_power_chords)
        self.assertEqual(converted.get("G5"), "G")
        self.assertEqual(converted.get("E5"), "Em7")
        for v in res.voicings:
            self.assertTrue(is_ergonomic(v))


if __name__ == "__main__":
    unittest.main()
