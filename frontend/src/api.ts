// All requests go to /api on the same origin. In development Vite forwards them to the
// backend (see vite.config.ts), so the session cookie works without CORS.

export type User = { id: string; email: string; createdAt: string };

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
    throw new ApiError(
      response.status,
      data?.error ?? `Request failed with status ${response.status}`,
      data?.fields ?? {},
    );
  }
  return data as T;
}
