import cookieParser from "cookie-parser";
import express from "express";
import { prisma } from "./db.ts";
import { errorHandler, notFound } from "./middleware/error-handler.ts";
import { authRouter } from "./routes/auth.ts";
import { billsRouter } from "./routes/bills.ts";

const app = express();

// Parse JSON request bodies (default size limit: 100 kB) and cookies.
app.use(express.json());
app.use(cookieParser());

app.use("/api/auth", authRouter);
app.use("/api/bills", billsRouter);

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/categories", async (_req, res) => {
  const categories = await prisma.category.findMany({ orderBy: { name: "asc" } });
  res.json(categories);
});

// Must be registered after all routes.
app.use(notFound);
app.use(errorHandler);

const port = Number(process.env.PORT ?? 3000);

app.listen(port, (error) => {
  if (error) {
    throw error;
  }
  console.log(`Backend listening on http://localhost:${port}`);
});
