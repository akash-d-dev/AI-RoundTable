import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastify, { LogController } from "fastify";
import staticPlugin from "@fastify/static";
import { ZodError } from "zod";
import { config } from "./config.js";
import { accessRoutes } from "./routes/access.js";
import { authRoutes } from "./routes/auth.js";
import { discussionRoutes } from "./routes/discussions.js";
import { userContextRoutes } from "./routes/user-context.js";
import { AuthService } from "./services/auth.js";

const rootDir = fileURLToPath(new URL("../../", import.meta.url));

export async function buildApp({
  store,
  orchestrator,
  persistentStore = null,
  persistentOrchestrator = null,
  guestAccessService = null,
  authService = new AuthService(),
}) {
  const app = fastify({
    logger: config.env === "test" ? false : { level: "info" },
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 512 * 1024,
  });

  await app.register(helmet, {
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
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
    await app.register(cors, { origin: true, credentials: true });
  }

  await app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: "1 minute",
    keyGenerator: (request) => {
      try {
        return guestAccessService?.identifyRequest(request).ipHash ?? request.ip;
      } catch {
        return request.ip;
      }
    },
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

  app.decorate("authService", authService);
  app.decorateRequest("auth", null);
  app.addHook("onRequest", async (request) => {
    request.auth = await authService.resolveRequestAuth(request);
  });

  await app.register(
    async (api) => {
      await authRoutes(api, { authService });
      await accessRoutes(api, { guestAccessService });
      await userContextRoutes(api, { persistentStore });
      await discussionRoutes(api, {
        store,
        orchestrator,
        persistentStore,
        persistentOrchestrator,
        guestAccessService,
      });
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
