import { userContextSchema } from "../../../shared/contracts.js";

function loginRequired(reply) {
  reply.code(401);
  return {
    error: "Login required.",
    code: "LOGIN_REQUIRED",
    loginUrl: "/api/auth/google",
  };
}

function unavailable(reply) {
  reply.code(503);
  return {
    error: "User context is temporarily unavailable.",
    code: "USER_CONTEXT_UNAVAILABLE",
  };
}

function contextPayload(user) {
  return {
    regular: user?.regularContext ?? "",
    auditable: user?.auditableContext ?? "",
  };
}

export async function userContextRoutes(app, { persistentStore = null }) {
  app.get("/user/context", async (request, reply) => {
    if (!request.auth) return loginRequired(reply);
    if (!persistentStore) return unavailable(reply);
    return contextPayload(await persistentStore.getUser(request.auth.id));
  });

  app.put("/user/context", async (request, reply) => {
    if (!request.auth) return loginRequired(reply);
    if (!persistentStore) return unavailable(reply);

    const payload = userContextSchema.parse(request.body);
    const user = await persistentStore.updateUserContext(request.auth.id, payload.mode, payload.context);
    return contextPayload(user);
  });
}
