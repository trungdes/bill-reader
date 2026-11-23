import type { ErrorRequestHandler, RequestHandler } from "express";
import { z } from "zod";

// Runs only when no route matched.
export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: "Not found" });
};

// Express calls this for any thrown error, including rejected async handlers (Express 5).
// Client errors (4xx) keep their status; everything else becomes a generic 500 so database
// messages, stack traces, and internal details never reach the client.
export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  // `schema.parse(req.body)` failed: 400 with one message list per field.
  // Only messages are returned, never the submitted values (which may include a password).
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: "Invalid request", fields: z.flattenError(err).fieldErrors });
    return;
  }

  const status = typeof err?.status === "number" ? err.status : 500;

  if (status >= 400 && status < 500) {
    // `expose` is set by Express/body-parser when the message is safe to show,
    // e.g. "Unexpected token ... in JSON" for a malformed request body.
    res.status(status).json({ error: err.expose ? err.message : "Bad request" });
    return;
  }

  console.error(err);
  res.status(500).json({ error: "Internal server error" });
};
