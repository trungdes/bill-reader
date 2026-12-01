"""Download a small sample of the CORD-v2 test split for OCR evaluation.

Dataset: CORD-v2 by NAVER Clova (https://huggingface.co/datasets/naver-clova-ix/cord-v2),
licensed CC BY 4.0. Files go to ocr-service/samples/cord/, which is git-ignored.

Usage (from ocr-service/): python eval/download_cord.py [count]
"""

import json
import sys
import urllib.request
from pathlib import Path

API = "https://datasets-server.huggingface.co/rows"
DATASET = "naver-clova-ix/cord-v2"
OUT_DIR = Path(__file__).resolve().parent.parent / "samples" / "cord"
PAGE = 10  # rows per API request


def fetch_json(url: str) -> dict:
    with urllib.request.urlopen(url, timeout=60) as response:
        return json.load(response)


def main(count: int) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for offset in range(0, count, PAGE):
        length = min(PAGE, count - offset)
        url = f"{API}?dataset={DATASET}&config=default&split=test&offset={offset}&length={length}"
        for item in fetch_json(url)["rows"]:
            index = item["row_idx"]
            row = item["row"]
            image_path = OUT_DIR / f"{index:03d}.jpg"
            urllib.request.urlretrieve(row["image"]["src"], image_path)
            # ground_truth is a JSON string: gt_parse (menu, total, ...) and valid_line (words).
            truth = json.loads(row["ground_truth"])
            (OUT_DIR / f"{index:03d}.json").write_text(
                json.dumps(truth, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            print(f"saved {image_path.name} ({image_path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 30)
