# OCR service: FastAPI + PaddleOCR. The image is large (several GB) because of PaddlePaddle.
FROM python:3.11-slim

# Libraries OpenCV and PaddlePaddle need at runtime. The apt package lists are deleted after
# installing, inside the image only, to keep the image smaller.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
# Download the OCR models while building, so the first request does not wait for them.
RUN python -c "from app.ocr import OcrEngine; OcrEngine()"

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
