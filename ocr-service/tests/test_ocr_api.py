"""API tests for the OCR service. Run from ocr-service/: python -m pytest

The first test loads the PaddleOCR models, which takes several seconds.
"""

import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from app.main import MAX_BYTES, app

FONT = Path(r"C:\Windows\Fonts\arial.ttf")


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:  # `with` runs the startup that loads the models
        yield test_client


def receipt_image(lines: list[str]) -> Image.Image:
    """A synthetic receipt: dark text on white, large enough to read reliably."""
    if not FONT.exists():
        pytest.skip("Arial font not found")
    font = ImageFont.truetype(str(FONT), 40)
    image = Image.new("RGB", (900, 120 + 70 * len(lines)), "white")
    draw = ImageDraw.Draw(image)
    for i, line in enumerate(lines):
        draw.text((60, 60 + 70 * i), line, fill="black", font=font)
    return image


def to_bytes(image: Image.Image, fmt: str) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format=fmt)
    return buffer.getvalue()


def texts(response) -> str:
    return " ".join(line["text"] for line in response.json()["lines"])


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_reads_text_from_png(client):
    image = receipt_image(["COFFEE SHOP", "TOTAL 125.000"])
    response = client.post("/ocr", content=to_bytes(image, "PNG"))
    assert response.status_code == 200
    body = response.json()
    assert body["pages"] == 1
    assert "125.000" in texts(response)
    assert body["fields"]["totalAmount"] == "125000"
    assert body["parseStatus"] == "partial"  # no date or currency on this image
    line = body["lines"][0]
    assert 0 <= line["confidence"] <= 1
    assert line["page"] == 1
    assert len(line["box"]) == 4


def test_reads_text_from_jpeg(client):
    response = client.post("/ocr", content=to_bytes(receipt_image(["TOTAL 99.500"]), "JPEG"))
    assert response.status_code == 200
    assert "99.500" in texts(response)


def test_reads_text_from_pdf(client):
    response = client.post("/ocr", content=to_bytes(receipt_image(["TOTAL 42.000"]), "PDF"))
    assert response.status_code == 200
    assert response.json()["pages"] == 1
    assert "42.000" in texts(response)


def test_blank_image_returns_no_lines(client):
    blank = Image.new("RGB", (600, 400), "white")
    response = client.post("/ocr", content=to_bytes(blank, "PNG"))
    assert response.status_code == 200
    assert response.json()["lines"] == []
    assert response.json()["parseStatus"] == "no_text"


def test_rejects_unsupported_type(client):
    # Only the magic bytes count, so a text file renamed to .jpg is rejected too.
    gif = to_bytes(Image.new("RGB", (10, 10), "white"), "GIF")
    assert client.post("/ocr", content=gif).status_code == 415
    assert client.post("/ocr", content=b"hello, not an image").status_code == 415
    assert client.post("/ocr", content=b"").status_code == 415


def test_rejects_oversized_file(client):
    too_big = b"\x89PNG\r\n\x1a\n" + b"\0" * MAX_BYTES
    assert client.post("/ocr", content=too_big).status_code == 413


def test_rejects_corrupt_files(client):
    assert client.post("/ocr", content=b"\xff\xd8\xff" + b"broken jpeg").status_code == 422
    assert client.post("/ocr", content=b"%PDF-1.7 broken pdf").status_code == 422
