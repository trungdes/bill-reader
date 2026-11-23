import type { RequestHandler } from "express";
import { getSessionUser, SESSION_COOKIE } from "../auth/session.ts";
import { HttpError } from "../lib/http-error.ts";

export type AuthUser = { id: string; email: string; createdAt: Date };

// Lets routes use `req.user` with the right type.
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

// Put this before any route that needs a logged-in user. Afterwards `req.user` is set;
// bill routes must use `req.user.id` to check ownership.
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  const user = typeof token === "string" ? await getSessionUser(token) : null;
  if (!user) {
    throw new HttpError(401, "Not authenticated");
  }
  req.user = user;
  next();
};
