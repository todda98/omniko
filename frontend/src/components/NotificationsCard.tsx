import { useEffect, useState } from 'react';
import { Bell, BellOff, CheckCircle2, ExternalLink, Send } from 'lucide-react';
import {
  ensureNotificationPermission,
  getNotificationDiagnostics,
  isNotificationsEnabled,
  notifyCompletion,
  openNativeNotificationSettings,
  setNotificationsEnabled,
  syncNativeNotificationPoller,
  type NotificationDiagnostics,
} from '../lib/notifications';
import { getApiToken } from '../lib/token';
import { useI18n } from '../lib/i18n';

export function NotificationsCard() {
  const { L, lang } = useI18n();
  const [diag, setDiag] = useState<NotificationDiagnostics>({
    platform: 'web',
    permission: 'prompt',
    secureContext: true,
    hasNativeTrayBridge: false,
    hasBackgroundWorker: false,
    channelReady: true,
  });
  const [enabled, setEnabled] = useState<boolean>(() => isNotificationsEnabled());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const refreshDiag = async () => {
    setDiag(await getNotificationDiagnostics());
  };

  useEffect(() => {
    void refreshDiag();
  }, []);

  const syncAndroidPoller = (nextEnabled: boolean) => {
    try {
      const serverUrl = localStorage.getItem('omnilocal_server_url') || '';
      syncNativeNotificationPoller(serverUrl, getApiToken() || '', nextEnabled, lang);
    } catch {
      /* ignore */
    }
  };

  const handleToggle = async (next: boolean) => {
    setEnabled(next);
    setNotificationsEnabled(next);
    syncAndroidPoller(next);
    setMsg(null);
    if (next && diag.permission !== 'granted') {
      const ok = await ensureNotificationPermission(true);
      await refreshDiag();
      if (ok) {
        setMsg({ ok: true, text: L('Permesso notifiche attivato!', 'Notifications permission granted!') });
      } else {
        setMsg({
          ok: false,
          text: L(
            'Permesso negato dal sistema: abilita le notifiche dalle impostazioni del browser/telefono.',
            'Permission denied by OS: enable notifications in your browser or phone settings.',
          ),
        });
      }
    }
  };

  const handleRequestAndTest = async () => {
    setMsg(null);
    const ok = await ensureNotificationPermission(true);
    const latest = await getNotificationDiagnostics();
    setDiag(latest);
    if (!ok) {
      const reason =
        latest.platform === 'web' && !latest.secureContext
          ? L(
              'Il browser blocca le notifiche su HTTP non sicuro. Apri Omniko via HTTPS (Tailscale) o usa l’app Android / Desktop.',
              'The browser blocks notifications on insecure HTTP. Open Omniko via HTTPS (Tailscale) or use the Android / Desktop app.',
            )
          : L(
              'Permesso notifiche non concesso o bloccato dal sistema.',
              'Notifications permission not granted or blocked by OS.',
            );
      setMsg({ ok: false, text: reason });
      return;
    }
    setEnabled(true);
    setNotificationsEnabled(true);
    syncAndroidPoller(true);
    const sent = await notifyCompletion(
      'Omniko',
      L('Notifiche di sistema attive su questo dispositivo!', 'System notifications are active on this device!'),
      { forceForeground: true },
    );
    setMsg({
      ok: sent,
      text: sent
        ? L('Notifica di test inviata! Controlla la tendina/banner.', 'Test notification sent! Check your notification shade/banner.')
        : L(
            'Invio fallito: verifica Non disturbare / permessi di sistema (o riavvia Omniko Desktop aggiornato).',
            'Delivery failed: check Do Not Disturb / OS permissions (or restart the updated Omniko Desktop app).',
          ),
    });
  };

  const perm = diag.permission;

  return (
    <div className="rounded-3xl bg-white border border-[#ECE9E2] p-4 space-y-3 shadow-[0_1px_2px_rgba(16,16,16,0.04)]">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800">
          {enabled && perm === 'granted' ? (
            <Bell className="h-4 w-4 text-emerald-600" />
          ) : (
            <BellOff className="h-4 w-4 text-zinc-500" />
          )}
          <span>{L('Notifiche di sistema (Desktop & Android)', 'System Notifications (Desktop & Android)')}</span>
        </div>

        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
            enabled && perm === 'granted'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : perm === 'denied'
                ? 'bg-red-50 text-red-700 border-red-200'
                : 'bg-zinc-100 text-zinc-600 border-zinc-200'
          }`}
        >
          {enabled && perm === 'granted'
            ? L('● Attive', '● Active')
            : perm === 'denied'
              ? L('Bloccate dal sistema', 'Blocked by OS')
              : perm === 'unsupported'
                ? L('Non supportate', 'Unsupported')
                : L('Da attivare', 'Not enabled')}
        </span>
      </div>

      <p className="text-[11px] text-zinc-600 leading-relaxed">
        {L(
          'Avvisi nativi su Windows e Android (anche ad app chiusa ogni 15 min) per: agenti schedulati, Morning Briefing, promemoria Calendario, scadenze Dispensa, check-in Salute (@salute), messaggi Team, Chat e Media Studio.',
          'Native alerts on Windows and Android (including background sync every 15 min) for: scheduled agents, Morning Briefings, Calendar reminders, Pantry alerts, Health check-ins (@salute), Team messages, Chat replies, and Media Studio.',
        )}
      </p>

      <div className="text-[10.5px] font-mono text-zinc-500 bg-[#FBFAF7] border border-[#ECE9E2] rounded-xl px-3 py-1.5 flex flex-wrap gap-x-3 gap-y-1">
        <span>platform: {diag.platform}</span>
        <span>perm: {diag.permission}</span>
        {diag.platform === 'android' && (
          <span>bg_worker: {diag.hasBackgroundWorker ? 'ready (15m)' : 'missing'}</span>
        )}
        {diag.platform === 'web' && (
          <span>https: {diag.secureContext ? 'yes' : 'no (blocked)'}</span>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <label className="flex items-center gap-2 text-xs text-zinc-800 cursor-pointer mr-2">
          <input
            type="checkbox"
            checked={enabled}
            onChange={e => void handleToggle(e.target.checked)}
          />
          <span>{L('Abilita notifiche', 'Enable notifications')}</span>
        </label>

        <button
          type="button"
          onClick={() => void handleRequestAndTest()}
          className="px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" />
          <span>{L('Attiva e invia test', 'Enable & send test')}</span>
        </button>

        {diag.platform === 'android' && perm === 'denied' && (
          <button
            type="button"
            onClick={() => openNativeNotificationSettings()}
            className="px-3 py-1.5 rounded-xl bg-[#F3F1EA] hover:bg-[#ECE9E2] border border-[#ECE9E2] text-zinc-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{L('Apri impostazioni app', 'Open app settings')}</span>
          </button>
        )}
      </div>

      {msg && (
        <div
          className={`text-[11px] rounded-xl px-3 py-1.5 border flex items-center gap-1.5 ${
            msg.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          {msg.ok && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}
    </div>
  );
}
