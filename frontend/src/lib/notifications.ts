import { LocalNotifications } from '@capacitor/local-notifications';
import { isCapacitorNative } from './server';

const PREF_KEY = 'omniko_notifications_enabled';
let permissionRequested = false;

export type NotificationPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export function isNotificationsEnabled(): boolean {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export async function getNotificationStatus(): Promise<NotificationPermissionState> {
  if (isCapacitorNative()) {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return 'granted';
      if (current.display === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'unsupported';
    }
  }
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'prompt';
}

/**
 * Richiede il permesso notifiche sia su APK Android (Capacitor LocalNotifications)
 * sia su Desktop / Web (Notification API di sistema).
 */
export async function ensureNotificationPermission(force = false): Promise<boolean> {
  if (isCapacitorNative()) {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return true;
      if (!force && (permissionRequested || document.hidden)) return false;
      permissionRequested = true;
      const req = await LocalNotifications.requestPermissions();
      return req.display === 'granted';
    } catch {
      return false;
    }
  }
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  if (!force && (permissionRequested || document.hidden)) return false;
  permissionRequested = true;
  try {
    const res = await Notification.requestPermission();
    return res === 'granted';
  } catch {
    return false;
  }
}

/**
 * Invia una notifica nativa di sistema su Android APK o Windows Desktop/Web.
 */
export async function notifyCompletion(
  title: string,
  body: string,
  opts?: { forceForeground?: boolean },
): Promise<boolean> {
  if (!isNotificationsEnabled()) return false;
  const allowForeground = Boolean(opts?.forceForeground);

  if (isCapacitorNative()) {
    if (!allowForeground && !document.hidden) return false;
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display !== 'granted') return false;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Date.now() % 2147483647,
            title,
            body,
            smallIcon: 'ic_stat_omnilocal',
            schedule: { allowWhileIdle: true },
          },
        ],
      });
      return true;
    } catch (e) {
      console.error('Notifica Android non inviata:', e);
      return false;
    }
  }

  // Windows Desktop WebView2 (pywebview) native tray notification bridge
  if (typeof window !== 'undefined') {
    const pyApi = (window as any).pywebview?.api;
    if (pyApi && typeof pyApi.notify === 'function' && (allowForeground || document.hidden)) {
      try {
        const res = await pyApi.notify(title, body);
        if (res) return true;
      } catch (e) {
        console.warn('pywebview notify fallback:', e);
      }
    }
  }

  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted') return false;
  if (!allowForeground && !document.hidden) return false;
  try {
    new Notification(title, {
      body,
      tag: `omniko-${Date.now()}`,
      silent: false,
    });
    return true;
  } catch (e) {
    console.error('Notifica desktop non inviata:', e);
    return false;
  }
}
