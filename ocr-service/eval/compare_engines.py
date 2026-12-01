"""Compare OCR engines on the CORD sample (see download_cord.py).

Metrics per image, averaged per engine:
- seconds: OCR time for one image (the model is loaded and warmed up before timing).
- word_recall: share of ground-truth words that appear in the OCR output. Order-independent,
  so different line ordering between engines does not matter.
- total_found: whether the ground-truth total (for example "60.000") appears in the OCR output.

Usage (from ocr-service/): python eval/compare_engines.py [tesseract] [paddle]
Per-image results go to samples/results/<engine>.csv (git-ignored).
"""

import csv
import json
import re
import shutil
import sys
import time
from collections import Counter
from pathlib import Path
from statistics import mean

SAMPLES = Path(__file__).resolve().parent.parent / "samples"
CORD = SAMPLES / "cord"
RESULTS = SAMPLES / "results"
DEFAULT_TESSERACT = Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe")


def tesseract_engine():
    import pytesseract
    from PIL import Image

    if not shutil.which("tesseract") and DEFAULT_TESSERACT.exists():
        pytesseract.pytesseract.tesseract_cmd = str(DEFAULT_TESSERACT)

    def run(path: Path) -> list[str]:
        text = pytesseract.image_to_string(Image.open(path), lang="eng")
        return [line for line in text.splitlines() if line.strip()]

    return run


def paddle_engine():
    from paddleocr import PaddleOCR

    # Orientation and unwarping models are off: CORD photos are upright. Revisit for rotated input.
    ocr = PaddleOCR(
        lang="en",
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        # Paddle 3.3 on Windows CPU fails with oneDNN on ("ConvertPirAttribute2RuntimeAttribute
        # not support"), so the plain CPU backend is used.
        enable_mkldnn=False,
    )

    def run(path: Path) -> list[str]:
        return [text for page in ocr.predict(str(path)) for text in page["rec_texts"]]

    return run


ENGINES = {"tesseract": tesseract_engine, "paddle": paddle_engine}


def tokens(text: str) -> list[str]:
    return text.lower().split()


def ground_truth(json_path: Path) -> tuple[list[str], str | None]:
    truth = json.loads(json_path.read_text(encoding="utf-8"))
    words = [w["text"] for line in truth["valid_line"] for w in line["words"]]
    total = (truth["gt_parse"].get("total") or {}).get("total_price")
    return tokens(" ".join(words)), total if isinstance(total, str) else None


def word_recall(expected: list[str], found: list[str]) -> float:
    if not expected:
        return 1.0
    matched = Counter(expected) & Counter(found)
    return sum(matched.values()) / len(expected)


def total_found(total: str | None, lines: list[str]) -> bool | None:
    if total is None:
        return None
    # Compare without spaces: "60.000" must appear in "TOTAL 60.000" or "TOTAL60.000".
    squeezed = re.sub(r"\s+", "", "".join(lines))
    return re.sub(r"\s+", "", total) in squeezed


def evaluate(name: str) -> dict:
    run = ENGINES[name]()
    images = sorted(CORD.glob("*.jpg"))
    run(images[0])  # warm-up: first call loads models and is not representative

    RESULTS.mkdir(parents=True, exist_ok=True)
    rows = []
    for image in images:
        start = time.perf_counter()
        lines = run(image)
        seconds = time.perf_counter() - start
        expected, total = ground_truth(image.with_suffix(".json"))
        rows.append(
            {
                "image": image.name,
                "seconds": round(seconds, 3),
                "word_recall": round(word_recall(expected, tokens(" ".join(lines))), 3),
                "total_found": total_found(total, lines),
            }
        )

    with open(RESULTS / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)

    with_total = [r["total_found"] for r in rows if r["total_found"] is not None]
    return {
        "engine": name,
        "images": len(rows),
        "mean_seconds": round(mean(r["seconds"] for r in rows), 2),
        "mean_word_recall": round(mean(r["word_recall"] for r in rows), 3),
        "total_found": f"{sum(with_total)}/{len(with_total)}",
    }


if __name__ == "__main__":
    for engine in sys.argv[1:] or list(ENGINES):
        print(evaluate(engine))
