# Bill Reader

Turn receipt photos into bill records you can trust. Upload a photo or PDF of a receipt, OCR
suggests the shop, date, total and currency, you check and correct them, and only then does the
bill count in your history, your spending dashboard and your CSV export.

> **Status:** working MVP that runs locally with Docker. Not deployed.

| Review a receipt | Spending dashboard |
|---|---|
| ![Review screen: the receipt photo next to the form, OCR values highlighted in yellow](docs/screenshots/review.jpg) | ![Dashboard: monthly total, totals per category, last six months](docs/screenshots/dashboard.jpg) |
| **Bill list with filters** | **Upload** |
| ![Bill list: drafts to review above confirmed bills, with search and filters](docs/screenshots/bills.jpg) | ![Upload page with a selected receipt and its preview](docs/screenshots/upload.jpg) |

## Features

- **Upload** a JPG, PNG or PDF receipt (up to 10 MB). PaddleOCR reads it and a rule-based parser
  suggests the shop, date, total and currency.
- **Review before saving.** The photo sits next to the form; values read by OCR stay highlighted
  in yellow until you check them. An unreviewed OCR result never counts as a bill.
- **Manual entry, edit and delete**, with line items kept in the order you enter them.
- **Bill list** with search by shop name and filters for dates, category and status.
- **Dashboard**: monthly totals per currency, totals per category, and the last six months.
- **CSV export** of confirmed bills, with the same filters (opens in Excel with Vietnamese text).
- **Accounts** with email and password. Every user sees only their own bills and files.

## How it works

```mermaid
flowchart LR
    browser[Browser<br/>React] -->|/api| api[Express API<br/>auth, validation, ownership]
    api --> db[(PostgreSQL)]
    api -->|receipt file| ocr[FastAPI OCR service<br/>PaddleOCR + parser]
    api --> files[(Uploaded files<br/>not public)]
```

1. The browser uploads the file to the Express API, which checks its type from the file content
   and its size, and stores it outside any public folder.
2. The API sends the file to the OCR service. The service reads the text lines and suggests
   fields; any of them may be missing.
3. The API saves a **draft** bill (`REVIEW_REQUIRED`). If the OCR service is down, the draft is
   still saved (`FAILED`) and the user fills it in by hand.
4. The user reviews the draft and confirms it (`POST /api/bills/:id/confirm`). Only `CONFIRMED`
   bills appear in the dashboard and the export.

The browser never talks to the database or the OCR service directly.

**Stack:** React 19, TypeScript, Vite, Tailwind CSS, React Router · Node.js 24, Express 5,
Prisma 7, Zod · PostgreSQL 16 · Python 3.11, FastAPI, PaddleOCR · Docker Compose.

## Quick start with Docker

