import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastify from "fastify";
import staticPlugin from "@fastify/static";
import { ZodError } from "zod";
import { config } from "./config.js";
import { discussionRoutes } from "./routes/discussions.js";

const rootDir = fileURLToPath(new URL("../../", import.meta.url));

export async function buildApp({ store, orchestrator }) {
  const app = fastify({
    logger: config.env === "test" ? false : { level: "info" },
    bodyLimit: 512 * 1024,
  });

  await app.register(helmet, {
    contentSecurityPolicy:
      config.env === "production"
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", "data:"],
              connectSrc: ["'self'"],
            },
          }
        : false,
  });

  if (config.env !== "production") {
    await app.register(cors, { origin: true });
  }

  await app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: "1 minute",
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      reply.code(400).send({
        error: "Invalid request",
        details: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    request.log.error(error);
    reply.code(error.statusCode ?? 500).send({
      error: error.message ?? "Internal server error",
    });
  });

  await app.register(
    async (api) => {
      await discussionRoutes(api, { store, orchestrator });
    },
    { prefix: "/api" },
  );

  if (config.env === "production") {
    app.register(staticPlugin, {
      root: path.join(rootDir, "dist/client"),
      prefix: "/",
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith("/api/")) {
        reply.code(404).send({ error: "Not found" });
        return;
      }
      reply.sendFile("index.html");
    });
  }

  return app;
}
