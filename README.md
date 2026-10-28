# Bill Reader

A web app for digitizing receipts and invoices. Users upload a photo or PDF, OCR suggests the
key fields (merchant, date, total, currency), the user reviews and corrects them, and confirmed
bills appear in bill history, a spending dashboard, and CSV export.

> **Status:** early development. Only the local PostgreSQL database is set up so far.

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

## Local development

### Requirements

- [Docker Desktop](https://www.docker.com/products/docker-desktop/)

### Setup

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

### Stopping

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
| Express API       | 3000 | not started |
| FastAPI OCR       | 8000 | not started |
| Vite dev server   | 5173 | not started |

If port 5432 is already used on your machine, change the left side of the mapping in
`docker-compose.yml` (for example `"5433:5432"`) and use the same port in `DATABASE_URL`.

## Environment variables

| Variable            | Used by           | Description                                   |
|---------------------|-------------------|-----------------------------------------------|
| `POSTGRES_USER`     | Docker Compose    | Database user created on first start          |
| `POSTGRES_PASSWORD` | Docker Compose    | Password for that user                        |
| `POSTGRES_DB`       | Docker Compose    | Database created on first start               |
| `DATABASE_URL`      | Backend (Prisma)  | Connection string built from the values above |

The three `POSTGRES_*` values only take effect the first time the volume is created. Changing
them later does not change the existing database user or password.
