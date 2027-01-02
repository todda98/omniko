import { LocalNotifications } from '@capacitor/local-notifications';
import { isCapacitorNative } from './server';

const PREF_KEY = 'omniko_notifications_enabled';
const CHANNEL_ID = 'omniko_alerts';
let permissionRequested = false;
let channelEnsured = false;

export type NotificationPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';
export type NotificationPlatform = 'android' | 'desktop' | 'web';

export interface NotificationDiagnostics {
  platform: NotificationPlatform;
  permission: NotificationPermissionState;
  secureContext: boolean;
  hasNativeTrayBridge: boolean;
  hasBackgroundWorker: boolean;
  channelReady: boolean;
}

function getDeviceBridge(): any {
  if (typeof window === 'undefined') return null;
  return (window as any).OmniLocalDevice || null;
}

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

/**
 * Ensures the high-importance Android notification channel exists so banners
 * show as heads-up alerts with sound and vibration on Android 8–16 / OneUI.
 */
export async function ensureNotificationChannel(): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  if (channelEnsured) return true;
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: 'Omniko Alerts',
      description: 'Agent reports, Morning Briefings, reminders, and completed tasks.',
      importance: 5, // IMPORTANCE_HIGH
      visibility: 1, // VISIBILITY_PUBLIC
      vibration: true,
      lights: true,
    });
    channelEnsured = true;
    return true;
  } catch (e) {
    console.warn('Could not create notification channel:', e);
    return false;
  }
}

export async function initNotifications(): Promise<void> {
  if (isCapacitorNative()) {
    await ensureNotificationChannel();
  }
}

export function syncNativeNotificationPoller(
  serverUrl: string,
  apiToken: string,
  enabled: boolean,
  lang: string = 'en',
): void {
  if (!isCapacitorNative()) return;
  const bridge = getDeviceBridge();
  if (!bridge || typeof bridge.configureBackgroundNotifications !== 'function') return;
  try {
    bridge.configureBackgroundNotifications(serverUrl || '', apiToken || '', Boolean(enabled), lang || 'en');
  } catch (e) {
    console.warn('Background notification poller config failed:', e);
  }
}

export function openNativeNotificationSettings(): boolean {
  const bridge = getDeviceBridge();
  if (!bridge || typeof bridge.openNotificationSettings !== 'function') return false;
  try {
    bridge.openNotificationSettings();
    return true;
  } catch {
    return false;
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
  if (typeof window !== 'undefined') {
    const pyApi = (window as any).pywebview?.api;
    if (pyApi && typeof pyApi.notify === 'function') {
      return 'granted';
    }
  }
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'prompt';
}

export async function getNotificationDiagnostics(): Promise<NotificationDiagnostics> {
  const isAndroid = isCapacitorNative();
  const hasNativeTrayBridge =
    typeof window !== 'undefined' && typeof (window as any).pywebview?.api?.notify === 'function';
  const platform: NotificationPlatform = isAndroid ? 'android' : hasNativeTrayBridge ? 'desktop' : 'web';
  const permission = await getNotificationStatus();
  const secureContext = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false;
  const bridge = getDeviceBridge();
  const hasBackgroundWorker = Boolean(isAndroid && bridge && typeof bridge.configureBackgroundNotifications === 'function');
  return {
    platform,
    permission,
    secureContext,
    hasNativeTrayBridge,
    hasBackgroundWorker,
    channelReady: isAndroid ? channelEnsured : true,
  };
}

/**
 * Richiede il permesso notifiche sia su APK Android (Capacitor LocalNotifications)
 * sia su Desktop / Web (Notification API di sistema).
 */
export async function ensureNotificationPermission(force = false): Promise<boolean> {
  if (isCapacitorNative()) {
    try {
      await ensureNotificationChannel();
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
  if (typeof window !== 'undefined') {
    const pyApi = (window as any).pywebview?.api;
    if (pyApi && typeof pyApi.notify === 'function') {
      return true;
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
      await ensureNotificationChannel();
      const current = await LocalNotifications.checkPermissions();
      if (current.display !== 'granted') return false;
      // Omit `schedule` and set `isExactNotification: false` so Android 12+ posts
      // immediately via NotificationManager instead of redirecting to Alarms & Reminders.
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.max(1, Date.now() % 2147483647),
            title,
            body,
            largeBody: body,
            smallIcon: 'ic_stat_omnilocal',
            channelId: CHANNEL_ID,
            foreground: true,
            autoCancel: true,
            isExactNotification: false,
          } as any,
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
