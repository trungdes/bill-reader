// Loaded with `--import` before any test file. Points the app at a separate test database,
// so tests never touch development data, then applies migrations and empties user data.
import { execSync } from "node:child_process";

const url = new URL(process.env.DATABASE_URL ?? "");
if (!url.pathname.endsWith("_test")) {
  url.pathname += "_test"; // bill_reader -> bill_reader_test
}
process.env.DATABASE_URL = url.toString();

// Creates the test database on first run and keeps its schema in sync with the migrations.
// Prisma's own error (for example "Can't reach database server") is shown on failure.
execSync("npx prisma migrate deploy", { stdio: ["ignore", "ignore", "inherit"] });

// Imported only now, after DATABASE_URL was changed.
const { prisma } = await import("../src/db.ts");
// Deleting users cascades to their sessions, bills, and bill items. Categories stay.
await prisma.$executeRawUnsafe('TRUNCATE "User" CASCADE');
