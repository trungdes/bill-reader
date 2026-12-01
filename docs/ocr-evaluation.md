# OCR engine comparison

Run on 2026-12-01 to choose the OCR engine for the OCR service (Milestone 3, step 1).

## Sample

- First 30 receipts of the CORD-v2 test split (NAVER Clova,
  [huggingface.co/datasets/naver-clova-ix/cord-v2](https://huggingface.co/datasets/naver-clova-ix/cord-v2),
  CC BY 4.0). Indonesian receipts, photos, mostly upright. 29 of 30 have a total in the
  ground truth.
- The images are not committed. Recreate them with `python eval/download_cord.py` from
  `ocr-service/`.
- Limits: no Vietnamese text, no merchant names or dates in the ground truth, small sample.
  The results compare engines on receipt photos; they are not the app's final accuracy.

## Method

`ocr-service/eval/compare_engines.py`, CPU only (Windows 11, Python 3.11):

- **Seconds per image:** OCR time only, after one warm-up call that loads the models.
- **Word recall:** share of ground-truth words found in the OCR output (case-insensitive,
  order-independent).
- **Total found:** the ground-truth total string (for example `60.000`) appears in the OCR
  output, ignoring spaces.

## Results

| Engine and settings | Seconds per image | Word recall | Total found |
|---|---|---|---|
| PaddleOCR 3.7, `PP-OCRv6_medium` (default for `lang="en"`) | 10.97 | 0.887 | 28/29 |
| PaddleOCR 3.7, `PP-OCRv5_mobile` det + rec | 3.98 | 0.774 | 25/29 |
| Tesseract 5.4, `eng`, no preprocessing | 0.25 | 0.309 | 9/29 |
| Tesseract 5.4, grayscale + 2x upscale + autocontrast, `--psm 4` | 0.40 | 0.286 | 8/29 |
| Tesseract 5.4, grayscale + 2x upscale + autocontrast, `--psm 6` | 0.40 | 0.317 | 12/29 |

Notes:

- PaddleOCR runs with `enable_mkldnn=False`: Paddle 3.3.1 on Windows CPU fails with oneDNN
  enabled (`ConvertPirAttribute2RuntimeAttribute not support`). Times may be lower on Linux
  or with a GPU.
- Orientation and unwarping models were off for all PaddleOCR runs.

## Decision

**PaddleOCR with `PP-OCRv6_medium`** (approved 2026-12-01).

- It found the total on 28 of 29 receipts; the best Tesseract setting found 12 of 29.
  Every OCR mistake is a field the user has to correct, so accuracy matters more than speed.
- About 11 seconds per image on this CPU is acceptable if the frontend shows a processing
  state. `PP-OCRv5_mobile` is the fallback if speed becomes a problem (about 4 seconds, total
  found on 25 of 29).
- Vietnamese: see the check below. Amounts and dates are read correctly; many accented
  Vietnamese vowels are not.
- `pytesseract` stays in `requirements.txt` only so this comparison can be re-run.

## Vietnamese text check

Run on 2026-12-01 with one synthetic image: five receipt lines in Arial 36 px, black on white
(an easy case; real photos will be harder). Detection model: `PP-OCRv6_medium_det`.

| Input | `PP-OCRv6_medium_rec` (`lang="en"` and `lang="vi"`) | `latin_PP-OCRv5_mobile_rec` | `PP-OCRv5_server_rec` |
|---|---|---|---|
| CỬA HÀNG TIỆN LỢI ĐẤT VIỆT | CA HÀNG TIĘN LI ĐÁT VIT | CA HÀNG TIN LI ĐT VIT | Cu'A HANG TIEN LoI DÁT vIET |
| Bánh mì thịt nướng | Bánh mì tht nưng | Bánh mì tht nưng | Bánh mì thit nuóng |
| Tổng cộng: | Tồng cng: | Tng cng: | Töng công: |
| 80.000đ | 80.000đ | 80.000đ | 80.000d |
| Ngày: 01/12/2026 | Ngày: 01/12/2026 | Ngày: 01/12/2026 | Ngay: 01/12/2026 |

Findings:

- All tried models read the amounts and the date correctly.
- None reads all accented vowels: many (ử, ợ, ệ, ấ, ộ, ị, ớ) are dropped or lose a mark.
  Vowels with one tone mark (à, á, ì, â) mostly survive. `lang="vi"` selects the same model as `lang="en"`.
- Impact: merchant names and item names in Vietnamese will often need correction in the
  review screen. Totals and dates, the fields the dashboard depends on, are not affected.
- Option if this is not good enough: a Vietnamese-specific recognizer such as VietOCR on top
  of PaddleOCR's text detection. It adds PyTorch (a large dependency); not adopted for now.

## Parser evaluation (total amount)

Run on 2026-12-01 with PaddleOCR `PP-OCRv6_medium` and the rule-based parser in
`ocr-service/app/parser.py`. Only the total is measured: CORD ground truth has no merchant name
or date. A total counts as correct when it equals the ground-truth amount exactly.

| Set | Receipts with a total | Correct | No total suggested | Wrong total |
|---|---|---|---|---|
| Development (CORD test 0-29), used to write the rules | 29 | 27 (93.1%) | 1 | 1 |
| **Held-out (CORD test 30-99), run once after the rules were final** | **66** | **47 (71.2%)** | **13** | **6** |

The held-out result is the one to quote. The gap to the development set shows the rules fit
the receipts they were written on better than new ones.

Main causes on the held-out set (from reading the misses, not counted exactly):

- Receipts whose only total line is "Subtotal" (no separate "Total"): excluded by design.
- Labels and amounts in columns: one row `SUBTOTAL CASH TOTAL`, the amounts on the next row.
- The wrong number picked on the total row (`Grand Total 140,063 0` gave `0`).
- A "Total" row without an amount, followed by a cash row (`Pay Cash 50,000`).
- OCR splitting one amount into two (`680,500` read as `680 0,500`).

Run: `python eval/evaluate_parser.py 30 100` from `ocr-service/`.

## Poor photos

Run on 2026-12-01: degraded copies of held-out receipts 30-49 (18 with a total), made by
`ocr-service/eval/robustness.py`.

| Variant | Correct | No total suggested | Wrong total |
|---|---|---|---|
| Clean (unchanged) | 16/18 | 2 | 0 |
| Blurry (Gaussian blur, radius 2) | 14/18 | 3 | 1 |
| Low contrast (40%) | 16/18 | 2 | 0 |
| Rotated 8 degrees | **2/18** | 12 | 4 |
| Cropped (bottom 35% missing) | 6/18 | 12 | 0 |

Findings:

- Blur and low contrast cost little.
- **Rotation is the main weakness.** The likely cause is row grouping: on a tilted photo the
  label and the amount of one printed row are at different heights, so they are not joined.
  Not yet confirmed.
- Cropped receipts: no wrong totals. When the total is not in the photo, the parser suggests
  nothing instead of guessing, which is the intended behavior.

## Next improvements (not done)

Any change must be measured on new receipts (for example the CORD validation split), not on
the held-out set above, which has now been used.

1. Straighten tilted photos (deskew) or group rows along the text slope.
2. Use "Subtotal" as the total when no other total row exists.
3. Handle label rows followed by a row of amounts.
