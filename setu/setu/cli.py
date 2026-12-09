"""Command line: setu translate | langs | eval"""

from __future__ import annotations

import argparse
import json
import sys

from .engine import Engine
from .langs import LANGS


def _engine(args) -> Engine:
    glossary = {}
    if getattr(args, "glossary", None):
        with open(args.glossary, encoding="utf-8") as f:
            glossary = json.load(f)
    return Engine(
        model_dir=args.model_dir,
        glossary=glossary,
        protect_numbers=not args.no_protect_numbers,
        use_cache=not args.no_cache,
        batch_size=args.batch_size,
        beams=args.beams,
        threads=args.threads,
        log=lambda m: print(m, file=sys.stderr),
    )


def cmd_translate(args) -> int:
    if args.text is not None:
        text = args.text
    elif args.file:
        with open(args.file, encoding="utf-8") as f:
            text = f.read()
    elif not sys.stdin.isatty():
        text = sys.stdin.read()
    else:
        print("give --text, --file or pipe text on stdin", file=sys.stderr)
        return 2

    engine = _engine(args)
    try:
        res = engine.translate(text, args.src, args.tgt)
    finally:
        engine.close()

    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(res.text)
        print(f"wrote {args.out}", file=sys.stderr)
    elif args.json:
        print(json.dumps(res.report(), ensure_ascii=False, indent=2))
    else:
        print(res.text)

    if args.report:
        with open(args.report, "w", encoding="utf-8") as f:
            json.dump(res.report(), f, ensure_ascii=False, indent=2)
        print(f"report {args.report}", file=sys.stderr)

    if res.flagged:
        print(
            f"quality: {len(res.flagged)}/{len(res.segments)} segments flagged "
            f"(lowest score {res.score})",
            file=sys.stderr,
        )
    return 0


def cmd_langs(args) -> int:
    print(f"{'tag':10} {'code':9} {'language':30} native")
    for tag, (name, iso, native) in LANGS.items():
        print(f"{tag:10} {iso:9} {name:30} {native}")
    return 0


def cmd_bench(args) -> int:
    from .benchmark import run

    glossary = {}
    if args.glossary:
        with open(args.glossary, encoding="utf-8") as f:
            glossary = json.load(f)
    langs = [x.strip() for x in args.langs.split(",") if x.strip()]
    run(
        traps_file=args.file,
        langs=langs,
        model_dir=args.model_dir,
        glossary=glossary,
        roundtrip=not args.no_roundtrip,
        limit=args.limit,
        out=args.out,
    )
    return 0


def cmd_eval(args) -> int:
    from .evaluate import run_eval

    langs = [x.strip() for x in args.langs.split(",") if x.strip()]
    return run_eval(
        testset=args.testset,
        langs=langs,
        limit=args.limit,
        model_dir=args.model_dir,
        modes=args.modes.split(","),
        out=args.out,
        beams=args.beams,
    )


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="setu", description="Setu — Indic translation engine")
    ap.add_argument("--version", action="store_true", help="print version and exit")
    sub = ap.add_subparsers(dest="cmd")

    t = sub.add_parser("translate", help="translate text or a file")
    t.add_argument("--text")
    t.add_argument("--file")
    t.add_argument("--out")
    t.add_argument("--src", default="en")
    t.add_argument("--tgt", default="hi")
    t.add_argument("--glossary", help="JSON file: {\"source term\": \"target term\"}")
    t.add_argument("--json", action="store_true")
    t.add_argument("--report", help="write a JSON quality report here")
    t.add_argument("--no-cache", action="store_true")
    t.add_argument("--no-protect-numbers", action="store_true")
    t.add_argument("--batch-size", type=int, default=8)
    t.add_argument("--beams", type=int, default=1)
    t.add_argument("--threads", type=int, default=None)
    t.add_argument("--model-dir", default=None)
    t.set_defaults(func=cmd_translate)

    l = sub.add_parser("langs", help="list supported languages")
    l.set_defaults(func=cmd_langs)

    e = sub.add_parser("eval", help="score raw model vs full engine")
    e.add_argument("--testset", required=True)
    e.add_argument("--langs", default="hi")
    e.add_argument("--limit", type=int, default=0)
    e.add_argument("--modes", default="raw,setu")
    e.add_argument("--out", default=None, help="write a markdown report here")
    e.add_argument("--beams", type=int, default=1)
    e.add_argument("--model-dir", default=None)
    e.set_defaults(func=cmd_eval)

    b = sub.add_parser("bench", help="trap + round-trip benchmark, no references needed")
    b.add_argument("--file", required=True)
    b.add_argument("--langs", default="hi")
    b.add_argument("--glossary", default=None)
    b.add_argument("--limit", type=int, default=0)
    b.add_argument("--no-roundtrip", action="store_true")
    b.add_argument("--out", default=None)
    b.add_argument("--model-dir", default=None)
    b.set_defaults(func=cmd_bench)
    return ap


def main(argv=None) -> int:
    from . import __version__

    ap = build_parser()
    args = ap.parse_args(argv)
    if getattr(args, "version", False) or not getattr(args, "cmd", None):
        print(f"setu {__version__}")
        return 0
    return args.func(args)
