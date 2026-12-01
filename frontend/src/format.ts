// Display helpers. They only format values for the screen; amounts sent back to the API stay
// the exact strings the API returned.

export function formatMoney(amount: string | null, currency: string | null): string {
  if (amount === null) return "—";
  if (!currency) {
    // Unknown currency: still group thousands ("60,000"), but show no symbol.
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(amount));
  }
  try {
    // Number() is fine here: it only affects how the value is displayed, never what is stored.
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(Number(amount));
  } catch {
    return `${amount} ${currency}`; // unknown currency code
  }
}

// "2026-11-20" -> "20 Nov 2026". Read as UTC so the time zone cannot shift it to another day.
export function formatDate(date: string | null): string {
  if (!date) return "No date";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function isDraft(status: string): boolean {
  return status === "REVIEW_REQUIRED" || status === "FAILED" || status === "PROCESSING";
}
