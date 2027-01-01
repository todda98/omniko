import { useEffect, useState } from 'react';
import { Bell, BellOff, CheckCircle2, Send } from 'lucide-react';
import {
  ensureNotificationPermission,
  getNotificationStatus,
  isNotificationsEnabled,
  notifyCompletion,
  setNotificationsEnabled,
  type NotificationPermissionState,
} from '../lib/notifications';
import { useI18n } from '../lib/i18n';

export function NotificationsCard() {
  const { L } = useI18n();
  const [perm, setPerm] = useState<NotificationPermissionState>('prompt');
  const [enabled, setEnabled] = useState<boolean>(() => isNotificationsEnabled());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void getNotificationStatus().then(setPerm);
  }, []);

  const handleToggle = async (next: boolean) => {
    setEnabled(next);
    setNotificationsEnabled(next);
    setMsg(null);
    if (next && perm !== 'granted') {
      const ok = await ensureNotificationPermission(true);
      const updated = await getNotificationStatus();
      setPerm(updated);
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
    const updated = await getNotificationStatus();
    setPerm(updated);
    if (!ok) {
      setMsg({
        ok: false,
        text: L(
          'Permesso notifiche non concesso o non supportato su questo dispositivo.',
          'Notifications permission not granted or unsupported on this device.',
        ),
      });
      return;
    }
    setEnabled(true);
    setNotificationsEnabled(true);
    const sent = await notifyCompletion(
      'Omniko',
      L('Notifiche di sistema attive su questo dispositivo!', 'System notifications are active on this device!'),
      { forceForeground: true },
    );
    setMsg({
      ok: sent,
      text: sent
        ? L('Notifica di test inviata!', 'Test notification sent!')
        : L('Impossibile inviare la notifica di test.', 'Could not send test notification.'),
    });
  };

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
          'Ricevi avvisi nativi su Windows e Android quando un agente schedulato completa un report, arriva un promemoria o termina un task lungo.',
          'Receive native alerts on Windows and Android when a scheduled agent finishes a report, a reminder fires, or a long task completes.',
        )}
      </p>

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
