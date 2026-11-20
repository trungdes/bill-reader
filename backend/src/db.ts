import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.ts";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set. Start the app with --env-file=../.env");
}

// One client for the whole app: it keeps a pool of database connections.
export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});
