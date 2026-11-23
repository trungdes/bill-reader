import { createHash, randomBytes } from "node:crypto";
import type { CookieOptions } from "express";
import { prisma } from "../db.ts";

export const SESSION_COOKIE = "session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const sessionCookieOptions: CookieOptions = {
  httpOnly: true, // JavaScript in the page cannot read the cookie (limits XSS damage)
  sameSite: "lax", // not sent on cross-site POST requests (basic CSRF protection)
  secure: process.env.NODE_ENV === "production", // HTTPS only in production
  path: "/",
  maxAge: SESSION_TTL_MS,
};

// The database stores only a SHA-256 hash of the token. A leaked database therefore
// does not contain tokens that could be used to log in.
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// Returns the raw token; the caller puts it in the cookie.
export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url"); // 256 bits, unguessable
  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });
  return token;
}

export async function getSessionUser(token: string) {
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { select: { id: true, email: true, createdAt: true } } },
  });
  if (!session || session.expiresAt <= new Date()) return null;
  return session.user;
}

export async function deleteSession(token: string): Promise<void> {
  await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}
