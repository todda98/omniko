import { useCallback, useEffect, useState } from 'react';
import { MapPin, Plus, ShieldCheck, Sparkles, Trash2, Zap } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface Props {
  getApi: (path: string) => string;
}

interface Geofence {
  id: string;
  name: string;
  lat: number;
  lon: number;
  radius_m: number;
  enabled: boolean;
}

interface TriggerRule {
  id: string;
  name: string;
  trigger_type: string;
  zone_id: string;
  agent_tag: string;
  prompt_template: string;
  cooldown_min: number;
  enabled: boolean;
  last_fired_at: string;
}

export function ProactiveTriggersPanel({ getApi }: Props) {
  const { L } = useI18n();
  const [zones, setZones] = useState<Geofence[]>([]);
  const [triggers, setTriggers] = useState<TriggerRule[]>([]);
  const [logs, setLogs] = useState<Array<{ id: string; event_type: string; zone_id: string; agent_tag: string; message: string; created_at: string }>>([]);
  const [zoneName, setZoneName] = useState('');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [radius, setRadius] = useState('150');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const [zRes, tRes, lRes] = await Promise.all([
        fetch(getApi('/api/device-bridge/geofences')),
        fetch(getApi('/api/device-bridge/triggers')),
        fetch(getApi('/api/device-bridge/triggers/log?limit=10')),
      ]);
      if (zRes.ok) setZones((await zRes.json()).geofences || []);
      if (tRes.ok) setTriggers((await tRes.json()).triggers || []);
      if (lRes.ok) setLogs((await lRes.json()).logs || []);
    } catch {
      /* offline */
    }
  }, [getApi]);

  useEffect(() => {
    void load();
  }, [load]);

  const addZone = async () => {
    setMsg('');
    if (!zoneName.trim() || !lat.trim() || !lon.trim()) {
      setMsg(L('Inserisci nome, latitudine e longitudine.', 'Enter name, latitude, and longitude.'));
      return;
    }
    const res = await fetch(getApi('/api/device-bridge/geofences'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: zoneName.trim(),
        lat: Number(lat),
        lon: Number(lon),
        radius_m: Number(radius) || 150,
      }),
    });
    if (res.ok) {
      setZoneName('');
      setLat('');
      setLon('');
      setMsg(L('Zona geofence salvata in locale.', 'Geofence zone saved locally.'));
      await load();
    } else {
      const d = await res.json().catch(() => ({}));
      setMsg(String(d.detail || 'Error'));
    }
  };

  const delZone = async (id: string) => {
    await fetch(getApi(`/api/device-bridge/geofences/${encodeURIComponent(id)}`), { method: 'DELETE' });
    await load();
  };

  const seedStarters = async () => {
    await fetch(getApi('/api/device-bridge/triggers/seed-starters'), { method: 'POST' });
    setMsg(L('Regole starter aggiunte (spente di default).', 'Starter rules added (disabled by default).'));
    await load();
  };

  const toggleTrigger = async (t: TriggerRule) => {
    await fetch(getApi(`/api/device-bridge/triggers/${encodeURIComponent(t.id)}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !t.enabled }),
    });
    await load();
  };

  const delTrigger = async (id: string) => {
    await fetch(getApi(`/api/device-bridge/triggers/${encodeURIComponent(id)}`), { method: 'DELETE' });
    await load();
  };

  return (
    <section className="bg-white border border-[#E7E3DA] rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-zinc-900 flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-600" />
            {L('Agenti Proattivi · Geofence & Regole Trigger', 'Proactive Agents · Geofences & Trigger Rules')}
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            {L(
              '100% locale e opt-in: nessuna cronologia GPS continua salvata. Solo eventi discreti enter/exit con cooldown anti-spam.',
              '100% local & opt-in: zero continuous GPS history stored. Discrete enter/exit events only with anti-spam cooldown.',
            )}
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          {L('Opt-in · Scope location', 'Opt-in · Location scope')}
        </span>
      </div>

      {/* Geofence Zones */}
      <div className="space-y-2.5">
        <div className="text-xs font-semibold text-zinc-800 flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-sky-600" />
          {L('Zone Geofence', 'Geofence Zones')} ({zones.length})
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <input
            type="text"
            placeholder={L('Nome (es. Palestra)', 'Name (e.g. Gym)')}
            value={zoneName}
            onChange={e => setZoneName(e.target.value)}
            className="sm:col-span-2 rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-3 py-1.5 text-xs"
          />
          <input
            type="number"
            step="any"
            placeholder="Lat"
            value={lat}
            onChange={e => setLat(e.target.value)}
            className="rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-3 py-1.5 text-xs"
          />
          <input
            type="number"
            step="any"
            placeholder="Lon"
            value={lon}
            onChange={e => setLon(e.target.value)}
            className="rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-3 py-1.5 text-xs"
          />
          <div className="flex gap-1.5">
            <input
              type="number"
              min={25}
              max={5000}
              placeholder="m"
              value={radius}
              onChange={e => setRadius(e.target.value)}
              className="w-16 rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-2 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => void addZone()}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-zinc-900 text-white px-2.5 py-1.5 text-xs font-medium hover:bg-zinc-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {L('Aggiungi', 'Add')}
            </button>
          </div>
        </div>
        {zones.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {zones.map(z => (
              <div key={z.id} className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-zinc-900 truncate">{z.name}</div>
                  <div className="text-[11px] text-zinc-500 tabular-nums">
                    {z.lat.toFixed(4)}, {z.lon.toFixed(4)} · {z.radius_m}m
                  </div>
                </div>
                <button type="button" onClick={() => void delZone(z.id)} className="text-zinc-400 hover:text-rose-600 cursor-pointer" aria-label={L('Elimina zona', 'Delete zone')}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Trigger Rules */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-zinc-800 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            {L('Regole Trigger → Agente', 'Trigger → Agent Rules')} ({triggers.length})
          </div>
          <button
            type="button"
            onClick={() => void seedStarters()}
            className="rounded-full px-3 py-1 text-[11px] font-medium bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] cursor-pointer"
          >
            {L('Carica esempi starter', 'Load starter rules')}
          </button>
        </div>

        {triggers.length === 0 ? (
          <div className="text-xs text-zinc-500 py-2">
            {L('Nessuna regola attiva. Carica gli esempi starter (Supermercato, Palestra, Uscita da casa).', 'No rules yet. Load the starter examples (Supermarket, Gym, Leave Home).')}
          </div>
        ) : (
          <div className="space-y-2">
            {triggers.map(t => (
              <div key={t.id} className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
                    <span className="truncate">{t.name}</span>
                    <span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[10px] font-medium">{t.agent_tag}</span>
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
                    {t.trigger_type} · cooldown {t.cooldown_min}m · {t.prompt_template}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="checkbox"
                    checked={t.enabled}
                    onChange={() => void toggleTrigger(t)}
                    className="h-4 w-4 accent-emerald-600 cursor-pointer"
                    aria-label={L('Attiva regola', 'Toggle rule')}
                  />
                  <button type="button" onClick={() => void delTrigger(t.id)} className="text-zinc-400 hover:text-rose-600 cursor-pointer" aria-label={L('Elimina regola', 'Delete rule')}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent execution log */}
      {logs.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-[#ECE9E2]">
          <div className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
            {L('Ultime esecuzioni', 'Recent executions')}
          </div>
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {logs.map(l => (
              <div key={l.id} className="text-[11px] text-zinc-600 flex items-center justify-between gap-2">
                <span className="truncate"><strong>{l.agent_tag}</strong> · {l.event_type} ({l.zone_id})</span>
                <span className="text-zinc-400 tabular-nums shrink-0">{l.created_at.slice(0, 16).replace('T', ' ')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {msg && (
        <div className="rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-700">
          {msg}
        </div>
      )}
    </section>
  );
}
