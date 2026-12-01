"""Unit tests for the field parser. Fast: no OCR model is loaded."""

from app.ocr import Line
from app.parser import fold, parse, parse_amount, parse_status


def row(text: str, y: int, x: int = 0) -> Line:
    """One OCR box at height y. Boxes with the same y are on the same printed row."""
    return Line(text, 0.99, 1, [x, y, x + 10 * len(text), y + 20])


VIETNAMESE_RECEIPT = [
    row("CỬA HÀNG TIỆN LỢI ĐẤT VIỆT", 0),
    row("Địa chỉ: 12 Lê Lợi, Q1", 40),
    row("Ngày: 01/12/2026 10:35", 80),
    row("Cà phê sữa đá", 120),
    row("50.000", 120, x=400),
    row("Tạm tính", 160),
    row("80.000", 160, x=400),
    row("Tổng cộng:", 200),  # label and amount are separate OCR boxes on one row
    row("80.000đ", 200, x=400),
    row("Tiền khách đưa", 240),
    row("100.000", 240, x=400),
]


def test_vietnamese_receipt():
    fields = parse(VIETNAMESE_RECEIPT)
    assert fields == {
        "merchantName": "CỬA HÀNG TIỆN LỢI ĐẤT VIỆT",
        "billDate": "2026-12-01",
        "totalAmount": "80000",
        "currency": "VND",
    }
    assert parse_status(VIETNAMESE_RECEIPT, fields) == "complete"


def test_total_ignores_subtotal_and_cash_rows():
    lines = [
        row("Subtotal 50.000", 0),
        row("Tax 5.000", 40),
        row("TOTAL 55.000", 80),
        row("CASH 100.000", 120),
        row("CHANGE 45.000", 160),
    ]
    assert parse(lines)["totalAmount"] == "55000"


def test_total_when_ocr_dropped_diacritics():
    # Real PaddleOCR output for "Tổng cộng:" on a Vietnamese receipt.
    lines = [row("Tồng cng:", 0), row("80.000đ", 0, x=300)]
    assert parse(lines)["totalAmount"] == "80000"


def test_total_picks_the_largest_matching_row():
    # Real OCR output from a CORD receipt: "ITEMS" misread as "ITENS".
    lines = [row("SUB TOTAL 28,000", 0), row("TOTAL SALES 28.000", 40), row("TOTAL ITENS 1", 80)]
    assert parse(lines)["totalAmount"] == "28000"


def test_total_with_item_count_in_brackets():
    lines = [row("TOTAL (2 item) 120,000", 0), row("Total Kembalian 0", 40)]
    assert parse(lines)["totalAmount"] == "120000"


def test_amount_due():
    lines = [row("NET SALES 160000", 0), row("TAX 16000", 40), row("AMOUNT DUE 176000", 80)]
    assert parse(lines)["totalAmount"] == "176000"


def test_total_amount_on_the_next_row():
    lines = [row("TOTAL", 0), row("125.000", 40)]
    assert parse(lines)["totalAmount"] == "125000"


def test_total_uses_rightmost_amount_on_the_row():
    lines = [row("TOTAL 2 60.000", 0)]  # quantity, then amount
    assert parse(lines)["totalAmount"] == "60000"


def test_usd_receipt_with_decimals():
    lines = [row("JOE'S DINER", 0), row("2026-11-20", 40), row("TOTAL $12.50", 80)]
    assert parse(lines) == {
        "merchantName": "JOE'S DINER",
        "billDate": "2026-11-20",
        "totalAmount": "12.50",
        "currency": "USD",
    }


def test_stray_dollar_sign_is_not_a_currency():
    # Real OCR output from a CORD (Indonesian) receipt.
    lines = [row("TOTAL DISC $", 0), row("TOTAL 60.000", 40)]
    assert parse(lines)["currency"] is None


def test_amount_formats():
    assert parse_amount("60.000") == 60000
    assert parse_amount("1.234.567") == 1234567
    assert str(parse_amount("1,234.56")) == "1234.56"  # Decimal, never compared to a float
    assert str(parse_amount("1.234,56")) == "1234.56"
    assert str(parse_amount("12,5")) == "12.5"
    assert parse_amount("45000") == 45000
    assert parse_amount("01.12.2026") is None  # a date, not an amount


def test_invalid_date_is_skipped():
    lines = [row("Ngày 32/13/2026", 0), row("Printed 05-11-26", 40)]
    assert parse(lines)["billDate"] == "2026-11-05"


def test_merchant_skips_title_and_address_rows():
    lines = [row("HÓA ĐƠN BÁN HÀNG", 0), row("Tel: 0909 123 456", 40), row("Phở Hòa", 80)]
    assert parse(lines)["merchantName"] == "Phở Hòa"


def test_missing_fields_stay_none():
    lines = [row("Cảm ơn quý khách", 0), row("12345", 40)]
    fields = parse(lines)
    assert fields["totalAmount"] is None
    assert fields["billDate"] is None
    assert fields["currency"] is None
    assert parse_status(lines, fields) == "partial"


def test_no_text():
    fields = parse([])
    assert fields == {"merchantName": None, "billDate": None, "totalAmount": None, "currency": None}
    assert parse_status([], fields) == "no_text"


def test_fold():
    assert fold("Tổng Cộng ĐẤT") == "tong cong dat"
