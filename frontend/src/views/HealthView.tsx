import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Download,
  Droplets,
  Dumbbell,
  Flame,
  Footprints,
  Heart,
  HeartPulse,
  Moon,
  RefreshCw,
  Scale,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wind,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { HealthCheckinCard } from '../components/HealthCheckinCard';
import type { AppTab } from '../types';

interface Props {
  getApi: (path: string) => string;
  onOpenTab?: (tab: AppTab) => void;
}

interface SleepTimelineItem {
  stage: string;
  start_at: string;
  end_at: string;
  minutes: number;
}

interface SleepSession {
  recorded_at: string;
  end_at: string;
  total_min: number;
  title: string;
  deep_min: number;
  rem_min: number;
  light_min: number;
  awake_min: number;
  efficiency_pct: number | null;
  timeline: SleepTimelineItem[];
}

interface DailyActivity {
  date: string;
  steps: number;
  active_kcal: number;
  total_kcal: number;
  distance_km: number;
  floors: number;
  hydration_ml: number;
}

interface HeartPoint {
  date: string;
  avg_bpm: number | null;
  min_bpm: number | null;
  max_bpm: number | null;
  resting_bpm: number | null;
  hrv_ms: number | null;
}

interface Spo2Point {
  date: string;
  avg_pct: number;
  min_pct: number;
}

interface WorkoutItem {
  recorded_at: string;
  end_at: string;
  duration_min: number;
  title: string;
  exercise_type: string;
  notes: string;
}

interface HealthInsights {
  recovery: { score: number; zone: 'green' | 'yellow' | 'red'; label: string; detail: string };
  stress: { score: number; level: string; detail: string };
  strain: { score: number; level: string; detail: string };
  bedtime: { target_bedtime: string; typical_wake: string; needed_sleep_min: number; sleep_debt_min: number };
  daily_advice: string[];
}

interface HealthDashboardData {
  ok: boolean;
  days: number;
  last_sync_at?: string | null;
  insights?: HealthInsights;
  correlations?: Array<{ id: string; title: string; detail: string }>;
  summary: {
    total_records: number;
    sources: string[];
    metrics: Record<string, any>;
  };
  daily_activity: DailyActivity[];
  sleep_sessions: SleepSession[];
  heart_series: HeartPoint[];
  spo2_series: Spo2Point[];
  workouts: WorkoutItem[];
  body: {
    weight_kg: number | null;
    body_fat_pct: number | null;
    height_cm: number | null;
    bmi: number | null;
    weights: Array<{ recorded_at: string; kg: number }>;
    blood_pressures: Array<{ recorded_at: string; label: string; systolic?: number; diastolic?: number }>;
  };
}

const CARD = 'bg-white border border-[#E7E3DA] rounded-2xl shadow-[0_1px_2px_rgba(24,24,27,0.03)]';
const SOFT_BOX = 'bg-[#FBFAF7] border border-[#ECE9E2] rounded-xl';
const BTN = 'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer';
const BTN_DARK = `${BTN} bg-zinc-900 text-white hover:bg-zinc-700 disabled:opacity-50`;
const BTN_SOFT = `${BTN} bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] disabled:opacity-50`;

function fmtDuration(mins: number): string {
  const m = Math.max(0, Math.round(mins || 0));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? `${h}h ${String(rem).padStart(2, '0')}m` : `${rem}m`;
}

function fmtShortDate(iso: string, locale: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(locale, { day: '2-digit', month: 'short' });
}

function fmtTime(iso: string, locale: string): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16) || '--:--';
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

function fmtSyncTime(iso: string | null | undefined, L: (it: string, en: string) => string, locale: string): string {
  if (!iso) return L('Mai sincronizzato', 'Never synced');
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffMin = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  const timeStr = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const dateStr = d.toLocaleDateString(locale, { day: '2-digit', month: 'short' });
  const rel =
    diffMin < 1
      ? L('adesso', 'just now')
      : diffMin < 60
        ? L(`${diffMin} min fa`, `${diffMin}m ago`)
        : L(`${Math.floor(diffMin / 60)}h fa`, `${Math.floor(diffMin / 60)}h ago`);
  return `${dateStr} ${timeStr} (${rel})`;
}

function stageColor(stage: string): string {
  switch (stage) {
    case 'deep':
      return '#6366F1';
    case 'rem':
      return '#38BDF8';
    case 'light':
    case 'sleeping':
      return '#A78BFA';
    case 'awake':
    case 'out_of_bed':
      return '#F59E0B';
    default:
      return '#94A3B8';
  }
}

function stageLevelY(stage: string): number {
  switch (stage) {
    case 'awake':
    case 'out_of_bed':
      return 8;
    case 'rem':
      return 32;
    case 'light':
    case 'sleeping':
      return 56;
    case 'deep':
      return 80;
    default:
      return 56;
  }
}

