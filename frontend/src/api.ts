// All requests go to /api on the same origin. In development Vite forwards them to the
// backend (see vite.config.ts), so the session cookie works without CORS.

export type User = { id: string; email: string; createdAt: string };

export type Category = { id: number; name: string };

// REVIEW_REQUIRED and FAILED bills are OCR drafts: not counted until the user confirms them.
export type BillStatus = "PROCESSING" | "REVIEW_REQUIRED" | "CONFIRMED" | "FAILED";

// Money and quantities are strings ("125000.50"), as the API sends them, so no float rounding
// happens before the value is shown or sent back.
export type BillItem = {
  id: string;
  itemName: string;
  quantity: string | null;
  unitPrice: string | null;
  lineTotal: string | null;
};

export type Bill = {
  id: string;
  merchantName: string | null;
  billDate: string | null; // "YYYY-MM-DD"
  totalAmount: string | null;
  currency: string | null;
  status: BillStatus;
  categoryId: number | null;
  category: { id: number; name: string } | null;
  hasFile: boolean;
  createdAt: string;
  updatedAt: string;
  items?: BillItem[]; // only in the detail response
};

export class ApiError extends Error {
  status: number;
  // Per-field messages from a 400 validation error, e.g. { email: ["Invalid email address"] }.
  fields: Record<string, string[]>;

  constructor(status: number, message: string, fields: Record<string, string[]> = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

type RequestOptions = {
  method?: string;
  body?: unknown; // sent as JSON
  file?: File; // sent as the raw request body (receipt upload)
};

export async function api<T>(path: string, { method, body, file }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;
  if (file) {
    payload = file;
    headers["content-type"] = file.type || "application/octet-stream";
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["content-type"] = "application/json";
  }

  const response = await fetch(`/api${path}`, {
    method: method ?? (payload ? "POST" : "GET"),
    headers,
    body: payload,
  });
  if (response.status === 204) {
    return undefined as T;
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // 502/503/504 with an empty body: the backend is not running or not reachable.
    const fallback =
      response.status >= 500
        ? "The server is not responding. Try again in a moment."
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, data?.error ?? fallback, data?.fields ?? {});
  }
  return data as T;
}
