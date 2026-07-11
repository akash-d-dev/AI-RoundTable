export const ACCESS_TOKEN_STORAGE_KEY = "ai-council:access-token:v1";
export const AUTH_RETURN_TO_KEY = "ai-council:auth:return-to";

function browserStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function getAccessToken(storage) {
  try {
    return (storage ?? browserStorage())?.getItem(ACCESS_TOKEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setAccessToken(token, storage) {
  if (typeof token !== "string" || !token) throw new TypeError("Access token must be a non-empty string.");
  const target = storage ?? browserStorage();
  if (!target) throw new Error("Local storage is unavailable.");
  target.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
}

export function clearAccessToken(storage) {
  try {
    (storage ?? browserStorage())?.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in hardened browser modes. The caller still continues as a guest.
  }
}
