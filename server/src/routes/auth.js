import { AuthError, authPopupResponse } from "../services/auth.js";

function currentAuth(request) {
  return request.auth ?? null;
}

export async function authRoutes(app, { authService }) {
  app.get("/auth/me", async (request) => ({
    authenticated: Boolean(currentAuth(request)),
    user: currentAuth(request),
  }));

  app.get("/auth/google", async (request, reply) => {
    try {
      request.log.info("auth: redirecting to Google consent screen");
      return authService.start(reply);
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
      request.log.warn({ code: error.code }, "auth: could not start Google login");
      return authPopupResponse(reply, { ok: false, authService, message: error.message });
    }
  });

  app.get("/auth/google/callback", async (request, reply) => {
    try {
      const user = await authService.complete({
        code: request.query?.code,
        state: request.query?.state,
        request,
        reply,
      });
      request.log.info({ userId: user.id, email: user.email }, "auth: Google callback succeeded, session cookie set");
      return authPopupResponse(reply, { ok: true, authService, user });
    } catch (error) {
      if (error instanceof AuthError) {
        request.log.warn({ code: error.code }, "auth: Google callback rejected");
      } else {
        request.log.error(error);
      }
      return authPopupResponse(reply, {
        ok: false,
        authService,
        message: error instanceof AuthError ? error.message : "Google sign-in could not be completed.",
      });
    }
  });

  app.post("/auth/logout", async (request, reply) => {
    await authService.logout(request, reply);
    return { ok: true };
  });
}
