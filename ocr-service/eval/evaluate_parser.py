"""Measure how often the parser finds the correct total on CORD receipts.

CORD ground truth has the total but no merchant name or date, so only the total is measured.
OCR output is cached in samples/results/ocr_cache/, so re-running after a parser change only
takes seconds.

Usage (from ocr-service/):
  python eval/evaluate_parser.py 0 30     # development set: used while writing the rules
  python eval/evaluate_parser.py 30 100   # held-out set: run once, after the rules are final
"""

import csv
import json
import sys
from dataclasses import asdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.ocr import Line  # noqa: E402
from app.parser import amounts_in, parse, parse_amount  # noqa: E402

SAMPLES = Path(__file__).resolve().parent.parent / "samples"
CORD = SAMPLES / "cord"
CACHE = SAMPLES / "results" / "ocr_cache"


def ocr_lines(image: Path, engine_holder: list) -> list[Line]:
    cached = CACHE / f"{image.stem}.json"
    if cached.exists():
        return [Line(**line) for line in json.loads(cached.read_text(encoding="utf-8"))]
    if not engine_holder:
        from app.ocr import OcrEngine

        engine_holder.append(OcrEngine())
    _, lines = engine_holder[0].read(image.read_bytes(), "image")
    CACHE.mkdir(parents=True, exist_ok=True)
    cached.write_text(json.dumps([asdict(l) for l in lines], ensure_ascii=False), encoding="utf-8")
    return lines


def main(start: int, end: int) -> None:
    engine_holder: list = []
    rows = []
    for index in range(start, end):
        image = CORD / f"{index:03d}.jpg"
        if not image.exists():
            sys.exit(f"Missing {image.name}: run python eval/download_cord.py {end}")
        truth = json.loads(image.with_suffix(".json").read_text(encoding="utf-8"))
        expected_text = (truth["gt_parse"].get("total") or {}).get("total_price")
        if not isinstance(expected_text, str):
            continue  # no total in the ground truth
        # Ground truth is printed text such as "60.000" or "Rp 60.000": take its last amount.
        found = amounts_in(expected_text.replace(" ", ""))
        expected = found[-1] if found else None
        predicted = parse(ocr_lines(image, engine_holder))["totalAmount"]
        rows.append(
            {
                "image": image.name,
                "expected": expected_text,
                "predicted": predicted,
                "match": predicted is not None and expected is not None
                and parse_amount(predicted) == expected,
            }
        )

    out = SAMPLES / "results" / f"parser_{start}_{end}.csv"
    with open(out, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)

    correct = sum(r["match"] for r in rows)
    missing = sum(r["predicted"] is None for r in rows)
    wrong = len(rows) - correct - missing
    print(f"images {start}-{end - 1}: {len(rows)} with a total in the ground truth")
    print(f"total exact match: {correct}/{len(rows)} ({correct / len(rows):.1%})")
    print(f"no total suggested: {missing}, wrong total suggested: {wrong}")
    for r in rows:
        if not r["match"]:
            print(f"  {r['image']}: expected {r['expected']!r}, got {r['predicted']!r}")


if __name__ == "__main__":
    main(int(sys.argv[1]), int(sys.argv[2]))
