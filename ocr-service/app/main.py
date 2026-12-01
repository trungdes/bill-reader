from contextlib import asynccontextmanager
from dataclasses import asdict

from fastapi import FastAPI, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from app.ocr import OcrEngine, UnreadableFileError
from app.parser import parse, parse_status

MAX_BYTES = 10 * 1024 * 1024  # 10 MB, same limit the backend upload will use

engine: OcrEngine | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Load the models once at startup (several seconds), not on every request.
    global engine
    engine = OcrEngine()
    yield


app = FastAPI(lifespan=lifespan)


def detect_kind(data: bytes) -> str | None:
    """Identify the file from its first bytes ("magic bytes"), not from its name or headers."""
    if data.startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"\xff\xd8\xff") or data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image"
    return None


@app.get("/health")
def health():
    return {"status": "ok"}


# Internal endpoint: only the Express backend calls it. The request body is the raw file
# (JPG, PNG or PDF). The backend validates uploads too; these checks are a second line.
@app.post("/ocr")
async def ocr(request: Request):
    declared = request.headers.get("content-length")
    if declared and int(declared) > MAX_BYTES:
        raise HTTPException(413, "File is larger than 10 MB")
    data = await request.body()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File is larger than 10 MB")

    kind = detect_kind(data)
    if kind is None:
        raise HTTPException(415, "Only JPG, PNG and PDF files are supported")

    try:
        # OCR takes seconds of CPU time: run it in a worker thread so the server keeps
        # answering other requests (for example /health) meanwhile.
        pages, lines = await run_in_threadpool(engine.read, data, kind)
    except UnreadableFileError as err:
        raise HTTPException(422, str(err)) from err

    # No text found is not an error: the user can still fill in the fields by hand.
    # `fields` are suggestions only; any of them may be null.
    fields = parse(lines)
    return {
        "pages": pages,
        "lines": [asdict(line) for line in lines],
        "fields": fields,
        "parseStatus": parse_status(lines, fields),
    }
