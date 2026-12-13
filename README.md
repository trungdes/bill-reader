# Bill Reader

A web app for digitizing receipts and invoices. Users upload a photo or PDF, OCR suggests the
key fields (merchant, date, total, currency), the user reviews and corrects them, and confirmed
bills appear in bill history, a spending dashboard, and CSV export.

> **Status:** working MVP, run locally. Not deployed yet.

## Features

- Accounts with email and password; sessions in an httpOnly cookie.
- Upload a JPG, PNG or PDF receipt (up to 10 MB). PaddleOCR reads it and a rule-based parser
  suggests the shop, date, total and currency.
- Review screen: the photo next to the form, OCR suggestions highlighted until checked. Only
  confirmed bills count anywhere else.
- Bills can also be entered by hand, edited and deleted. Each user sees only their own bills.
- Bill list with search by shop name and filters for dates, category and status.
- Dashboard: monthly totals per currency, totals per category, and the last six months.
- CSV export of confirmed bills (opens in Excel with Vietnamese text intact).

Measured OCR results and their limits are in [docs/ocr-evaluation.md](docs/ocr-evaluation.md):
the parser found the correct total on 47 of 66 held-out receipts (71.2%); tilted photos and
Vietnamese diacritics are the known weak spots.

## API

All endpoints need the session cookie, except `/api/auth/register`, `/api/auth/login` and
`/api/categories` (the shared category list).

| Method and path | Purpose |
|---|---|
| `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Account and session |
| `GET /api/categories` | Category list |
| `GET /api/bills?q=&from=&to=&categoryId=&status=draft\|confirmed` | The user's bills, filtered |
| `POST /api/bills` | Add a confirmed bill by hand |
| `GET`, `PATCH`, `DELETE /api/bills/:id` | One bill (404 for another user's bill) |
| `POST /api/bills/upload` | Upload a receipt; creates a draft from OCR |
| `GET /api/bills/:id/file` | The original receipt file |
| `POST /api/bills/:id/confirm` | Confirm a reviewed draft |
| `GET /api/bills/export` | CSV of confirmed bills, same filters as the list |
| `GET /api/dashboard/summary?month=YYYY-MM` | Monthly totals per currency and category, 6-month trend |

Money is sent and returned as decimal strings (`"125000.50"`), never JSON numbers.

## Architecture

```
React + TypeScript + Vite  ->  Express + TypeScript + Prisma  ->  PostgreSQL
        (frontend/)                    (backend/)
                                           |
                                           v
                                 FastAPI OCR service
                                    (ocr-service/)
