"""Turn OCR lines into suggested bill fields.

Rule-based and deliberately simple. Every value is only a suggestion: the user reviews and
corrects it before the bill is saved. When a rule is unsure, the field stays None rather than
guessing.
"""

import re
import unicodedata
from datetime import date
from decimal import Decimal

from app.ocr import Line

# Keywords are matched on "folded" text: lowercase, without Vietnamese diacritics, đ -> d.
# Folding also helps when OCR drops marks ("Tồng cng" -> "tong cng" still contains "tong").
TOTAL_KEYWORDS = [  # most specific first
    "tong cong",
    "tong thanh toan",
    "tong tien",
    "thanh toan",
    "grand total",
    "amount due",
    "total",
    "tong",
]
NOT_TOTAL = [  # rows that contain a total keyword but are not the bill total
    "sub",
    "qty",
    "quantity",
    "so luong",
    "item",
    "discount",
    "giam gia",
    "tax",
    "tien thua",
    "change",
    "khach dua",
    "cash",
    "tunai",
    "kembali",
]
NOT_MERCHANT = [
    "hoa don",
    "phieu",
    "receipt",
    "invoice",
    "tel",
    "dt:",
    "dien thoai",
    "dia chi",
    "address",
    "mst",
    "ma so thue",
    "hotline",
    "www",
    "http",
    "welcome",
    "xin chao",
]

NUMBER_TOKEN = re.compile(r"\d[\d.,]*\d|\d")
DATE_YMD = re.compile(r"\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b")
DATE_DMY = re.compile(r"\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b")
CURRENCY_PATTERNS = [  # checked in order; first match wins
    ("VND", re.compile(r"\bVN[DĐ]\b|₫|\d\s?đ", re.IGNORECASE)),
    # "$" only next to a number: OCR sometimes misreads a stray mark as "$" ("TOTAL DISC $").
    ("USD", re.compile(r"\bUSD\b|\$\s?\d|\d\s?\$")),
    ("EUR", re.compile(r"\bEUR\b|€")),
    ("IDR", re.compile(r"\bIDR\b|\bRp\.?\s?\d")),
]


def fold(text: str) -> str:
    text = text.lower().replace("đ", "d")
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(c for c in decomposed if unicodedata.category(c) != "Mn")


def group_rows(lines: list[Line]) -> list[str]:
    """Join boxes on the same printed row, left to right.

    OCR often returns "TOTAL" and "60.000" as separate boxes. A box joins the current row when
    its vertical center lies inside the row's vertical span.
    """
    rows: list[list[Line]] = []
    for line in sorted(lines, key=lambda l: (l.page, (l.box[1] + l.box[3]) / 2)):
        center = (line.box[1] + line.box[3]) / 2
        if rows and rows[-1][0].page == line.page:
            current = rows[-1]
            top = min(l.box[1] for l in current)
            bottom = max(l.box[3] for l in current)
            if top <= center <= bottom:
                current.append(line)
                continue
        rows.append([line])
    return [" ".join(l.text for l in sorted(row, key=lambda l: l.box[0])) for row in rows]


def parse_amount(token: str) -> Decimal | None:
    """"60.000" -> 60000, "1,234.56" -> 1234.56, "12,50" -> 12.50.

    The last separator decides: followed by 3 digits it separates thousands (the usual VND
    style), followed by 1-2 digits it is the decimal point.
    """
    token = token.strip(".,")
    if not re.fullmatch(r"[\d.,]+", token):
        return None
    last = max(token.rfind("."), token.rfind(","))
    if last == -1:
        value = Decimal(token)
    else:
        whole, tail = token[:last], token[last + 1 :]
        whole_digits = re.sub(r"[.,]", "", whole)
        if len(tail) == 3:
            value = Decimal(whole_digits + tail)
        elif len(tail) in (1, 2):
            value = Decimal(f"{whole_digits or 0}.{tail}")
        else:
            return None  # for example "01.12.2026", a date
    return value if value < Decimal(10) ** 12 else None


def amounts_in(text: str) -> list[Decimal]:
    return [a for a in map(parse_amount, NUMBER_TOKEN.findall(text)) if a is not None]


def find_total(rows: list[str]) -> Decimal | None:
    # Text in brackets is ignored when excluding rows: "TOTAL (2 items) 120,000" is a total.
    folded = [fold(re.sub(r"\(.*?\)", " ", row)) for row in rows]
    for keyword in TOTAL_KEYWORDS:
        candidates = []
        for i, row in enumerate(folded):
            if keyword not in row or any(word in row for word in NOT_TOTAL):
                continue
            # Amount on the same row (the rightmost one), else the first amount on the next row.
            same_row = amounts_in(rows[i])
            next_row = amounts_in(rows[i + 1]) if i + 1 < len(rows) else []
            if same_row:
                candidates.append(same_row[-1])
            elif next_row:
                candidates.append(next_row[0])
        if candidates:
            # Several rows can match ("TOTAL SALES 28.000", a misread "TOTAL ITENS 1"). The bill
            # total includes everything else, so it is the largest of them.
            return max(candidates)
    return None


def find_date(rows: list[str]) -> date | None:
    for row in rows:
        candidates = [(int(y), int(m), int(d)) for y, m, d in DATE_YMD.findall(row)]
        # Day-first, as on Vietnamese (and most non-US) receipts.
        for d, m, y in DATE_DMY.findall(row):
            year = int(y) + 2000 if len(y) == 2 else int(y)
            candidates.append((year, int(m), int(d)))
        for year, month, day in candidates:
            if 2000 <= year <= 2100:
                try:
                    return date(year, month, day)
                except ValueError:
                    continue  # "32/13/2026" is not a date
    return None


def find_currency(rows: list[str]) -> str | None:
    text = "\n".join(rows)
    for code, pattern in CURRENCY_PATTERNS:
        if pattern.search(text):
            return code
    return None


def find_merchant(rows: list[str]) -> str | None:
    """The first row near the top that looks like a name."""
    for row in rows[:6]:
        letters = sum(c.isalpha() for c in row)
        if letters < 3 or letters < len(row.replace(" ", "")) / 2:
            continue
        if any(word in fold(row) for word in NOT_MERCHANT) or find_date([row]):
            continue
        return row.strip()[:200]
    return None


def parse(lines: list[Line]) -> dict:
    rows = group_rows(lines)
    total = find_total(rows)
    bill_date = find_date(rows)
    return {
        "merchantName": find_merchant(rows),
        "billDate": bill_date.isoformat() if bill_date else None,
        "totalAmount": format(total, "f") if total is not None else None,
        "currency": find_currency(rows),
    }


def parse_status(lines: list[Line], fields: dict) -> str:
    if not lines:
        return "no_text"
    return "complete" if all(value is not None for value in fields.values()) else "partial"
