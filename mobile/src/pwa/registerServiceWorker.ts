/**
 * PWA service worker registration.
 *
 * Only runs in a browser over a secure context (HTTPS or localhost). It is a
 * no-op on native and when service workers are unavailable.
 *
 * The worker is intentionally minimal (see `public/sw.js`): it caches the app
 * shell and static assets, never API or transcription traffic, and uses
 * network-first navigation so a new deployment replaces the old one.
 */

export function registerServiceWorker(): void {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return;
  }
  if (!("serviceWorker" in navigator)) {
    return;
  }
  // Service workers require a secure context.
  if (!window.isSecureContext) {
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Registration failure must never break the app.
    });
  });
}
