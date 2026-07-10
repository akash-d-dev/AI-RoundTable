import { GuestAccessError } from "../services/guest-access.js";
import { config } from "../config.js";

export async function accessRoutes(app, { guestAccessService }) {
  app.get("/access", async (request, reply) => {
    if (request.auth) {
      return {
        authenticated: true,
        allowedModes: ["regular", "auditable"],
        tools: { internet: !config.meshCompareDemo },
        quota: null,
      };
    }

    if (!guestAccessService) {
      reply.code(503);
      return guestAccessUnavailable();
    }

    try {
      return {
        authenticated: false,
        allowedModes: ["regular"],
        tools: { internet: false },
        quota: await guestAccessService.getAccess(request),
      };
    } catch (error) {
      if (!(error instanceof GuestAccessError)) throw error;
      reply.code(error.statusCode);
      return guestAccessErrorPayload(error);
    }
  });
}

export function guestAccessErrorPayload(error) {
  return {
    error: error.message,
    code: error.code,
    ...(error.details ?? {}),
    ...(error.code === "GUEST_MESH_QUOTA_EXCEEDED" ? { loginRequired: true } : {}),
  };
}

export function guestAccessUnavailable() {
  return {
    error: "Guest usage is temporarily unavailable.",
    code: "GUEST_QUOTA_UNAVAILABLE",
  };
}
