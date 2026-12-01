"""Check how OCR + parser cope with poor photos, using degraded copies of held-out receipts.

Variants, made in memory from the original CORD image:
- clean: unchanged
- blurry: Gaussian blur, radius 2
- rotated: rotated 8 degrees (white background)
- low_contrast: contrast reduced to 40%
- cropped: bottom 35% cut off, as when the photo misses the end of the receipt

For each variant the total is counted as correct, missing (no suggestion), or wrong. For a
cropped receipt the total is often not in the photo at all, so "missing" is the right answer
there and "wrong" is the failure to watch.

Usage (from ocr-service/): python eval/robustness.py 30 50
"""

import csv
import io
import json
import sys
from dataclasses import asdict
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.ocr import Line, OcrEngine  # noqa: E402
from app.parser import amounts_in, parse, parse_amount  # noqa: E402

SAMPLES = Path(__file__).resolve().parent.parent / "samples"
CORD = SAMPLES / "cord"
CACHE = SAMPLES / "results" / "ocr_cache"

VARIANTS = {
    "clean": lambda im: im,
    "blurry": lambda im: im.filter(ImageFilter.GaussianBlur(2)),
    "rotated": lambda im: im.rotate(8, expand=True, fillcolor="white"),
    "low_contrast": lambda im: ImageEnhance.Contrast(im).enhance(0.4),
    "cropped": lambda im: im.crop((0, 0, im.width, int(im.height * 0.65))),
}


def degraded_lines(engine: OcrEngine, variant: str, image: Path) -> list[Line]:
    cached = CACHE / f"{variant}_{image.stem}.json"
    if cached.exists():
        return [Line(**line) for line in json.loads(cached.read_text(encoding="utf-8"))]
    picture = VARIANTS[variant](Image.open(image).convert("RGB"))
    buffer = io.BytesIO()
    picture.save(buffer, format="JPEG", quality=90)
    _, lines = engine.read(buffer.getvalue(), "image")
    CACHE.mkdir(parents=True, exist_ok=True)
    cached.write_text(json.dumps([asdict(l) for l in lines], ensure_ascii=False), encoding="utf-8")
    return lines


def main(start: int, end: int) -> None:
    engine = OcrEngine()
    rows = []
    for variant in VARIANTS:
        for index in range(start, end):
            image = CORD / f"{index:03d}.jpg"
            truth = json.loads(image.with_suffix(".json").read_text(encoding="utf-8"))
            expected_text = (truth["gt_parse"].get("total") or {}).get("total_price")
            if not isinstance(expected_text, str):
                continue
            found = amounts_in(expected_text.replace(" ", ""))
            expected = found[-1] if found else None
            predicted = parse(degraded_lines(engine, variant, image))["totalAmount"]
            if predicted is None:
                result = "missing"
            elif expected is not None and parse_amount(predicted) == expected:
                result = "correct"
            else:
                result = "wrong"
            rows.append(
                {
                    "variant": variant,
                    "image": image.name,
                    "expected": expected_text,
                    "predicted": predicted,
                    "result": result,
                }
            )

    with open(SAMPLES / "results" / "robustness.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)

    print(f"images {start}-{end - 1}, total amount per variant:")
    for variant in VARIANTS:
        results = [r["result"] for r in rows if r["variant"] == variant]
        counts = {k: results.count(k) for k in ("correct", "missing", "wrong")}
        print(
            f"  {variant:13} correct {counts['correct']}/{len(results)}, "
            f"missing {counts['missing']}, wrong {counts['wrong']}"
        )


if __name__ == "__main__":
    main(int(sys.argv[1]), int(sys.argv[2]))