export function HealthView({ getApi, onOpenTab: _onOpenTab }: Props) {
  void _onOpenTab;
  const { L, lang } = useI18n();
  const locale = lang === 'it' ? 'it-IT' : 'en-US';
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<HealthDashboardData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [notice, setNotice] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [selectedSleepIdx, setSelectedSleepIdx] = useState<number>(0);
  const [selectedProvider, setSelectedProvider] = useState<'samsung' | 'google' | 'apple' | null>(null);

  const stageLabel = (stage: string): string => {
    switch (stage) {
      case 'deep':
        return L('Profondo', 'Deep');
      case 'rem':
        return 'REM';
      case 'light':
      case 'sleeping':
        return L('Leggero', 'Light');
      case 'awake':
      case 'out_of_bed':
        return L('Sveglio', 'Awake');
      default:
        return L('Altro', 'Other');
    }
  };

  const load = useCallback(async (manual = false) => {
    setLoading(true);
    try {
      const res = await fetch(getApi(`/api/integrations/health/dashboard?days=${days}&_t=${Date.now()}`), {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as HealthDashboardData;
      setData(json);
      setSelectedSleepIdx(0);
      setError('');
      if (manual) {
        setNotice(L(
          `Dati aggiornati dal server (${json?.summary?.total_records ?? 0} record).`,
          `Data refreshed from server (${json?.summary?.total_records ?? 0} records).`,
        ));
      }
    } catch (e: any) {
      setError(e?.message || L('Impossibile caricare i dati salute', 'Unable to load health data'));
    } finally {
      setLoading(false);
    }
  }, [getApi, days, L]);

  useEffect(() => {
    void load();
  }, [load]);

  const deviceBridge = (window as any).OmniLocalDevice;
  const hasApkBridge = Boolean(deviceBridge?.syncHealthConnect);

  const handleApkSync = () => {
    if (!hasApkBridge || syncing) return;
    setSyncing(true);
    setNotice('');
    setError('');
    let done = false;
    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      setSyncing(false);
      setError(L(
        'Timeout lettura Health Connect (15s). Verifica i permessi in Impostazioni.',
        'Health Connect read timed out (15s). Check permissions in Settings.',
      ));
    }, 15000);

    const onData = async (e: any) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      window.removeEventListener('omnilocal-hc-data', onData as EventListener);
      const det = e?.detail || {};
      if (det.error) {
        setSyncing(false);
        setError(String(det.error));
        return;
      }
      const records = Array.isArray(det.records) ? det.records : [];
      if (records.length === 0) {
        setSyncing(false);
        setNotice(L('Nessun nuovo record trovato in Health Connect.', 'No new records found in Health Connect.'));
        return;
      }
      try {
        const res = await fetch(getApi('/api/integrations/health/sync'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: 'health_connect', records }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j?.detail || L('Errore salvataggio', 'Save error'));
        setNotice(L(
          `Sincronizzati ${j.saved ?? records.length} record da Health Connect.`,
          `Synced ${j.saved ?? records.length} records from Health Connect.`,
        ));
        await load();
      } catch (err: any) {
        setError(String(err?.message || err));
      } finally {
        setSyncing(false);
      }
    };
    window.addEventListener('omnilocal-hc-data', onData as EventListener);
    try {
      deviceBridge.syncHealthConnect(days);
    } catch (err: any) {
      done = true;
      window.clearTimeout(timer);
      window.removeEventListener('omnilocal-hc-data', onData as EventListener);
      setSyncing(false);
      setError(String(err?.message || err));
    }
  };

  const handleExportReport = async () => {
    try {
      const res = await fetch(getApi(`/api/integrations/health/report?days=${days}`));
      const j = await res.json();
      if (!res.ok || !j?.markdown) throw new Error(j?.detail || L('Errore export report', 'Report export failed'));
      const blob = new Blob([String(j.markdown)], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `health-report-${days}d.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(L(`Report Salute (${days}g) esportato in Markdown.`, `Health Report (${days}d) exported as Markdown.`));
    } catch (err: any) {
      setError(String(err?.message || err));
    }
  };

  const totalRecords = data?.summary?.total_records ?? 0;
  const hasRealData = totalRecords > 0;
  const daily = data?.daily_activity || [];
  const latestDay = daily.length > 0 ? daily[daily.length - 1] : null;
  const avgSteps = useMemo(() => {
    const valid = daily.filter(d => d.steps > 0);
    if (!valid.length) return 0;
    return Math.round(valid.reduce((s, d) => s + d.steps, 0) / valid.length);
  }, [daily]);

  const sleepList = data?.sleep_sessions || [];
  const activeSleep = sleepList[selectedSleepIdx] || null;
  const avgSleepMin = useMemo(() => {
    if (!sleepList.length) return 0;
    const sub = sleepList.slice(0, 7);
    return Math.round(sub.reduce((s, x) => s + (x.total_min || 0), 0) / sub.length);
  }, [sleepList]);

  const heartSeries = data?.heart_series || [];
  const latestHeart = heartSeries.length > 0 ? heartSeries[heartSeries.length - 1] : null;
  const spo2Series = data?.spo2_series || [];
  const latestSpo2 = spo2Series.length > 0 ? spo2Series[spo2Series.length - 1] : null;
  const body = data?.body;

  const sleepHasStages = Boolean(
    activeSleep &&
      (activeSleep.deep_min > 0 || activeSleep.rem_min > 0 || activeSleep.light_min > 0 || activeSleep.awake_min > 0),
  );
  const stageTotal = activeSleep
    ? Math.max(1, (activeSleep.deep_min || 0) + (activeSleep.rem_min || 0) + (activeSleep.light_min || 0) + (activeSleep.awake_min || 0))
    : 1;

  const maxStepsChart = useMemo(() => {
    return Math.max(10000, ...daily.slice(-14).map(d => d.steps || 0));
  }, [daily]);

  return (
    <div className="flex-1 overflow-y-auto min-h-0 px-3 sm:px-6 md:px-8 py-5 pb-24 md:pb-8">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                <HeartPulse className="h-4 w-4" />
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
                {L('Salute & Sonno', 'Health & Sleep')}
              </h1>
            </div>
            <p className="text-xs text-zinc-500 mt-1">
              {L('Dati biometrici locali', 'Local biometric data')} · {totalRecords}{' '}
              {L('record', 'records')} ({days}{L('g', 'd')}) ·{' '}
              <strong className="text-zinc-700">
                {L('Ultimo sync:', 'Last sync:')} {fmtSyncTime(data?.last_sync_at, L, locale)}
              </strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-[#F3F1EA] p-0.5 border border-[#E7E3DA]">
              {[7, 14, 30, 90].map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    days === d ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {d}{L('g', 'd')}
                </button>
              ))}
            </div>
            {hasApkBridge && (
              <button type="button" onClick={handleApkSync} disabled={syncing} className={BTN_DARK}>
                <Smartphone className="h-3.5 w-3.5" />
                {syncing ? L('Sincronizzo...', 'Syncing...') : L('Sync telefono', 'Sync phone')}
              </button>
            )}
            <button type="button" onClick={() => void load(true)} disabled={loading} className={BTN_SOFT}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? L('Aggiorno...', 'Refreshing...') : L('Aggiorna', 'Refresh')}
            </button>
          </div>
        </div>

        {notice && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
            {error}
          </div>
        )}

        {/* Empty state: Connect Health Account (never show fake recovery/stress numbers!) */}
        {!hasRealData && (
          <div className={`${CARD} p-6 space-y-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-zinc-900 flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  {L('Collega il tuo account Salute', 'Connect your Health Account')}
                </h2>
                <p className="text-xs text-zinc-500 max-w-2xl">
                  {L(
                    'Nessun dato sincronizzato ancora. Collega Samsung Health, Google Health Connect o Apple Health per vedere sonno, battito, HRV, passi e recovery reali. Tutti i dati restano al 100% locali su questo PC.',
                    'No health data synced yet. Connect Samsung Health, Google Health Connect, or Apple Health to view real sleep, heart rate, HRV, steps, and recovery. All data stays 100% local on this PC.',
                  )}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-medium text-emerald-800">
                100% Local &amp; Private
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setSelectedProvider('samsung')}
                className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                  selectedProvider === 'samsung'
                    ? 'border-zinc-900 bg-[#FBFAF7]'
                    : 'border-[#ECE9E2] bg-white hover:bg-[#FBFAF7]'
                }`}
              >
                <div className="text-sm font-semibold text-zinc-900">Samsung Health</div>
                <div className="text-[11px] text-zinc-500 mt-1">
                  {L('Galaxy Watch & smartphone Android tramite Health Connect', 'Galaxy Watch & Android phone via Health Connect')}
                </div>
                <div className="mt-3 text-[11px] font-medium text-emerald-700">
                  {L('Configura sync →', 'Setup sync →')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelectedProvider('google')}
                className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                  selectedProvider === 'google'
                    ? 'border-zinc-900 bg-[#FBFAF7]'
                    : 'border-[#ECE9E2] bg-white hover:bg-[#FBFAF7]'
                }`}
              >
                <div className="text-sm font-semibold text-zinc-900">Google Health Connect</div>
                <div className="text-[11px] text-zinc-500 mt-1">
                  {L('Google Fit, Fitbit, Wear OS, Garmin e app Android', 'Google Fit, Fitbit, Wear OS, Garmin & Android apps')}
                </div>
                <div className="mt-3 text-[11px] font-medium text-emerald-700">
                  {L('Configura sync →', 'Setup sync →')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelectedProvider('apple')}
                className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                  selectedProvider === 'apple'
                    ? 'border-zinc-900 bg-[#FBFAF7]'
                    : 'border-[#ECE9E2] bg-white hover:bg-[#FBFAF7]'
                }`}
              >
                <div className="text-sm font-semibold text-zinc-900">Apple Health</div>
                <div className="text-[11px] text-zinc-500 mt-1">
                  {L('iPhone & Apple Watch tramite export locale (XML/ZIP)', 'iPhone & Apple Watch via local export (XML/ZIP)')}
                </div>
                <div className="mt-3 text-[11px] font-medium text-sky-700">
                  {L('Vedi istruzioni →', 'View instructions →')}
                </div>
              </button>
            </div>

            {selectedProvider === 'samsung' && (
              <div className={`${SOFT_BOX} p-4 text-xs text-zinc-700 space-y-1.5`}>
                <div className="font-semibold text-zinc-900">Samsung Health → Omniko</div>
                <ol className="list-decimal list-inside space-y-1">
                  <li>{L('Sul telefono, apri Samsung Health → Impostazioni → Health Connect e attiva la condivisione.', 'On your phone, open Samsung Health → Settings → Health Connect and enable sharing.')}</li>
                  <li>{L('Installa l’APK Omniko Android (disponibile in Impostazioni → Info e Aggiornamenti) e collega questo PC.', 'Install the Omniko Android APK (available in Settings → About & Updates) and pair this PC.')}</li>
                  <li>{L('Apri Salute nell’app mobile e premi “Sync telefono” per inviare i tuoi dati in rete locale.', 'Open Health in the mobile app and tap "Sync phone" to push your data over your local network.')}</li>
                </ol>
              </div>
            )}

            {selectedProvider === 'google' && (
              <div className={`${SOFT_BOX} p-4 text-xs text-zinc-700 space-y-1.5`}>
                <div className="font-semibold text-zinc-900">Google Health Connect → Omniko</div>
                <ol className="list-decimal list-inside space-y-1">
                  <li>{L('Verifica che Google Health Connect sia installato su Android e collegato a Google Fit / Fitbit / Wear OS.', 'Ensure Google Health Connect is installed on Android and linked to Google Fit / Fitbit / Wear OS.')}</li>
                  <li>{L('Apri l’APK Omniko Android, concedi i permessi di lettura e collega il server locale.', 'Open the Omniko Android APK, grant read permissions, and pair your local server.')}</li>
                  <li>{L('Premi “Sync telefono” per importare passi, sonno, battito, SpO2 e HRV in locale.', 'Tap "Sync phone" to import steps, sleep, heart rate, SpO2, and HRV locally.')}</li>
                </ol>
              </div>
            )}

            {selectedProvider === 'apple' && (
              <div className={`${SOFT_BOX} p-4 text-xs text-zinc-700 space-y-2.5`}>
                <div className="font-semibold text-zinc-900">Apple Health → Omniko</div>
                <p>
                  {L(
                    'Esporta i dati da iPhone (Salute → Profilo → Esporta tutti i dati sanitari) e carica qui l’archivio .zip o il file export.xml. Elaborazione 100% locale, nessun dato inviato al cloud.',
                    'Export your data from iPhone (Health → Profile → Export All Health Data) and upload the .zip archive or export.xml file here. Parsed 100% locally with zero cloud uploads.',
                  )}
                </p>
                <label className={`${BTN_DARK} inline-flex items-center gap-1.5 cursor-pointer`}>
                  <span>{syncing ? L('Importazione...', 'Importing...') : L('Carica export.xml / .zip', 'Upload export.xml / .zip')}</span>
                  <input
                    type="file"
                    accept=".xml,.zip,.csv,.json"
                    className="hidden"
                    disabled={syncing}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setSyncing(true);
                      setError('');
                      setNotice('');
                      const form = new FormData();
                      form.append('file', file);
                      try {
                        const r = await fetch(getApi('/api/integrations/health/import'), { method: 'POST', body: form });
                        const j = await r.json().catch(() => null);
                        if (!r.ok) throw new Error(j?.detail || `HTTP ${r.status}`);
                        setNotice(L(`Importazione completata (${j?.saved ?? j?.imported ?? 0} record).`, `Import complete (${j?.saved ?? j?.imported ?? 0} records).`));
                        await load();
                      } catch (err: any) {
                        setError(String(err?.message || L('Errore importazione Apple Health', 'Apple Health import error')));
                      } finally {
                        setSyncing(false);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>
            )}

            {hasApkBridge && (
              <div className="flex justify-end">
                <button type="button" onClick={handleApkSync} disabled={syncing} className={BTN_DARK}>
                  <Smartphone className="h-3.5 w-3.5" />
                  {syncing ? L('Sincronizzo...', 'Syncing...') : L('Sync telefono ora', 'Sync phone now')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Daily Coach (ONLY shown when real data exists!) */}
        {hasRealData && data?.insights && (
          <div className={`${CARD} p-5 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-zinc-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-600" />
                  {L('Coach Giornaliero (Recupero · Stress · Sforzo)', 'Daily Coach (Recovery · Stress · Strain)')}
                </h2>
                <p className="text-xs text-zinc-500">
                  {L(
                    'Analisi continua dai tuoi dati biometrici per gestire giornata, allenamento e sonno.',
                    'Continuous analysis of your biometric data to guide training, stress, and sleep.',
                  )}
                </p>
              </div>
              <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50 border border-indigo-200 px-3.5 py-1.5 text-xs text-indigo-900">
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
                <span>
                  {L('A letto entro le', 'Bedtime by')}{' '}
                  <strong className="tabular-nums">{data.insights.bedtime.target_bedtime}</strong>
                  {' '}· {L('obiettivo', 'goal')} <strong>{fmtDuration(data.insights.bedtime.needed_sleep_min)}</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Recovery */}
              <div className={`${SOFT_BOX} p-3.5 flex items-center justify-between gap-3`}>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {L('Recupero', 'Recovery')}
                  </div>
                  <div className="text-2xl font-semibold text-zinc-900 tabular-nums mt-0.5">
                    {data.insights.recovery.score}%
                  </div>
                  <div className="text-[11px] text-zinc-600 mt-0.5">
                    <span
                      className={`font-semibold ${
                        data.insights.recovery.zone === 'green'
                          ? 'text-emerald-700'
                          : data.insights.recovery.zone === 'yellow'
                            ? 'text-amber-700'
                            : 'text-rose-700'
                      }`}
                    >
                      {data.insights.recovery.label}
                    </span>{' '}
                    · {data.insights.recovery.detail}
                  </div>
                </div>
                <div
                  className={`h-12 w-12 rounded-full border-4 flex items-center justify-center text-xs font-bold tabular-nums shrink-0 ${
                    data.insights.recovery.zone === 'green'
                      ? 'border-emerald-500 text-emerald-700 bg-emerald-50'
                      : data.insights.recovery.zone === 'yellow'
                        ? 'border-amber-500 text-amber-700 bg-amber-50'
                        : 'border-rose-500 text-rose-700 bg-rose-50'
                  }`}
                >
                  {data.insights.recovery.score}
                </div>
              </div>

              {/* Stress */}
              <div className={`${SOFT_BOX} p-3.5`}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {L('Stress stimato', 'Estimated stress')}
                  </span>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      data.insights.stress.score < 38
                        ? 'bg-emerald-50 text-emerald-700'
                        : data.insights.stress.score < 66
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {data.insights.stress.level}
                  </span>
                </div>
                <div className="text-2xl font-semibold text-zinc-900 tabular-nums mt-0.5">
                  {data.insights.stress.score} <span className="text-xs font-normal text-zinc-500">/ 100</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#E7E3DA] overflow-hidden mt-2">
                  <div
                    className={`h-full rounded-full ${
                      data.insights.stress.score < 38
                        ? 'bg-emerald-500'
                        : data.insights.stress.score < 66
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.min(100, data.insights.stress.score)}%` }}
                  />
                </div>
                <div className="text-[11px] text-zinc-500 mt-1">{data.insights.stress.detail}</div>
              </div>

              {/* Strain */}
              <div className={`${SOFT_BOX} p-3.5`}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {L('Sforzo (Strain)', 'Strain')}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700">
                    {data.insights.strain.level}
                  </span>
                </div>
                <div className="text-2xl font-semibold text-zinc-900 tabular-nums mt-0.5">
                  {data.insights.strain.score} <span className="text-xs font-normal text-zinc-500">/ 21</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#E7E3DA] overflow-hidden mt-2">
                  <div
                    className="h-full rounded-full bg-sky-500"
                    style={{ width: `${Math.min(100, Math.round((data.insights.strain.score / 21) * 100))}%` }}
                  />
                </div>
                <div className="text-[11px] text-zinc-500 mt-1">{data.insights.strain.detail}</div>
              </div>
            </div>

            {data.insights.daily_advice.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {data.insights.daily_advice.map((tip, i) => (
                  <div key={i} className={`${SOFT_BOX} px-3.5 py-2.5 text-xs text-zinc-800 leading-relaxed`}>
                    {tip}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* KPI Cards Row (only show when real data exists or show clean empty dashes) */}
        {hasRealData && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Steps */}
            <div className={`${CARD} p-4 space-y-2`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {L('Passi', 'Steps')}
                </span>
                <Footprints className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-zinc-900 tabular-nums">
                  {(latestDay?.steps ?? 0).toLocaleString(locale)}
                </span>
                <span className="text-[11px] text-zinc-500">{L('oggi/ultimo', 'today/latest')}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#F3F1EA] overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.min(100, Math.round(((latestDay?.steps ?? 0) / 10000) * 100))}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-zinc-500 tabular-nums">
                <span>{L('Media:', 'Avg:')} {avgSteps.toLocaleString(locale)}/{L('g', 'd')}</span>
                <span>{latestDay?.distance_km ? `${latestDay.distance_km} km` : `${latestDay?.active_kcal || 0} kcal`}</span>
              </div>
            </div>

            {/* Sleep */}
            <div className={`${CARD} p-4 space-y-2`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {L('Sonno', 'Sleep')}
                </span>
                <Moon className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-zinc-900 tabular-nums">
                  {sleepList[0] ? fmtDuration(sleepList[0].total_min) : '—'}
                </span>
                {sleepList[0]?.efficiency_pct != null && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                    {sleepList[0].efficiency_pct}% eff.
                  </span>
                )}
              </div>
              <div className="text-[11px] text-zinc-500 tabular-nums">
                {sleepList[0] ? `${fmtTime(sleepList[0].recorded_at, locale)} → ${fmtTime(sleepList[0].end_at, locale)}` : L('Nessuna sessione', 'No sessions')}
              </div>
              <div className="text-[11px] text-zinc-500 tabular-nums">
                {L('Media 7 notti:', '7-night avg:')}{' '}
                <strong className="text-zinc-800">{avgSleepMin ? fmtDuration(avgSleepMin) : '—'}</strong>
              </div>
            </div>

            {/* Heart */}
            <div className={`${CARD} p-4 space-y-2`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {L('Cuore & HRV', 'Heart & HRV')}
                </span>
                <Heart className="h-4 w-4 text-rose-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-zinc-900 tabular-nums">
                  {latestHeart?.avg_bpm != null ? `${latestHeart.avg_bpm}` : '—'}
                </span>
                <span className="text-xs text-zinc-500">{L('bpm medio', 'avg bpm')}</span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-zinc-500 tabular-nums">
                <span>{L('Riposo:', 'Resting:')} <strong className="text-zinc-800">{latestHeart?.resting_bpm != null ? `${latestHeart.resting_bpm} bpm` : '—'}</strong></span>
                <span>HRV: <strong className="text-zinc-800">{latestHeart?.hrv_ms != null ? `${latestHeart.hrv_ms} ms` : '—'}</strong></span>
              </div>
              <div className="text-[11px] text-zinc-500 tabular-nums">
                Range: {latestHeart?.min_bpm ?? '—'}–{latestHeart?.max_bpm ?? '—'} bpm
              </div>
            </div>

            {/* SpO2 & Body */}
            <div className={`${CARD} p-4 space-y-2`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {L('SpO2 & Corpo', 'SpO2 & Body')}
                </span>
                <Scale className="h-4 w-4 text-sky-600" />
              </div>
              <div className="flex items-baseline gap-3">
                <div>
                  <span className="text-2xl font-semibold text-zinc-900 tabular-nums">
                    {latestSpo2 ? `${latestSpo2.avg_pct}%` : '—'}
                  </span>
                  <span className="text-[11px] text-zinc-500 ml-1">SpO2</span>
                </div>
                {body?.weight_kg != null && (
                  <div className="text-sm font-semibold text-zinc-800 tabular-nums">
                    {body.weight_kg} kg
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between text-[11px] text-zinc-500 tabular-nums">
                <span>{L('Grasso:', 'Body fat:')} <strong className="text-zinc-800">{body?.body_fat_pct != null ? `${body.body_fat_pct}%` : '—'}</strong></span>
                <span>BMI: <strong className="text-zinc-800">{body?.bmi ?? '—'}</strong></span>
              </div>
              <div className="text-[11px] text-zinc-500 tabular-nums">
                {L('Allenamenti', 'Workouts')} ({days}{L('g', 'd')}): <strong className="text-zinc-800">{data?.workouts?.length ?? 0}</strong>
              </div>
            </div>
          </div>
        )}

        {/* Sleep Analysis */}
        {hasRealData && (
          <div className={`${CARD} p-5 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-zinc-900 flex items-center gap-2">
                  <Moon className="h-4 w-4 text-indigo-600" />
                  {L('Analisi del Sonno & Fasi', 'Sleep Analysis & Stages')}
                </h2>
                <p className="text-xs text-zinc-500">
                  {L(
                    'Profondo, REM, Leggero, Risvegli ed efficienza notturna da Samsung Health / Health Connect.',
                    'Deep, REM, Light, Awake stages and nightly efficiency from Samsung Health / Health Connect.',
                  )}
                </p>
              </div>
              {sleepList.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1">
                  {sleepList.slice(0, 7).map((s, idx) => (
                    <button
                      key={`${s.recorded_at}-${idx}`}
                      type="button"
                      onClick={() => setSelectedSleepIdx(idx)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        selectedSleepIdx === idx
                          ? 'bg-indigo-600 text-white'
                          : 'bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA]'
                      }`}
                    >
                      {fmtShortDate(s.recorded_at, locale)} · {fmtDuration(s.total_min)}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeSleep ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className={`${SOFT_BOX} p-3`}>
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">{L('Finestra', 'Window')}</div>
                    <div className="text-sm font-semibold text-zinc-900 mt-0.5 tabular-nums">
                      {fmtTime(activeSleep.recorded_at, locale)} – {fmtTime(activeSleep.end_at, locale)}
                    </div>
                    <div className="text-[11px] text-zinc-500">{fmtShortDate(activeSleep.recorded_at, locale)}</div>
                  </div>
                  <div className={`${SOFT_BOX} p-3`}>
                    <div className="text-[10px] uppercase tracking-wider text-indigo-700 font-semibold flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[#6366F1]" /> {L('Profondo', 'Deep')}
                    </div>
                    <div className="text-sm font-semibold text-zinc-900 mt-0.5 tabular-nums">
                      {sleepHasStages ? fmtDuration(activeSleep.deep_min) : '—'}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {sleepHasStages ? `${Math.round((activeSleep.deep_min / stageTotal) * 100)}%` : '—'}
                    </div>
                  </div>
                  <div className={`${SOFT_BOX} p-3`}>
                    <div className="text-[10px] uppercase tracking-wider text-sky-700 font-semibold flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[#38BDF8]" /> REM
                    </div>
                    <div className="text-sm font-semibold text-zinc-900 mt-0.5 tabular-nums">
                      {sleepHasStages ? fmtDuration(activeSleep.rem_min) : '—'}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {sleepHasStages ? `${Math.round((activeSleep.rem_min / stageTotal) * 100)}%` : '—'}
                    </div>
                  </div>
                  <div className={`${SOFT_BOX} p-3`}>
                    <div className="text-[10px] uppercase tracking-wider text-purple-700 font-semibold flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[#A78BFA]" /> {L('Leggero', 'Light')}
                    </div>
                    <div className="text-sm font-semibold text-zinc-900 mt-0.5 tabular-nums">
                      {sleepHasStages ? fmtDuration(activeSleep.light_min) : '—'}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {sleepHasStages ? `${Math.round((activeSleep.light_min / stageTotal) * 100)}%` : '—'}
                    </div>
                  </div>
                  <div className={`${SOFT_BOX} p-3`}>
                    <div className="text-[10px] uppercase tracking-wider text-amber-700 font-semibold flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[#F59E0B]" /> {L('Sveglio', 'Awake')}
                    </div>
                    <div className="text-sm font-semibold text-zinc-900 mt-0.5 tabular-nums">
                      {sleepHasStages ? fmtDuration(activeSleep.awake_min) : '—'}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {activeSleep.efficiency_pct != null ? `Eff. ${activeSleep.efficiency_pct}%` : '—'}
                    </div>
                  </div>
                </div>

                {sleepHasStages && (
                  <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-[#F3F1EA]">
                    {[
                      { key: 'deep', val: activeSleep.deep_min },
                      { key: 'rem', val: activeSleep.rem_min },
                      { key: 'light', val: activeSleep.light_min },
                      { key: 'awake', val: activeSleep.awake_min },
                    ].map(seg =>
                      seg.val > 0 ? (
                        <div
                          key={seg.key}
                          title={`${stageLabel(seg.key)}: ${fmtDuration(seg.val)}`}
                          style={{
                            width: `${(seg.val / stageTotal) * 100}%`,
                            backgroundColor: stageColor(seg.key),
                          }}
                        />
                      ) : null,
                    )}
                  </div>
                )}

                {activeSleep.timeline && activeSleep.timeline.length > 0 && (
                  <div className={`${SOFT_BOX} p-3.5 space-y-2`}>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span className="font-semibold text-zinc-700">{L('Ipnogramma notturno', 'Sleep hypnogram')}</span>
                      <span>{activeSleep.timeline.length} {L('segmenti rilevati', 'segments')}</span>
                    </div>
                    <div className="w-full overflow-x-auto">
                      <svg viewBox="0 0 600 100" className="w-full h-24 min-w-[340px]">
                        {[8, 32, 56, 80].map((y, idx) => (
                          <line key={idx} x1="0" x2="600" y1={y + 8} y2={y + 8} stroke="var(--ol-border)" strokeWidth="1" />
                        ))}
                        {(() => {
                          const tot = Math.max(
                            1,
                            activeSleep.timeline.reduce((s, t) => s + Math.max(0.5, t.minutes || 0), 0),
                          );
                          let cursor = 0;
                          return activeSleep.timeline.map((seg, idx) => {
                            const dur = Math.max(0.5, seg.minutes || 0);
                            const x = (cursor / tot) * 600;
                            const w = Math.max(2, (dur / tot) * 600);
                            cursor += dur;
                            const y = stageLevelY(seg.stage);
                            return (
                              <rect key={idx} x={x} y={y} width={w} height={16} rx={3} fill={stageColor(seg.stage)}>
                                <title>{`${stageLabel(seg.stage)} · ${fmtTime(seg.start_at, locale)}-${fmtTime(seg.end_at, locale)} (${seg.minutes} min)`}</title>
                              </rect>
                            );
                          });
                        })()}
                      </svg>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-zinc-500 py-4">{L('Nessuna sessione di sonno registrata nel periodo.', 'No sleep sessions recorded in this period.')}</div>
            )}
          </div>
        )}

        {/* Steps & Heart charts */}
        {hasRealData && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`${CARD} p-5 space-y-3`}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-1.5">
                  <Footprints className="h-4 w-4 text-emerald-600" />
                  {L('Passi giornalieri (ultimi 14g)', 'Daily steps (last 14d)')}
                </h3>
                <span className="text-[11px] text-zinc-500">Target 10,000</span>
              </div>
              {daily.length > 0 ? (
                <div className="h-40 flex items-end gap-1.5 pt-4">
                  {daily.slice(-14).map(d => {
                    const pct = Math.max(4, Math.round((d.steps / maxStepsChart) * 100));
                    const hit = d.steps >= 10000;
                    return (
                      <div key={d.date} className="flex-1 flex flex-col items-center gap-1 group">
                        <div className="w-full flex items-end justify-center h-28">
                          <div
                            title={`${d.date}: ${d.steps.toLocaleString(locale)} ${L('passi', 'steps')}`}
                            className={`w-full max-w-[22px] rounded-t-md transition-all ${
                              hit ? 'bg-emerald-500 group-hover:bg-emerald-400' : 'bg-sky-500/65 group-hover:bg-sky-400'
                            }`}
                            style={{ height: `${pct}%` }}
                          />
                        </div>
                        <span className="text-[9px] text-zinc-500 tabular-nums">{d.date.slice(8, 10)}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-zinc-500 py-8 text-center">{L('Nessun dato passi nel periodo.', 'No step data in this period.')}</div>
              )}
            </div>

            <div className={`${CARD} p-5 space-y-3`}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-rose-500" />
                  {L('Andamento Cuore (BPM)', 'Heart Rate Trend (BPM)')}
                </h3>
                <span className="text-[11px] text-zinc-500">{L('Media / Riposo', 'Avg / Resting')}</span>
              </div>
              {heartSeries.length > 0 ? (
                <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                  {[...heartSeries].reverse().slice(0, 10).map(h => (
                    <div key={h.date} className="flex items-center justify-between text-xs py-1 border-b border-[#F3F1EA] last:border-0">
                      <span className="text-zinc-600 tabular-nums">{fmtShortDate(h.date, locale)}</span>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="font-semibold text-zinc-900">{h.avg_bpm ?? '—'} bpm</span>
                        {h.resting_bpm != null && (
                          <span className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                            {L('riposo', 'rest')} {h.resting_bpm}
                          </span>
                        )}
                        {h.hrv_ms != null && (
                          <span className="text-[11px] text-sky-700 bg-sky-50 px-2 py-0.5 rounded-full">
                            HRV {h.hrv_ms} ms
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-zinc-500 py-8 text-center">{L('Nessun dato cardiaco nel periodo.', 'No heart rate data in this period.')}</div>
              )}
            </div>
          </div>
        )}

        {/* Workouts + Extra metrics */}
        {hasRealData && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`${CARD} p-5 space-y-3`}>
              <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-1.5">
                <Dumbbell className="h-4 w-4 text-amber-600" />
                {L('Allenamenti recenti', 'Recent workouts')}
              </h3>
              {data?.workouts && data.workouts.length > 0 ? (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {data.workouts.slice(0, 12).map((w, idx) => (
                    <div key={`${w.recorded_at}-${idx}`} className={`${SOFT_BOX} px-3 py-2 flex items-center justify-between gap-3`}>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 truncate">{w.title || w.exercise_type}</div>
                        <div className="text-[11px] text-zinc-500">
                          {fmtShortDate(w.recorded_at, locale)} · {fmtTime(w.recorded_at, locale)}
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-zinc-800 tabular-nums shrink-0">
                        {Math.round(w.duration_min)} min
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-zinc-500 py-6 text-center">{L('Nessun allenamento nel periodo.', 'No workouts in this period.')}</div>
              )}
            </div>

            <div className={`${CARD} p-5 space-y-3`}>
              <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-1.5">
                <Flame className="h-4 w-4 text-orange-500" />
                {L('Attività, Idratazione & Parametri', 'Activity, Hydration & Vitals')}
              </h3>
              <div className="grid grid-cols-2 gap-2.5">
                <div className={`${SOFT_BOX} p-3`}>
                  <div className="text-[11px] text-zinc-500 flex items-center gap-1">
                    <Flame className="h-3.5 w-3.5 text-orange-500" /> {L('Calorie attive (ultimo g)', 'Active kcal (latest day)')}
                  </div>
                  <div className="text-lg font-semibold text-zinc-900 mt-1 tabular-nums">
                    {latestDay?.active_kcal ? `${latestDay.active_kcal} kcal` : '—'}
                  </div>
                </div>
                <div className={`${SOFT_BOX} p-3`}>
                  <div className="text-[11px] text-zinc-500 flex items-center gap-1">
                    <Droplets className="h-3.5 w-3.5 text-sky-500" /> {L('Idratazione (ultimo g)', 'Hydration (latest day)')}
                  </div>
                  <div className="text-lg font-semibold text-zinc-900 mt-1 tabular-nums">
                    {latestDay?.hydration_ml ? `${latestDay.hydration_ml} ml` : '—'}
                  </div>
                </div>
                <div className={`${SOFT_BOX} p-3`}>
                  <div className="text-[11px] text-zinc-500 flex items-center gap-1">
                    <Wind className="h-3.5 w-3.5 text-teal-600" /> {L('Piani saliti (ultimo g)', 'Floors climbed (latest day)')}
                  </div>
                  <div className="text-lg font-semibold text-zinc-900 mt-1 tabular-nums">
                    {latestDay?.floors ? `${latestDay.floors}` : '—'}
                  </div>
                </div>
                <div className={`${SOFT_BOX} p-3`}>
                  <div className="text-[11px] text-zinc-500 flex items-center gap-1">
                    <HeartPulse className="h-3.5 w-3.5 text-rose-500" /> {L('Pressione arteriosa', 'Blood pressure')}
                  </div>
                  <div className="text-lg font-semibold text-zinc-900 mt-1 tabular-nums">
                    {body?.blood_pressures?.[0]?.label ? `${body.blood_pressures[0].label}` : '—'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Correlations & Export */}
        {hasRealData && (
          <div className={`${CARD} p-5 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  {L('Correlazioni & Report', 'Correlations & Report')}
                </h3>
                <p className="text-xs text-zinc-500">
                  {L(
                    `Confronti automatici tra movimento, allenamenti e qualità del sonno negli ultimi ${days} giorni.`,
                    `Automatic correlations between activity, workouts, and sleep quality over the last ${days} days.`,
                  )}
                </p>
              </div>
              <button type="button" onClick={() => void handleExportReport()} className={BTN_SOFT}>
                <Download className="h-3.5 w-3.5" />
                {L('Esporta Report (.md)', 'Export Report (.md)')}
              </button>
            </div>
            {data?.correlations && data.correlations.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {data.correlations.map(c => (
                  <div key={c.id} className={`${SOFT_BOX} p-3 space-y-1`}>
                    <div className="text-xs font-semibold text-zinc-900">{c.title}</div>
                    <div className="text-xs text-zinc-600 leading-relaxed">{c.detail}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-zinc-500">
                {L(
                  'Servono almeno alcuni giorni con sonno, passi e allenamenti sincronizzati per calcolare le correlazioni.',
                  'At least a few days of synced sleep, steps, and workouts are needed to compute correlations.',
                )}
              </div>
            )}
          </div>
        )}

        {/* Automatic Health Check-in (@salute, 100% local & opt-in) */}
        <HealthCheckinCard getApi={getApi} />
      </div>
    </div>
  );
}
