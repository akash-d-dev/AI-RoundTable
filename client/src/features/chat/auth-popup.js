export const AUTH_SUCCESS_MESSAGE = "ai-council:auth";
export const AUTH_CHANNEL_NAME = "ai-council:auth:v1";
export const AUTH_STORAGE_KEY = "ai-council:auth:event:v1";

export function popupFeatures({ width = 520, height = 680 } = {}) {
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  return `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`;
}

export function isAuthSuccessMessage(event, popup) {
  return isAuthMessage(event, popup) && event.data?.ok === true;
}

export function isAuthMessage(event, popup) {
  return event.source === popup && event.data?.type === AUTH_SUCCESS_MESSAGE;
}

export function subscribeToAuthChannel(onMessage, BroadcastChannelClass = globalThis.BroadcastChannel) {
  if (typeof BroadcastChannelClass !== "function") return () => {};
  const channel = new BroadcastChannelClass(AUTH_CHANNEL_NAME);
  channel.addEventListener("message", onMessage);
  return () => {
    channel.removeEventListener("message", onMessage);
    channel.close();
  };
}

export function subscribeToAuthStorage(onMessage, windowTarget = globalThis.window) {
  if (!windowTarget?.addEventListener) return () => {};
  const handleStorage = (event) => {
    if (event.key !== AUTH_STORAGE_KEY || !event.newValue) return;
    try {
      onMessage({ data: JSON.parse(event.newValue) });
    } catch {}
  };
  windowTarget.addEventListener("storage", handleStorage);
  return () => windowTarget.removeEventListener("storage", handleStorage);
}

export async function waitForAuthenticatedUser(getCurrentUser, { attempts = 6, delayMs = 250, wait = defaultWait } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const { user } = await getCurrentUser();
      if (user) return user;
    } catch {
      // The callback can close just before the browser makes its new cookie
      // available to the opener. Keep the popup handoff resilient to that race.
    }
    if (attempt < attempts - 1) await wait(delayMs);
  }
  return null;
}

function defaultWait(delayMs) {
  return new Promise((resolve) => window.setTimeout(resolve, delayMs));
}
