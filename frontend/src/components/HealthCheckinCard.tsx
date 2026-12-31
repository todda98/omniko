import { useCallback, useEffect, useState } from 'react';
import { BellRing, Play, Save } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface Props {
  getApi: (path: string) => string;
}

interface CheckinSettings {
  enabled: boolean;
  time: string;
  min_sleep_min: number;
  rhr_delta_bpm: number;
  min_recovery: number;
  last_date: string;
}

export function HealthCheckinCard({ getApi }: Props) {
  const { L } = useI18n();
  const [cfg, setCfg] = useState<CheckinSettings>({
    enabled: false,
    time: '09:00',
    min_sleep_min: 330,
    rhr_delta_bpm: 8,
    min_recovery: 45,
    last_date: '',
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch(getApi('/api/integrations/health/checkin/settings'));
      if (res.ok) setCfg(await res.json());
    } catch {
      /* ignore offline */
    }
  }, [getApi]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (next?: Partial<CheckinSettings>) => {
    setBusy(true);
    setMsg('');
    try {
      const body = { ...cfg, ...(next || {}) };
      const res = await fetch(getApi('/api/integrations/health/checkin/settings'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setCfg({
        enabled: Boolean(data.enabled),
        time: String(data.time || '09:00'),
        min_sleep_min: Number(data.min_sleep_min || 330),
        rhr_delta_bpm: Number(data.rhr_delta_bpm || 8),
        min_recovery: Number(data.min_recovery || 45),
        last_date: String(data.last_date || ''),
      });
      setMsg(L('Impostazioni check-in salvate.', 'Check-in settings saved.'));
    } catch (e: any) {
      setMsg(String(e?.message || L('Errore salvataggio', 'Save failed')));
    } finally {
      setBusy(false);
    }
  };

  const runNow = async () => {
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch(getApi('/api/integrations/health/checkin/run?force=true'), {
        method: 'POST',
      });
      const data = await res.json();
      if (data.triggered) {
        setMsg(L(
          `Alert inviato in "Health · Check-in" (${data.alerts?.length || 0} segnali).`,
          `Alert posted to "Health · Check-in" (${data.alerts?.length || 0} signal(s)).`,
        ));
      } else if (data.reason === 'no_data') {
        setMsg(L('Nessun dato sincronizzato: nessun alert generato.', 'No synced health data yet: no alert generated.'));
      } else if (data.reason === 'all_normal') {
        setMsg(L('Tutti i valori sono nella norma.', 'All biometric values are within normal baseline.'));
      } else {
        setMsg(String(data.reason || 'OK'));
      }
      await load();
    } catch (e: any) {
      setMsg(String(e?.message || 'Error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white border border-[#E7E3DA] rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
            <BellRing className="h-4 w-4 text-emerald-600" />
            {L('Check-in Salute Automatico (@salute)', 'Automatic Health Check-in (@salute)')}
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            {L(
              '100% locale e opt-in: controlla solo dati reali sincronizzati e scrive un promemoria solo se scatta una soglia (max 1 al giorno).',
              '100% local & opt-in: checks only real synced data and posts a proactive reminder only when a threshold triggers (max once per day).',
            )}
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-800 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.enabled}
            onChange={e => void save({ enabled: e.target.checked })}
            className="h-4 w-4 accent-emerald-600 rounded"
          />
          {cfg.enabled ? L('Attivo', 'Enabled') : L('Spento', 'Off')}
        </label>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-zinc-500">{L('Orario', 'Time')}</span>
          <input
            type="time"
            value={cfg.time}
            onChange={e => setCfg(c => ({ ...c, time: e.target.value }))}
            className="w-full rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-2.5 py-1.5 text-xs text-zinc-900"
          />
        </label>
        <label className="space-y-1">
          <span className="text-zinc-500">{L('Sonno min (min)', 'Min sleep (min)')}</span>
          <input
            type="number"
            min={180}
            max={600}
            value={cfg.min_sleep_min}
            onChange={e => setCfg(c => ({ ...c, min_sleep_min: Number(e.target.value) || 330 }))}
            className="w-full rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-2.5 py-1.5 text-xs text-zinc-900"
          />
        </label>
        <label className="space-y-1">
          <span className="text-zinc-500">{L('Delta battito riposo', 'RHR delta (bpm)')}</span>
          <input
            type="number"
            min={3}
            max={30}
            value={cfg.rhr_delta_bpm}
            onChange={e => setCfg(c => ({ ...c, rhr_delta_bpm: Number(e.target.value) || 8 }))}
            className="w-full rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-2.5 py-1.5 text-xs text-zinc-900"
          />
        </label>
        <label className="space-y-1">
          <span className="text-zinc-500">{L('Recovery min (%)', 'Min recovery (%)')}</span>
          <input
            type="number"
            min={10}
            max={90}
            value={cfg.min_recovery}
            onChange={e => setCfg(c => ({ ...c, min_recovery: Number(e.target.value) || 45 }))}
            className="w-full rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-2.5 py-1.5 text-xs text-zinc-900"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-zinc-500">
          {cfg.last_date
            ? L(`Ultimo controllo: ${cfg.last_date}`, `Last check: ${cfg.last_date}`)
            : L('Mai eseguito', 'Never run')}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runNow()}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] cursor-pointer disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {L('Testa ora', 'Check now')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-700 cursor-pointer disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {L('Salva', 'Save')}
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-700">
          {msg}
        </div>
      )}
    </div>
  );
}
