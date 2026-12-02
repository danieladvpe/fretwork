"""CLI do módulo `acoustic_arranger`: converte cifras em arquivos .alphatab multi-trilha."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .exporter import arrange_acoustic
from .score_extractor import adapt_alphatab_to_acoustic


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="acoustic_arranger",
        description="Gera uma Versão Acústica Completa (3 ou 4 trilhas) em formato .alphatab para o fretwork.",
    )
    parser.add_argument("input", help="Arquivo de cifra (.txt) ou tablatura (.alphatab com --from-alphatab).")
    parser.add_argument(
        "--from-alphatab",
        action="store_true",
        help="Lê uma tablatura .alphatab existente e adapta sua harmonia/estrutura para Versão Acústica.",
    )
    parser.add_argument("-o", "--output", help="Arquivo de saída .alphatab (padrão: imprime no stdout).")
    parser.add_argument("--title", help="Sobrescreve o título da música.")
    parser.add_argument("--artist", help="Sobrescreve o artista.")
    parser.add_argument("--bpm", type=int, help="Sobrescreve o andamento (BPM).")
    parser.add_argument(
        "--capo",
        type=int,
        choices=range(0, 10),
        default=None,
        help="Casa do capotraste no Violão Base (0 a 9). Mantém o tom real no MIDI/Baixo/Riffs.",
    )
    parser.add_argument(
        "--time",
        choices=("4/4", "3/4", "6/8"),
        default=None,
        help="Sobrescreve a fórmula de compasso (4/4, 3/4 ou 6/8).",
    )
    parser.add_argument(
        "--style",
        choices=("hybrid", "arpeggio", "strum"),
        default="hybrid",
        help="Estilo do Violão Base: hybrid (dedilhado + levada), arpeggio ou strum.",
    )
    parser.add_argument(
        "--percussion",
        action="store_true",
        help="Inclui a 4ª trilha opcional de Percussão Acústica (GM Percussion).",
    )
    args = parser.parse_args(argv)

    src = Path(args.input).read_text(encoding="utf-8")
    if args.from_alphatab:
        result = adapt_alphatab_to_acoustic(
            src,
            style=args.style,
            capo=args.capo or 0,
            time_sig=args.time,
            include_percussion=True if args.percussion else None,
        )
    else:
        result = arrange_acoustic(
            src,
            title=args.title,
            artist=args.artist,
            bpm=args.bpm,
            style=args.style,
            capo=args.capo,
            time_sig=args.time,
            include_percussion=args.percussion,
        )

    if args.output:
        out_path = Path(args.output)
        out_path.write_text(result.alphatex, encoding="utf-8")
        tracks_count = 4 if result.include_percussion else 3
        print(
            f"Gerado {out_path} | Tom: {result.key.label} | Compasso: {result.song.time_num}/{result.song.time_denom} "
            f"| Capo: {result.capo} | Compassos: {len(result.song.measures)} | {tracks_count} trilhas",
            file=sys.stderr,
        )
    else:
        sys.stdout.write(result.alphatex)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