```

The frontend talks only to the Express API. The API owns authentication, validation, and
database access, and calls the OCR service internally.

## Quick start with Docker

Runs the whole app (PostgreSQL, backend, OCR service, frontend) with one command. Needs only
[Docker Desktop](https://www.docker.com/products/docker-desktop/), with about 4 GB of free disk
space for the images (the OCR image alone is about 2.7 GB).

```powershell
Copy-Item .env.example .env   # then set your own POSTGRES_PASSWORD in .env
```

```powershell
docker compose --profile app up --build
```

The first build takes several minutes: it installs PaddleOCR and downloads its models. Then
open <http://localhost:8080>. The backend applies database migrations on every start.

- Only the frontend is published (port 8080, localhost only). The backend and OCR service are
  reachable only inside the Compose network; nginx forwards `/api` to the backend.
- Uploaded receipts are kept in the `uploads` volume and the database in `pgdata`, so both
  survive `docker compose down`. `docker compose down -v` deletes them.
- The session cookie is not marked Secure here, because this setup uses plain HTTP. Behind HTTPS,
  set `NODE_ENV=production` for the backend.
- Keep special characters such as `@`, `:` or `/` out of `POSTGRES_PASSWORD`: Compose builds the
  backend's `DATABASE_URL` from it.

Stop the app with `docker compose --profile app stop`. Plain `docker compose up -d` starts only
the database, for the development setup below.

### Demo data

Fill the app with a demo account: six months of confirmed bills and two receipts waiting for
review (synthetic receipt images, no real data).

```powershell
docker compose --profile app exec backend npm run seed:demo
```

Without Docker, run `npm run seed:demo` in `backend/`. Sign in with `demo@example.com` and the
password `demo-password`. Running the script again resets the demo account only; other accounts
are not touched. The password is public, so do not run it on a server other people can reach.

Run it in the setup you use: the Docker and the local backend share the database but keep
uploaded files in different places (a Docker volume and `backend/uploads/`), so demo receipt
images created by one are not visible to the other.

## Local development

### Requirements

- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- [Node.js](https://nodejs.org/) 24 or newer
- [Python](https://www.python.org/) 3.11 or newer

Commands below are for Windows PowerShell and assume you start in the repository root.

### Database setup

1. Copy the example environment file and set your own password:

   ```powershell
   Copy-Item .env.example .env
   ```

   Do this before starting the database. Docker Compose reads `POSTGRES_USER`,
   `POSTGRES_PASSWORD`, and `POSTGRES_DB` from `.env`; without it the database container
   will not start. `.env` is ignored by Git and must never be committed.

2. Start PostgreSQL:

   ```powershell
   docker compose up -d
   ```

3. Check that it is running:

   ```powershell
   docker compose ps
   ```

   The `db` service should show `Up` and port `127.0.0.1:5432->5432/tcp`. The database is bound to localhost only,
   so other machines on your network cannot reach it.

4. Test the connection (replace the user and database names with the values from your `.env`):

   ```powershell
   docker compose exec db psql -U your_user -d your_db -c "select 1"
   ```

### Backend (Express + TypeScript)

```powershell
cd backend
npm install
npm run dev
```

Check: `Invoke-RestMethod http://localhost:3000/health` returns `status : ok`.
Type check: `npm run typecheck`.

#### Receipt upload

`POST /api/bills/upload` takes the raw file as the request body (JPG, PNG or PDF, max 10 MB;
the type is checked from the file content). The backend saves it in `backend/uploads/`
(git-ignored, never served publicly), sends it to the OCR service and creates a draft bill:

- `REVIEW_REQUIRED` with the suggested fields when OCR worked,
- `FAILED` with empty fields when the OCR service is down or returns an error.

The user reviews the draft and sends the corrected values to `POST /api/bills/:id/confirm`
(same body as `POST /api/bills`); only then does the bill become `CONFIRMED`.
`GET /api/bills/:id/file` returns the original file to its owner. Start the OCR service first
for real suggestions.

#### API tests

```powershell
cd backend
npm test
```

Tests use Node's built-in test runner and send real HTTP requests to the app. The OCR service
is replaced by a small fake server, so it does not need to run. Tests use a separate database,
`<POSTGRES_DB>_test` in the same PostgreSQL container: on each run it is created if missing,
migrated, and its user data is emptied. Uploaded test files go to a temporary folder.
Development data is never touched.
The database container must be running.

#### Database migrations (Prisma)

