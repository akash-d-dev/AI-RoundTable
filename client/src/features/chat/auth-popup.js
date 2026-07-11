export const AUTH_SUCCESS_MESSAGE = "ai-council:auth";
export const AUTH_CHANNEL_NAME = "ai-council:auth:v1";
export const AUTH_STORAGE_KEY = "ai-council:auth:event:v1";

// Google's sign-in pages use Cross-Origin-Opener-Policy, which swaps the
// popup's browsing context group. After the swap, `popup.closed` reports true
// on the opener even though the window is still visibly open, and
// `window.opener` becomes null inside the popup. A close signal that arrives
// almost immediately after opening is therefore a COOP artifact, not the user
// dismissing the window.
export const POPUP_SEVER_THRESHOLD_MS = 5000;
export const SESSION_POLL_INTERVAL_MS = 1000;
export const LOGIN_TIMEOUT_MS = 3 * 60 * 1000;
export const CLOSE_GRACE_MS = 15 * 1000;

export function classifyPopupClose({ openedAt, closedAt, thresholdMs = POPUP_SEVER_THRESHOLD_MS }) {
  return closedAt - openedAt < thresholdMs ? "severed" : "user-closed";
}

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

export async function waitForAuthenticatedUser(getCurrentUser, { attempts = 8, delayMs = 250, wait = defaultWait } = {}) {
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

export async function waitForAuthenticatedAccess(getAccess, { attempts = 8, delayMs = 250, wait = defaultWait } = {}) {
  let lastAccess = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const access = await getAccess();
      if (access?.authenticated) return access;
      lastAccess = access;
    } catch {
      // The session cookie set by the popup callback can lag behind the
      // handoff to the opener. Retry until access reflects the new session.
    }
    if (attempt < attempts - 1) await wait(delayMs);
  }
  return lastAccess;
}

function defaultWait(delayMs) {
  return new Promise((resolve) => window.setTimeout(resolve, delayMs));
}
