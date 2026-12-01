import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { app } from "../src/app.ts";

// One server on a random free port for the whole test run.
const server = app.listen(0);
await once(server, "listening");
export const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

type CallOptions = { body?: unknown; cookie?: string };

// Sends a real HTTP request to the app and returns the status, parsed JSON, and cookies set.
export async function call(method: string, path: string, { body, cookie }: CallOptions = {}) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;

  const res = await fetch(baseUrl + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json: any = text ? JSON.parse(text) : null;
  return { status: res.status, body: json, setCookie: res.headers.getSetCookie() };
}

let counter = 0;

export function uniqueEmail() {
  return `user-${Date.now()}-${counter++}@example.com`;
}

// Registers a fresh user and returns the "session=..." cookie to send on later requests.
export async function registerUser(password = "password-123") {
  const email = uniqueEmail();
  const res = await call("POST", "/api/auth/register", { body: { email, password } });
  assert.equal(res.status, 201);
  const cookie = res.setCookie[0].split(";")[0];
  return { email, password, cookie, id: res.body.id as string };
}
