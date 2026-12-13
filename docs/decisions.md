# Key technical decisions

Each entry: what was decided, why, and what it costs. Numbers come from
[ocr-evaluation.md](ocr-evaluation.md) and the test suites; nothing here is estimated.

## Product rules

### OCR output is only a suggestion

**Decision.** An upload creates a draft bill (`REVIEW_REQUIRED`, or `FAILED` when OCR is
unavailable). The draft becomes a bill only through `POST /api/bills/:id/confirm`, which validates
the user's reviewed values exactly like manual entry. The dashboard and the CSV export read only
`CONFIRMED` bills. In the review form, values read by OCR stay highlighted in yellow until the
user changes them.

**Why.** The parser finds the right total on 71% of held-out receipts and suggests a wrong one on
9%. A spending record built on unchecked OCR would be wrong often enough to be useless.

**Cost.** One extra step for the user on every receipt. A full end-to-end test (upload, confirm,
edit, delete) checks that a draft never counts.

### Money is exact: DECIMAL in the database, strings in JSON

**Decision.** Amounts are `DECIMAL(14,2)` in PostgreSQL and travel as strings (`"125000.50"`) in
the API. Sums run on decimals (Prisma `Decimal`, SQL `SUM`). Totals are kept per currency.

**Why.** JavaScript numbers are binary floats (`0.1 + 0.2 !== 0.3`). VND and USD cannot be added
without an exchange rate, which the app does not have.

**Cost.** The frontend never does arithmetic on amounts; it converts to a number only to size a
chart bar. A test checks that `0.10 + 0.20` is reported as `"0.3"`.

### A bill date is a date, not a timestamp

**Decision.** `billDate` is a PostgreSQL `DATE`, sent as `YYYY-MM-DD`. Receipt dates are parsed
day-first (`01/12/2026` is 1 December), as on Vietnamese receipts.

**Why.** A timestamp converted between time zones can move a bill into the previous day or month,
which changes monthly totals.

**Cost.** US-style month-first dates are read wrongly; the user corrects them in the review step.

## Architecture

### A separate Python OCR service

**Decision.** OCR runs in its own FastAPI service. Only the Express backend calls it; it has no
public port in Docker.

**Why.** The best OCR engines are Python libraries. Keeping them out of the API process means a
slow or crashed OCR call cannot take down authentication or bill editing, and the heavy image
(about 2.7 GB) is isolated.

**Cost.** One more service to run. When it is down, uploads still succeed as `FAILED` drafts.

### PaddleOCR, chosen by measurement

**Decision.** PaddleOCR (`PP-OCRv6_medium`) instead of Tesseract.

**Why.** On 30 CORD-v2 receipt photos, PaddleOCR's output contained the printed total on 28 of 29;
the best Tesseract setting on 12 of 29.

**Cost.** 10.97 seconds per receipt on average on the development laptop's CPU (Windows). In the
Linux container one synthetic receipt took 4.1 seconds end to end; that is a single measurement,
not an average. The image is large, and Vietnamese diacritics are often lost (amounts and dates
are not affected).

### A rule-based parser, evaluated on held-out data

**Decision.** Fields are extracted by readable rules (keywords such as "Tổng cộng" or "TOTAL",
amount formats, day-first dates), not by a language model. The rules were written on receipts
0–29 and measured once on receipts 30–99.

**Why.** Rules are fast, free, deterministic, testable with unit tests, and keep receipts on the
machine. The held-out set gives an honest number: 47 of 66 (71.2%), against 27 of 29 on the
receipts the rules were written on.

**Cost.** Rules miss unusual layouts (labels and amounts in separate columns, "Subtotal" as the
only total) and tilted photos (2 of 18 correct at 8°). When unsure, the parser returns nothing
rather than a guess.

### OCR runs during the upload request

**Decision.** `POST /api/bills/upload` waits for the OCR result (timeout 60 s) and returns the
draft.

**Why.** Simplest design that works for one user: no job queue, no polling. The upload page shows
a seconds counter so the wait does not look frozen.

**Cost.** One slow request per upload, and the OCR service handles one image at a time. A job
queue with a "processing" status (already in the schema) is the upgrade path.

### One origin for the browser

**Decision.** The browser only talks to one server: Vite in development, nginx in Docker. Both
forward `/api` to the backend.

**Why.** Same origin means the session cookie works without CORS configuration, and the backend
is not exposed directly.

## Security

### Sessions in the database, in an httpOnly cookie

**Decision.** Login creates a random 256-bit token. The browser keeps it in an `httpOnly`,
`SameSite=Lax` cookie (`Secure` in production); the database stores only its SHA-256 hash.

**Why.** Logout really ends the session (the row is deleted), which a stateless JWT cannot do
without extra machinery. JavaScript cannot read the cookie, and a leaked database does not leak
usable tokens.

**Cost.** One database query per authenticated request.

### Passwords with scrypt

**Decision.** `scrypt` from Node's standard library, with a random salt per user and a
constant-time comparison. Login runs the slow hash even for unknown emails and gives the same
error for a wrong email and a wrong password.

**Why.** No extra dependency, and the login endpoint does not reveal which emails have accounts.

**Cost.** Sign-in has no rate limit yet; that is a known gap.

### Ownership is part of every query

**Decision.** Every bill query filters by `userId` from the session. Another user's bill answers
`404`, exactly like a missing one.

**Why.** A check inside the query cannot be forgotten in one route, and a `404` does not confirm
that an id exists. Tests try read, update, delete, file download and confirm as another user.

### Uploads are untrusted

**Decision.** The file type comes from the first bytes (magic bytes), not from the name or the
`Content-Type` header. Size limit 10 MB. The server names files with a UUID and stores them
outside any public folder; only the owner can download them, with `X-Content-Type-Options:
nosniff`.

**Why.** Client-chosen names and types can be forged; a forged file must not be served as a page
or written to an arbitrary path.

### Validation at every boundary

**Decision.** Request bodies and query strings are parsed with Zod schemas. OCR suggestions pass
the same schemas before they are stored; invalid ones become empty fields. CSV cells that start
with `=`, `+`, `-` or `@` are prefixed with `'` (CSV injection).

**Why.** Data from users, from OCR and from receipts is untrusted, including a shop name read
from a photo.

## Engineering

### Tests that use the real stack

**Decision.** Backend tests send real HTTP requests to the app, against a separate test database,
with a small fake OCR server. Important checks were confirmed by breaking the code on purpose and
watching the test fail (ownership filter, confirmed-only dashboard, item order).

**Why.** Most bugs in this app would sit between layers: validation, the ORM query, the HTTP
response. Mocks would hide them.

### Few dependencies

**Decision.** Node's test runner instead of a test framework; `express.raw` instead of an upload
library; CSS bars instead of a chart library; `scrypt` instead of a password library.

**Why.** Every dependency is code to update and audit. Each of these needed only a few lines
with what was already installed.

### Docker Compose with a profile

**Decision.** `docker compose up -d` starts only PostgreSQL for development;
`docker compose --profile app up --build` runs the whole app.

**Why.** Day-to-day development keeps live reload, and anyone can run the full app with one
command.
