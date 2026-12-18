// Native Mobile (Android/iOS PWA) & Desktop OS Notification Helper

export type OsNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';
export type NotificationPermissionState = OsNotificationPermission;

export function getNotificationPermissionStatus(): OsNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestOsNotificationPermission(): Promise<OsNotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    if (window.Notification.permission === 'granted') {
      return 'granted';
    }
    const result = await window.Notification.requestPermission();
    return result;
  } catch {
    return window.Notification.permission || 'default';
  }
}

export function playCartableNotificationChime(): void {
  try {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(987.77, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Ignore WebAudio autoplay restrictions
  }
}

export function updateAppBadgeCount(count: number): void {
  try {
    const nav = navigator as Navigator & {
      setAppBadge?: (contents?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (count > 0 && typeof nav.setAppBadge === 'function') {
      nav.setAppBadge(count).catch(() => {});
    } else if (count === 0 && typeof nav.clearAppBadge === 'function') {
      nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // Ignore unsupported badge API
  }
}

export async function dispatchNativeOsNotification(params: {
  title: string;
  body: string;
  tag?: string;
  tab?: 'finance' | 'warehouses' | 'invoices' | 'dashboard';
  targetTab?: 'finance' | 'warehouses' | 'invoices' | 'dashboard';
  targetEntityId?: string;
  requireInteraction?: boolean;
  onNavigate?: (tab: 'finance' | 'warehouses' | 'invoices' | 'dashboard') => void;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (window.Notification.permission !== 'granted') {
    return false;
  }

  const { title, body, tag, tab, targetTab, targetEntityId, requireInteraction = false, onNavigate } = params;
  const effectiveTab = targetTab || tab || 'dashboard';

  try {
    // Prefer Service Worker notification (required for Android Chrome PWA & reliable desktop OS trays)
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js').catch(() => null)
        || await navigator.serviceWorker.ready.catch(() => null);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: tag || `meh-${Date.now()}`,
          dir: 'rtl',
          lang: 'fa',
          requireInteraction,
          data: { tab: effectiveTab, entityId: targetEntityId },
        });
        return true;
      }
    }
  } catch {
    // Fallback to direct Notification API below
  }

  try {
    const notif = new window.Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: tag || `meh-${Date.now()}`,
      dir: 'rtl',
      lang: 'fa',
      requireInteraction,
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      if (onNavigate) onNavigate(effectiveTab);
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}
