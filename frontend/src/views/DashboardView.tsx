import { useCallback, useEffect, useState } from 'react';
import { Activity, Cpu, Gauge, HardDrive, MemoryStick, RefreshCw, Sparkles, Thermometer, UserCog, Wrench } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import type { AdaptiveUiManifest, AppTab, HybridInsightsResponse, MorningBriefing } from '../types';
import { BriefingBanner } from '../components/BriefingBanner';
import { AdaptiveInsightCards } from '../components/AdaptiveInsightCards';

interface Props {
  getApi: (path: string) => string;
  manifest?: AdaptiveUiManifest;
  insights?: HybridInsightsResponse | null;
  briefing?: MorningBriefing | null;
  onBriefingUpdated?: (next: MorningBriefing | null) => void;
  onOpenTab?: (tab: AppTab) => void;
}

const CARD = 'bg-white border border-[#E7E3DA] rounded-2xl';
const BTN_SOFT = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] transition-colors cursor-pointer';

function fmtNum(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function fmtDuration(s: number) {
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
  return `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`;
}

function Bar({ value, max, tone = 'emerald' }: { value: number; max: number; tone?: 'emerald' | 'zinc' | 'amber' }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const color = tone === 'amber' ? 'bg-amber-500' : tone === 'zinc' ? 'bg-zinc-800' : 'bg-emerald-500';
  return (
    <div className="h-2 rounded-full bg-[#F3F1EA] overflow-hidden">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function DashboardView({
  getApi,
  manifest,
  insights,
  briefing,
  onBriefingUpdated,
  onOpenTab,
}: Props) {
  const { L, lang } = useI18n();
  const [days, setDays] = useState(30);
  const [activity, setActivity] = useState<any>(null);
  const [resources, setResources] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [aRes, rRes] = await Promise.all([
        fetch(getApi(`/api/stats/activity?days=${days}`)),
        fetch(getApi('/api/stats/resources?hours=24')),
      ]);
      if (!aRes.ok) throw new Error(L(`Attività: errore ${aRes.status}`, `Activity: error ${aRes.status}`));
      if (!rRes.ok) throw new Error(L(`Risorse: errore ${rRes.status}`, `Resources: error ${rRes.status}`));
      setActivity(await aRes.json());
      setResources(await rRes.json());
      setError('');
    } catch (e: any) {
      setError(e?.message || L('Impossibile caricare la dashboard', 'Unable to load dashboard'));
    } finally {
      setLoading(false);
      setTick(t => t + 1);
    }
  }, [days, getApi]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 15000);
    return () => window.clearInterval(id);
  }, [load]);

  const byDay: any[] = activity?.by_day || [];
  const maxTokens = Math.max(1, ...byDay.map(d => d.tokens));
  const cur = resources?.current || {};
  const history: any[] = resources?.history || [];
  const ramPct = cur.ram_total_mb > 0 ? (cur.ram_used_mb / cur.ram_total_mb) * 100 : 0;
  const diskPct = cur.disk_total_gb > 0 ? (cur.disk_used_gb / cur.disk_total_gb) * 100 : 0;
  const gpuPct = cur.gpu_total_mb > 0 ? (cur.gpu_used_mb / cur.gpu_total_mb) * 100 : 0;
  const topModels: any[] = activity?.top_models || [];
  const maxModel = Math.max(1, ...topModels.map(m => m.tokens));

  return (
    <div className="flex-1 overflow-y-auto min-h-0 px-4 md:px-8 py-6 pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">Dashboard</h2>
            <p className="text-sm text-zinc-500">{L('Attività del modello e risorse della macchina, tutto in locale.', 'Model activity and machine resources, 100% local.')}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex gap-1">
              {[7, 30, 90, 365].map(d => (
                <button key={d} type="button" onClick={() => setDays(d)}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${days === d ? 'bg-zinc-900 text-white' : 'bg-[#F3F1EA] text-zinc-600 hover:bg-[#E7E3DA]'}`}>
                  {d === 365 ? L('1 anno', '1y') : `${d}${L('g', 'd')}`}
                </button>
              ))}
            </div>
            <button type="button" className={BTN_SOFT} onClick={() => void load()} disabled={loading} title={L('Aggiorna', 'Refresh')}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {error && <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

        {briefing && (
          <BriefingBanner
            briefing={briefing}
            getApi={getApi}
            onOpenTab={onOpenTab}
            onBriefingUpdated={onBriefingUpdated}
          />
        )}

        {manifest && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  {manifest.display_role_summary}
                </span>
                <span className="text-xs text-zinc-500 font-mono">{manifest.archetype}</span>
              </div>
              {onOpenTab && (
                <button
                  type="button"
                  onClick={() => onOpenTab('profile')}
                  className={BTN_SOFT}
                >
                  <UserCog className="h-3.5 w-3.5" /> {L('Personalizza Profilo', 'Customize Profile')}
                </button>
              )}
            </div>

            {manifest.key_metrics?.length > 0 && (() => {
              const rawCascades = insights?.prep_cascades;
              const cascadesList = Array.isArray(rawCascades)
                ? rawCascades
                : Array.isArray(rawCascades?.cascades)
                  ? rawCascades.cascades
                  : [];
              const rawCadence = insights?.craft_cadence;
              const cadenceRoles = Array.isArray(rawCadence)
                ? rawCadence
                : Array.isArray(rawCadence?.roles)
                  ? rawCadence.roles
                  : [];
              const cadenceOverall = !Array.isArray(rawCadence) ? rawCadence?.overall_momentum : undefined;
              const energy = insights?.energy_budget;
              const indices = insights?.indirect_indices;

              const formatFocusWindow = (win?: string) => {
                if (!win) return '—';
                if (win === 'morning_deep_work') return L('Focus Mattina', 'Morning Deep Work');
                if (win === 'active_block_then_light_admin') return L('Blocco Attivo', 'Active Block');
                if (win === 'low_friction_maintenance') return L('Basso Attrito', 'Low Friction');
                return win.replace(/_/g, ' ');
              };

              const resolveMetricValue = (m: typeof manifest.key_metrics[number]): string => {
                if (m.value !== undefined) {
                  return `${m.value}${m.unit ? ` ${m.unit}` : ''}`;
                }
                if (!insights) return '—';
                const unit = m.unit ? (m.unit.startsWith('/') ? m.unit : ` ${m.unit}`) : '';
                switch (m.id) {
                  case 'readiness':
                    return `${Math.round(indices?.readiness_index ?? energy?.readiness_index ?? 65)}${unit || '/100'}`;
                  case 'rhythm_index':
                    return `${Math.round(indices?.rhythm_index ?? energy?.rhythm_index ?? 65)}${unit || '/100'}`;
                  case 'strain_budget':
                    return `${Math.round(energy?.physical_budget ?? energy?.energy_envelope ?? 65)}${unit || '/100'}`;
                  case 'cognitive_budget':
                    return `${Math.round(energy?.cognitive_budget ?? energy?.energy_envelope ?? 65)}${unit || '/100'}`;
                  case 'creative_energy':
                    return `${Math.round(energy?.creative_budget ?? energy?.energy_envelope ?? 65)}${unit || '/100'}`;
                  case 'energy':
                  case 'energy_envelope':
                    return `${Math.round(energy?.energy_envelope ?? 65)}${unit || '/100'}`;
                  case 'craft_streak':
                  case 'study_streak':
                    return `${Math.round(cadenceRoles[0]?.momentum_score ?? cadenceOverall ?? 50)}${unit || '%'}`;
                  case 'practice_streak':
                    return `${cadenceRoles[0]?.streak_days ?? 0}${unit || ' d'}`;
                  case 'prep_cascades':
                  case 'upcoming_gigs':
                    return `${cascadesList.length}${unit}`;
                  case 'deep_work_window':
                  case 'deep_work':
                    return formatFocusWindow(energy?.recommended_focus_window);
                  default:
                    return `${Math.round(energy?.energy_envelope ?? 65)}/100`;
                }
              };

              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {manifest.key_metrics.map(m => (
                    <div key={m.id} className={`${CARD} p-3.5`}>
                      <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                        {lang === 'en' ? m.label_en : m.label_it}
                      </div>
                      <div className="text-lg font-semibold text-zinc-900 mt-0.5 tabular-nums truncate">
                        {resolveMetricValue(m)}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}

            {onOpenTab && (
              <AdaptiveInsightCards
                manifest={manifest}
                insights={insights || null}
                getApi={getApi}
                onOpenTab={onOpenTab}
              />
            )}
          </div>
        )}

        {loading && !activity ? (
          <div className={`${CARD} p-8 text-sm text-zinc-500`}>{L('Caricamento dashboard…', 'Loading dashboard…')}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              {[
                { label: L('Token totali', 'Total tokens'), value: fmtNum(activity?.total_tokens || 0), sub: `${fmtNum(activity?.total_prompt_tokens || 0)} in · ${fmtNum(activity?.total_completion_tokens || 0)} out`, Icon: Sparkles },
                { label: L('Token API', 'API tokens'), value: fmtNum(activity?.api_tokens || 0), sub: `${activity?.api_calls || 0} ${L('chiamate', 'calls')} · ${fmtNum(activity?.api_prompt_tokens || 0)} in / ${fmtNum(activity?.api_completion_tokens || 0)} out`, Icon: Sparkles },
                { label: L('Risposte', 'Replies'), value: String(activity?.total_messages || 0), sub: `${activity?.active_days || 0} ${L('giorni attivi', 'active days')}`, Icon: Activity },
                { label: L('Chiamate tool', 'Tool calls'), value: String(activity?.total_tool_calls || 0), sub: `${activity?.total_agent_runs || 0} ${L('run agente', 'agent runs')}`, Icon: Wrench },
                { label: L('Velocità media', 'Avg speed'), value: `${activity?.avg_tokens_per_sec || 0} tok/s`, sub: `${fmtDuration(activity?.total_duration_s || 0)} ${L('generati', 'generated')}`, Icon: Gauge },
                { label: L('Picco giornaliero', 'Daily peak'), value: fmtNum(activity?.max_day_tokens || 0), sub: L('token / giorno', 'tokens / day'), Icon: Gauge },
              ].map(({ label, value, sub, Icon }) => (
                <div key={label} className={`${CARD} p-4`}>
                  <div className="flex items-center gap-1.5 text-xs text-zinc-500"><Icon className="h-3.5 w-3.5" /> {label}</div>
                  <div className="mt-1 text-2xl font-semibold text-zinc-900 tabular-nums">{value}</div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">{sub}</div>
                </div>
              ))}
            </div>

            <div className="grid lg:grid-cols-3 gap-5">
              <div className={`${CARD} p-4 lg:col-span-2`}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-zinc-900">{L('Attività giornaliera', 'Daily activity')}</h3>
                  <span className="text-xs text-zinc-500">{L(`token per giorno · ultimi ${days} giorni`, `tokens per day · last ${days} days`)}</span>
                </div>
                {byDay.length === 0 ? (
                  <div className="text-sm text-zinc-500 py-8 text-center">{L('Nessun dato di attività.', 'No activity data yet.')}</div>
                ) : (
                  <div className="flex items-end gap-[2px] h-40" role="img" aria-label={L('Grafico token giornalieri', 'Daily tokens chart')}>
                    {byDay.map(d => (
                      <div key={d.date} className="flex-1 min-w-[2px] flex flex-col items-center justify-end h-full group relative">
                        <div
                          className={`w-full rounded-t-sm transition-colors ${d.tokens > 0 ? 'bg-emerald-500 group-hover:bg-emerald-600' : 'bg-[#F3F1EA]'}`}
                          style={{ height: d.tokens > 0 ? `${Math.max(4, (d.tokens / maxTokens) * 100)}%` : '2px' }}
                        />
                        <div className="hidden group-hover:block absolute bottom-full mb-1 z-10 whitespace-nowrap rounded-lg bg-zinc-900 px-2 py-1 text-[10px] text-white">
                          {d.date}: {fmtNum(d.tokens)} {L('token', 'tokens')} · {d.messages} {L('risposte', 'replies')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex justify-between text-[10px] text-zinc-400 mt-1">
                  <span>{byDay[0]?.date || ''}</span>
                  <span>{byDay[byDay.length - 1]?.date || ''}</span>
                </div>
              </div>

              <div className={`${CARD} p-4`}>
                <h3 className="font-semibold text-zinc-900 mb-3">{L('Modelli più usati', 'Top models')}</h3>
                {topModels.length === 0 ? (
                  <div className="text-sm text-zinc-500">{L('Nessun uso registrato nel periodo.', 'No usage recorded in this period.')}</div>
                ) : (
                  <div className="space-y-3">
                    {topModels.map(m => (
                      <div key={m.model}>
                        <div className="flex items-center justify-between text-xs mb-1 gap-2">
                          <span className="truncate font-medium text-zinc-800" title={m.model}>{m.model}</span>
                          <span className="text-zinc-500 shrink-0 tabular-nums">{fmtNum(m.tokens)} token</span>
                        </div>
                        <Bar value={m.tokens} max={maxModel} tone="zinc" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className={`${CARD} p-4`}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-zinc-900">{L('Risorse del server', 'Server resources')}</h3>
                <span className="text-xs text-zinc-500">{L(`ultime 24h · storico ${resources?.retention_days || 30} giorni`, `last 24h · ${resources?.retention_days || 30}-day retention`)}</span>
              </div>
              <div className="grid md:grid-cols-4 gap-4">
                <div>
                  <div className="flex items-center justify-between text-xs text-zinc-500 mb-1"><span className="flex items-center gap-1"><Cpu className="h-3.5 w-3.5" /> CPU</span><span className="text-zinc-800 font-medium">{cur.cpu_pct?.toFixed?.(0) ?? 0}%</span></div>
                  <Bar value={cur.cpu_pct || 0} max={100} />
                  <div className="text-[11px] text-zinc-500 mt-1">{L(`media 24h ${resources?.avg?.cpu_pct || 0}% · picco ${resources?.max?.cpu_pct || 0}%`, `24h avg ${resources?.avg?.cpu_pct || 0}% · peak ${resources?.max?.cpu_pct || 0}%`)}</div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-xs text-zinc-500 mb-1"><span className="flex items-center gap-1"><MemoryStick className="h-3.5 w-3.5" /> RAM</span><span className="text-zinc-800 font-medium">{((cur.ram_used_mb || 0) / 1024).toFixed(1)} / {((cur.ram_total_mb || 0) / 1024).toFixed(1)} GB</span></div>
                  <Bar value={ramPct} max={100} tone={ramPct > 85 ? 'amber' : 'emerald'} />
                  <div className="text-[11px] text-zinc-500 mt-1">{ramPct.toFixed(0)}% {L('utilizzata', 'used')}</div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-xs text-zinc-500 mb-1"><span className="flex items-center gap-1"><HardDrive className="h-3.5 w-3.5" /> {L('Disco', 'Disk')}</span><span className="text-zinc-800 font-medium">{(cur.disk_used_gb || 0).toFixed(1)} / {(cur.disk_total_gb || 0).toFixed(1)} GB</span></div>
                  <Bar value={diskPct} max={100} tone={diskPct > 90 ? 'amber' : 'emerald'} />
                  <div className="text-[11px] text-zinc-500 mt-1">{diskPct.toFixed(0)}% {L('utilizzato', 'used')}</div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-xs text-zinc-500 mb-1"><span className="flex items-center gap-1"><Thermometer className="h-3.5 w-3.5" /> GPU</span><span className="text-zinc-800 font-medium">{(cur.gpu_used_mb || 0) / 1024 >= 0.05 ? `${((cur.gpu_used_mb || 0) / 1024).toFixed(1)} GB` : '—'}</span></div>
                  {cur.gpu_total_mb > 0 ? (
                    <>
                      <Bar value={gpuPct} max={100} tone="emerald" />
                      <div className="text-[11px] text-zinc-500 mt-1">{cur.gpu_temp_c || 0}°C · {cur.gpu_util_pct || 0}% util · {((cur.gpu_total_mb || 0) / 1024).toFixed(0)} GB {L('totali', 'total')}</div>
                    </>
                  ) : (
                    <div className="text-[11px] text-zinc-500 mt-1">{L('Nessuna GPU rilevata', 'No GPU detected')}</div>
                  )}
                </div>
              </div>

              {history.length > 1 && (
                <div className="mt-4 pt-3 border-t border-[#ECE9E2]">
                  <div className="text-[11px] text-zinc-500 mb-2">{L(`Cronologia CPU · ${history.length} campioni`, `CPU history · ${history.length} samples`)}</div>
                  <div className="flex items-end gap-[1px] h-12" role="img" aria-label={L('Storico utilizzo CPU', 'CPU usage history')}>
                    {history.map((s: any, i: number) => (
                      <div key={i} className="flex-1 bg-emerald-400/80 rounded-t-[1px] min-h-[1px]" style={{ height: `${Math.max(2, s.cpu_pct || 0)}%` }} title={`${(s.created_at || '').slice(11, 16)} · CPU ${s.cpu_pct}%`} />
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="text-[11px] text-zinc-400 text-right" key={tick}>{L('Aggiornamento automatico ogni 15s', 'Auto-refresh every 15s')}</div>
          </>
        )}
      </div>
    </div>
  );
}
