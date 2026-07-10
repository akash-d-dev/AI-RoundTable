export const AUTH_SUCCESS_MESSAGE = "ai-council:auth";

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
