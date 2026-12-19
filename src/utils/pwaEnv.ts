/**
 * Detects whether the app is running as a mobile phone/tablet browser or installed Mobile PWA.
 * Strictly returns false on Windows/Mac/Linux desktop browsers, Tauri, and Electron clients
 * so desktop sessions remain ephemeral (never persisted across reloads).
 */
export function isMobileOrPwaMode(): boolean {
  if (typeof window === 'undefined') return false;

  const nav = window.navigator as Navigator & { standalone?: boolean; maxTouchPoints?: number };
  const ua = nav.userAgent || '';

  const isDesktopShell =
    '__TAURI__' in window ||
    '__TAURI_INTERNALS__' in window ||
    Boolean((window as { electronClientAPI?: { isElectronClient?: boolean } }).electronClientAPI?.isElectronClient) ||
    window.location.hostname === 'tauri.localhost' ||
    window.location.protocol === 'tauri:';
  if (isDesktopShell) return false;

  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(ua);
  const isIpadDesktopUa = /Macintosh/i.test(ua) && (nav.maxTouchPoints || 0) > 1;
  const isStandalone =
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
    nav.standalone === true ||
    Boolean(document.referrer?.startsWith('android-app://'));

  return (isMobileUa || isIpadDesktopUa) && (isStandalone || window.innerWidth <= 1280);
}

const MOBILE_USERNAME_KEY = 'meh_pwa_last_username';

export function getRememberedMobileUsername(): string {
  if (typeof window === 'undefined' || !isMobileOrPwaMode()) return '';
  try {
    return window.localStorage.getItem(MOBILE_USERNAME_KEY) || '';
  } catch {
    return '';
  }
}

export function setRememberedMobileUsername(username: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (isMobileOrPwaMode() && username.trim()) {
      window.localStorage.setItem(MOBILE_USERNAME_KEY, username.trim().toLowerCase());
    } else {
      window.localStorage.removeItem(MOBILE_USERNAME_KEY);
    }
  } catch {
    // Ignore storage errors in restricted webviews
  }
}

export function clearRememberedMobileUsername(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MOBILE_USERNAME_KEY);
  } catch {
    // Ignore storage errors
  }
}
