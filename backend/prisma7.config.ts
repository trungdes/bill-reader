import { existsSync } from "node:fs";
import { defineConfig, env } from "prisma/config";

// Local development reads the root .env. In Docker there is no file: Compose sets the variables.
if (existsSync("../.env")) {
  process.loadEnvFile("../.env");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
