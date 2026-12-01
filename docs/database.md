# Database schema

Source of truth: [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma).
Update this diagram whenever the schema changes.

```mermaid
erDiagram
  User ||--o{ Bill : "owns (Cascade)"
  Bill ||--o{ BillItem : "contains (Cascade)"
  Category |o--o{ Bill : "classifies (SetNull)"
  User ||--o{ Session : "logs in (Cascade)"
  User {
    uuid id PK
    string email UK
    string passwordHash
    timestamp createdAt
    timestamp updatedAt
  }
  Bill {
    uuid id PK
    uuid userId FK
    string merchantName "nullable"
    date billDate "nullable"
    decimal totalAmount "14,2 nullable"
    char currency "3 chars, nullable"
    string imageKey "nullable"
    enum status "BillStatus"
    int categoryId FK "nullable"
    timestamp createdAt
    timestamp updatedAt
  }
  BillItem {
    uuid id PK
    uuid billId FK
    string itemName
    int position "order on the receipt"
    decimal quantity "10,3 nullable"
    decimal unitPrice "14,2 nullable"
    decimal lineTotal "14,2 nullable"
  }
  Category {
    int id PK
    string name UK
  }
  Session {
    uuid id PK
    uuid userId FK
    string tokenHash UK "SHA-256 of cookie token"
    timestamp expiresAt
    timestamp createdAt
  }
```

`BillStatus`: `PROCESSING`, `REVIEW_REQUIRED`, `CONFIRMED`, `FAILED`.

## Design decisions

- **OCR drafts live in `Bill`** with a `status`. Dashboard and CSV export must only read bills
  with status `CONFIRMED`. Unreviewed OCR output is never treated as confirmed data.
- **Money is `Decimal(14, 2)`**, never float. Currencies without minor units (for example VND)
  are stored with `.00`.
- **Quantity is `Decimal(10, 3)`** to allow fractional amounts such as 1.5 kg.
- **`currency`** is an ISO 4217 code (`VND`, `USD`), validated in the API rather than with an enum.
- **`billDate` is a date without time** to avoid time-zone shifts moving a bill into another day
  or month.
- **Categories are global** (no `userId`) for the MVP. Adding a nullable `userId` later allows
  user-specific categories without breaking existing data.
- **Delete behavior:** deleting a user deletes their bills; deleting a bill deletes its items;
  deleting a category sets `categoryId` to null on affected bills.
- **Indexes:** `Bill(userId, billDate)` for listing and monthly summaries; `BillItem(billId)`
  because PostgreSQL does not index foreign keys automatically.
- **Sessions are stored in the database.** The browser holds a random token in an httpOnly
  cookie; the table stores only its SHA-256 hash, so a leaked database cannot be used to log in.
  Logout deletes the row, which revokes the token at once. `Session(userId)` is indexed;
  deleting a user deletes their sessions. Expired rows are ignored on read (cleanup job: TODO).
- **Passwords** are stored as `scrypt$N$r$p$salt$hash`, never in plain text.
- `id` defaults (`uuid()`) and `updatedAt` are filled by Prisma Client, not by PostgreSQL.
