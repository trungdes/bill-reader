"""Text extraction with PaddleOCR (engine chosen in docs/ocr-evaluation.md)."""

import os
import threading
from dataclasses import dataclass

import cv2
import numpy as np
import pypdfium2

# Skip PaddleX's online model-host check on every start; models are cached after the first run.
os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")

MAX_PDF_PAGES = 5
PDF_RENDER_SCALE = 2  # 72 dpi * 2 = 144 dpi, enough for receipt text


class UnreadableFileError(ValueError):
    """The bytes claim to be an image or PDF but cannot be decoded."""


@dataclass
class Line:
    text: str
    confidence: float  # recognition score from PaddleOCR, 0..1
    page: int  # 1-based
    box: list[int]  # [x_min, y_min, x_max, y_max] in page pixels


class OcrEngine:
    def __init__(self) -> None:
        from paddleocr import PaddleOCR  # slow import, so only when the engine is created

        self._ocr = PaddleOCR(
            lang="en",  # selects PP-OCRv6_medium; see docs/ocr-evaluation.md
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
            # Paddle 3.3 on Windows CPU fails with oneDNN on.
            enable_mkldnn=False,
        )
        # ponytail: one request at a time; the Paddle predictor is not safe to share between
        # threads. Run several worker processes if throughput matters.
        self._lock = threading.Lock()

    def read(self, data: bytes, kind: str) -> tuple[int, list[Line]]:
        """Returns (page count, lines). `kind` is "pdf" or "image"."""
        pages = _pdf_pages(data) if kind == "pdf" else [_decode_image(data)]
        lines: list[Line] = []
        with self._lock:
            for number, page in enumerate(pages, start=1):
                for result in self._ocr.predict(page):
                    for text, score, box in zip(
                        result["rec_texts"], result["rec_scores"], result["rec_boxes"]
                    ):
                        if text.strip():
                            box_ints = [int(v) for v in box]
                            lines.append(Line(text, round(float(score), 4), number, box_ints))
        return len(pages), lines


def _decode_image(data: bytes) -> np.ndarray:
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)  # BGR, as Paddle expects
    if image is None:
        raise UnreadableFileError("Image could not be decoded")
    return image


def _pdf_pages(data: bytes) -> list[np.ndarray]:
    try:
        pdf = pypdfium2.PdfDocument(data)
    except pypdfium2.PdfiumError as err:
        raise UnreadableFileError("PDF could not be opened") from err
    try:
        pages = []
        for index in range(min(len(pdf), MAX_PDF_PAGES)):
            rgb = pdf[index].render(scale=PDF_RENDER_SCALE).to_pil().convert("RGB")
            pages.append(cv2.cvtColor(np.asarray(rgb), cv2.COLOR_RGB2BGR))
        return pages
    finally:
        pdf.close()
