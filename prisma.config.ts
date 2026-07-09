import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Session-mode / direct URL for migrations (port 5432)
    url: env("DIRECT_URL"),
  },
});
