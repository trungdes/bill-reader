# Demo script (about 3 minutes)

## Before the demo

1. Start the app and load the demo account:

   ```powershell
   docker compose --profile app up -d
   ```

   ```powershell
   docker compose --profile app exec backend npm run seed:demo
   ```

2. Open <http://localhost:8080> and sign in with `demo@example.com` / `demo-password`.
3. Keep a receipt image ready to upload (`backend/demo/receipt-coffee.png` works).
4. Optional: a second browser window signed in as another account, for the ownership check.

## The walk-through

**1. The problem (15 s).** "Typing receipts into a spreadsheet is slow, and OCR alone is not
reliable enough to trust with money. Bill Reader uses OCR to do the typing, and keeps a person
in charge of what gets saved."

**2. Upload a receipt (40 s).** Upload receipt, choose the image, Read receipt. While it reads:
"The backend checks the file from its first bytes, not its name, stores it outside any public
folder, and sends it to a separate Python service running PaddleOCR."

**3. Review and confirm (45 s).** The draft opens next to the photo. "Yellow means read by OCR
and not checked yet. On new receipts the parser gets the total right about 71% of the time, so
this step is required: a draft never counts in totals or exports." Change one value (its yellow
disappears), pick a category, Confirm bill.

**4. Bills and filters (20 s).** Bills page: drafts to review sit above confirmed bills. Search
"grab", pick a month. "The filters are in the URL, so Back and shared links keep them." Click
Export CSV.

**5. Dashboard (30 s).** "Only confirmed bills count, and every currency has its own total:
adding VND and USD would be meaningless. Amounts are exact decimals end to end, never floats."
Click a category bar to open exactly those bills.

**6. Quality (30 s).** Show `docs/ocr-evaluation.md`: "I compared two OCR engines on a public
receipt dataset, wrote the parser rules on 30 receipts and measured once on 66 others. I report
the held-out number and the weaknesses: tilted photos and Vietnamese diacritics." Mention the
tests: real HTTP requests, a separate test database, and checks that another user always gets
404.

## Likely questions

**Why not use an LLM to read receipts?**
Rules are free, fast, deterministic and keep receipts on the machine, and they can be measured
and unit-tested. An LLM could handle odd layouts better; it would be the next experiment, measured
on the same held-out set.

**Why sessions instead of JWT?**
Logout must really end a session. A database session is deleted on logout; a JWT stays valid
until it expires. The cookie is httpOnly, and only a hash of the token is stored.

**How do you stop users from seeing each other's bills?**
The user id from the session is part of every query, so another user's bill is simply not found:
the API answers 404, the same as for a missing id. Tests try every bill endpoint as another user.

**Why is money a string in the API?**
JSON numbers become binary floats in JavaScript, and `0.1 + 0.2` is not `0.3`. The database uses
DECIMAL and sums there; the API sends the exact digits.

**What happens if the OCR service is down?**
The upload still succeeds as a draft marked "Text not read"; the user fills it in by hand. A test
covers it with an OCR address where nothing is listening.

**What would you do next?**
Straighten tilted photos before OCR (the biggest measured weakness), rate-limit sign-in, move OCR
to a background job, and deploy behind HTTPS.
