import { Router } from "express";
import { z } from "zod";
import { dummyPasswordHash, hashPassword, verifyPassword } from "../auth/password.ts";
import {
  createSession,
  deleteSession,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "../auth/session.ts";
import { prisma } from "../db.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { HttpError } from "../lib/http-error.ts";
import { requireAuth } from "../middleware/require-auth.ts";

// " Me@Example.com " and "me@example.com" are the same account.
const email = z.string().trim().toLowerCase().pipe(z.email("Invalid email address"));

const registerSchema = z.object({
  email,
  // NIST guidance: length matters; no forced uppercase/digit/symbol rules.
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
});

// Login does not re-check the length rules, so changing them later cannot lock out users.
const loginSchema = z.object({
  email,
  password: z.string().min(1, "Password is required").max(128),
});

const publicUser = { id: true, email: true, createdAt: true } as const;

export const authRouter = Router();

authRouter.post("/register", async (req, res) => {
  const { email, password } = registerSchema.parse(req.body);
  const passwordHash = await hashPassword(password);

  let user;
  try {
    user = await prisma.user.create({ data: { email, passwordHash }, select: publicUser });
  } catch (err) {
    // P2002 = unique constraint failed: the email is already taken.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new HttpError(409, "Email is already registered");
    }
    throw err;
  }

  const token = await createSession(user.id);
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions);
  res.status(201).json(user);
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });

  // Always run the slow password check, even for unknown emails, and return the same
  // message for both cases, so attackers cannot learn which emails have accounts.
  const valid = await verifyPassword(password, user?.passwordHash ?? (await dummyPasswordHash()));
  if (!user || !valid) {
    throw new HttpError(401, "Invalid email or password");
  }

  const token = await createSession(user.id);
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions);
  res.json({ id: user.id, email: user.email, createdAt: user.createdAt });
});

authRouter.post("/logout", async (req, res) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token === "string") {
    await deleteSession(token);
  }
  res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions, maxAge: undefined });
  res.status(204).end();
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json(req.user);
});