The database must be running (see [Database setup](#database-setup)). Run Prisma commands from
inside `backend/`: `prisma7.config.ts` loads `DATABASE_URL` from the root `.env` using a path
relative to the current folder.

```powershell
cd backend
npx prisma migrate dev     # apply migrations in prisma/migrations
npx prisma generate        # generate the Prisma Client into src/generated/prisma
```

After changing `prisma/schema.prisma`, create a new migration with a short name:

```powershell
npx prisma migrate dev --name describe_the_change
```

Migrations are committed to Git; the generated client is not. Prisma is pinned to 7.x;
the `prisma@latest` update notice currently points to a Prisma 8 release candidate.

### OCR service (FastAPI)

```powershell
cd ocr-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
fastapi dev app/main.py
```

Check: `Invoke-RestMethod http://localhost:8000/health` returns `status : ok`.
Interactive API docs: <http://localhost:8000/docs>.

Startup takes several seconds because the PaddleOCR models are loaded once. The first run
downloads the models (several hundred MB) into `%USERPROFILE%\.paddlex`.

`POST /ocr` is internal (only the backend calls it). The request body is the raw JPG, PNG or
PDF file (max 10 MB, PDFs: first 5 pages). The response lists the recognized lines and the
fields suggested by the rule-based parser (`app/parser.py`); any field can be `null`:

```json
{
  "pages": 1,
  "lines": [{ "text": "60.000", "confidence": 0.9951, "page": 1, "box": [315, 579, 365, 605] }],
  "fields": { "merchantName": "Circle K", "billDate": "2026-11-20", "totalAmount": "60000", "currency": "VND" },
  "parseStatus": "partial"
}
```

`parseStatus` is `complete` (all four fields found), `partial`, or `no_text`. The fields are
suggestions: the user reviews them before a bill is saved.

Errors: `413` file too large, `415` not a JPG/PNG/PDF (checked by file content, not name),
`422` file cannot be decoded. No text found returns `200` with an empty `lines` list.

Try it with a receipt image:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:8000/ocr -InFile .\receipt.jpg
```

Run the tests (about 20 seconds; they load the models):

```powershell
python -m pytest
```

OCR engine choice and measured results: [docs/ocr-evaluation.md](docs/ocr-evaluation.md).

### Frontend (React + Vite)

```powershell
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>. Build and lint: `npm run build`, `npm run lint`.

In development the browser only talks to Vite; Vite forwards `/api` to the backend on port 3000
(`vite.config.ts`), so the session cookie works without CORS. Start the database, the backend
and, for receipt reading, the OCR service first.

Using the app:

1. Create an account at `/register` (any email; no mail is sent).
2. **Upload receipt**: a JPG, PNG or PDF up to 10 MB. Reading takes about 5 to 15 seconds.
3. The draft opens; **Check and confirm** shows the photo next to the form. Values read from
   the receipt are highlighted in yellow until you change them. Confirm to save the bill.
4. **Add a bill by hand** works without a receipt. Confirmed bills can be edited or deleted.

If the OCR service is not running, uploads are still saved as drafts marked "Text not read",
to be filled in by hand.

The frontend pins TypeScript 6.0 because `typescript-eslint` does not support TypeScript 7 yet.
The backend uses TypeScript 7.

### Stopping

Stop each dev server with `Ctrl+C`. Stop the database with:

```powershell
docker compose down
```

This removes the container but keeps the data in the `pgdata` volume.

> **Warning:** `docker compose down -v` also deletes the volume and all database data.
> Use it only when you want to reset the database from scratch.

### Ports

| Service           | Port | Status      |
|-------------------|------|-------------|
| PostgreSQL        | 5432 | available   |
| Express API       | 3000 | `/health` only |
| FastAPI OCR       | 8000 | `/health` only |
| Vite dev server   | 5173 | placeholder page |

If port 5432 is already used on your machine, change the left side of the mapping in
`docker-compose.yml` (for example `"5433:5432"`) and use the same port in `DATABASE_URL`.

## Environment variables

| Variable            | Used by           | Description                                   |
|---------------------|-------------------|-----------------------------------------------|
| `POSTGRES_USER`     | Docker Compose    | Database user created on first start          |
| `POSTGRES_PASSWORD` | Docker Compose    | Password for that user                        |
| `POSTGRES_DB`       | Docker Compose    | Database created on first start               |
| `DATABASE_URL`      | Backend (Prisma)  | Connection string built from the values above; must use the real password from `.env` |
| `OCR_SERVICE_URL`   | Backend           | Optional. Base URL of the OCR service; default `http://localhost:8000` |

The three `POSTGRES_*` values only take effect the first time the volume is created. Changing
them later does not change the existing database user or password.