Needs only [Docker Desktop](https://www.docker.com/products/docker-desktop/) and about 4 GB of
free disk space (the OCR image alone is about 2.7 GB).

```powershell
Copy-Item .env.example .env   # then set your own POSTGRES_PASSWORD in .env
```

```powershell
docker compose --profile app up --build
```

The first build takes several minutes: it installs PaddleOCR and downloads its models. Then open
<http://localhost:8080>. The backend applies database migrations on every start.

To try the app with data, load the demo account in a second terminal:

```powershell
docker compose --profile app exec backend npm run seed:demo
```

Sign in with `demo@example.com` and the password `demo-password`. The demo account has six
months of confirmed bills and two receipts waiting for review (synthetic images, no real data).
Running the script again resets only the demo account. The password is public: do not run the
script on a server other people can reach.

Notes on the Docker setup:

- Only the frontend is published (port 8080, localhost only). The backend and the OCR service
  are reachable only inside the Compose network; nginx forwards `/api` to the backend.
- Uploaded receipts live in the `uploads` volume and the database in `pgdata`; both survive
  `docker compose down`. `docker compose down -v` deletes them.
- The session cookie is not marked Secure, because this setup uses plain HTTP. Behind HTTPS, set
  `NODE_ENV=production` for the backend.
- Keep `@`, `:` and `/` out of `POSTGRES_PASSWORD`: Compose builds `DATABASE_URL` from it.

Stop the app with `docker compose --profile app stop`.

## Local development

Run each service on its own, with live reload. Needs Docker Desktop, Node.js 24+ and Python
3.11+. Commands are for Windows PowerShell, starting in the repository root.

**Database.** Create `.env` from `.env.example` with your own password, then start only
PostgreSQL (plain `docker compose up` starts only the database):

```powershell
Copy-Item .env.example .env
```

```powershell
docker compose up -d
```

PostgreSQL listens on `127.0.0.1:5432`, so other machines on your network cannot reach it.

**Backend** (port 3000; `prisma migrate dev` creates the tables on the first run):

```powershell
cd backend; npm install; npx prisma migrate dev; npm run dev
```

**OCR service** (port 8000; the first start downloads the models into `%USERPROFILE%\.paddlex`):

```powershell
cd ocr-service; python -m venv .venv; .\.venv\Scripts\Activate.ps1; pip install -r requirements.txt; fastapi dev app/main.py
```

**Frontend** (port 5173; Vite forwards `/api` to port 3000, so cookies work without CORS):

```powershell
cd frontend; npm install; npm run dev
```

Open <http://localhost:5173>. `npm run seed:demo` in `backend/` loads the demo account. The
local backend and the Docker backend share the database but store uploaded files in different
places, so load the demo data in the setup you use.

After changing `backend/prisma/schema.prisma`, create a migration from `backend/` with
`npx prisma migrate dev --name describe_the_change`. Migrations are committed; the generated
client (`src/generated/prisma`) is not.

## Tests

| Where | Command | What it covers |
|---|---|---|
| `backend/` | `npm test` | Real HTTP requests to the API: auth, ownership (another user always gets 404), validation, money as exact decimals, uploads with a fake OCR service, OCR failure, CSV export and CSV injection, dashboard sums, and one full upload-to-delete flow. Uses a separate `<POSTGRES_DB>_test` database; development data is never touched. |
| `ocr-service/` | `python -m pytest` | The `/ocr` endpoint (file checks, PNG, JPEG, PDF, blank image) and the field parser. |
| `frontend/` | `npm run build`, `npm run lint` | Type check, production build and lint. |

The backend tests need the database container running; the OCR tests load the models and take
about 20 seconds.

## API

All endpoints need the session cookie, except `/api/auth/register`, `/api/auth/login` and
`/api/categories`. Money is sent and returned as decimal strings (`"125000.50"`), never JSON
numbers. Errors are JSON: `{ "error": "...", "fields": { "field": ["message"] } }`.

| Method and path | Purpose |
|---|---|
| `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Account and session |
| `GET /api/categories` | Category list |
| `GET /api/bills?q=&from=&to=&categoryId=&status=draft\|confirmed` | The user's bills, filtered |
| `POST /api/bills` | Add a confirmed bill by hand |
| `GET`, `PATCH`, `DELETE /api/bills/:id` | One bill (404 for another user's bill) |
| `POST /api/bills/upload` | Upload a receipt (raw file as the body); creates a draft |
| `GET /api/bills/:id/file` | The original receipt file, for its owner |
| `POST /api/bills/:id/confirm` | Confirm a reviewed draft (same body as `POST /api/bills`) |
| `GET /api/bills/export` | CSV of confirmed bills, same filters as the list |
| `GET /api/dashboard/summary?month=YYYY-MM` | Totals per currency and category, 6-month trend |

The OCR service has one internal endpoint, `POST /ocr` (raw file in, recognized lines and
suggested fields out). Interactive docs: <http://localhost:8000/docs> in local development.

## OCR accuracy and limitations

Measured, not estimated; method and full tables in
[docs/ocr-evaluation.md](docs/ocr-evaluation.md).

- PaddleOCR was chosen over Tesseract after a comparison on 30 CORD-v2 receipts: it found the
  printed total on 28 of 29, Tesseract on at most 12 of 29.
- On 66 held-out receipts the parser suggested the correct total on **47 (71.2%)**; on 13 it
  suggested nothing and on 6 a wrong value. The review step exists because of this.
- Tilted photos are the main weakness (2 of 18 correct at 8°). Blur and low contrast cost little.
- Vietnamese text loses many diacritics ("Tổng cộng" is read as "Tồng cng"); amounts and dates
  are read correctly.

Other known limitations: no rate limiting on sign-in, uploading the same file twice creates two
drafts, the bill list has no pagination, upload files left behind by a crash are not cleaned up,
and the app is not deployed.

## Project structure

```
backend/        Express API: src/routes (auth, bills, dashboard), src/auth, prisma/ (schema,
                migrations), scripts/seed-demo.ts, test/
ocr-service/    FastAPI: app/ocr.py (PaddleOCR), app/parser.py (field rules), eval/, tests/
frontend/       React app: src/pages, src/components, nginx.conf for Docker
docs/           Database diagram, OCR evaluation, screenshots
```

## Environment variables

Set in `.env` (copied from `.env.example`, never committed).

| Variable | Used by | Description |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Docker Compose | Database user, password and name, applied when the `pgdata` volume is first created |
| `DATABASE_URL` | Backend (local development) | Connection string to `localhost:5432` with the same values; Docker Compose builds its own |
| `OCR_SERVICE_URL` | Backend | Optional. Base URL of the OCR service; default `http://localhost:8000` |

## Further reading

- [docs/decisions.md](docs/decisions.md): the key technical decisions, why, and what they cost.
- [docs/ocr-evaluation.md](docs/ocr-evaluation.md): OCR engine comparison and measured accuracy.
- [docs/database.md](docs/database.md): database schema and design notes.
- [docs/demo.md](docs/demo.md): a three-minute demo script and likely questions.
