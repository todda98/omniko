import { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Calendar,
  Check,
  Eye,
  HeartPulse,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Shirt,
  Sliders,
  Sparkles,
  Trash2,
  User,
  UserCog,
} from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type {
  AdaptiveProfile,
  AdaptiveRole,
  AdaptiveUiManifest,
  AppTab,
  DecisionTrace,
  HybridInsightsResponse,
  MorningBriefing,
  SignalHistoryItem,
} from '../types';
import { BriefingBanner } from '../components/BriefingBanner';
import { AdaptiveInsightCards } from '../components/AdaptiveInsightCards';

interface ProfileStudioViewProps {
  getApi: ApiUrlResolver;
  profile: AdaptiveProfile | null;
  manifest: AdaptiveUiManifest;
  insights?: HybridInsightsResponse | null;
  briefing?: MorningBriefing | null;
  onBriefingUpdated?: (next: MorningBriefing | null) => void;
  onOpenTab?: (tab: AppTab) => void;
  currentAccountName?: string;
  onOpenAccountModal?: () => void;
  signalHistory: SignalHistoryItem[];
  loading: boolean;
  saving: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onApplyPreset: (presetId: string, merge?: boolean) => Promise<any>;
  onUpdateProfile: (patch: Partial<AdaptiveProfile>) => Promise<any>;
  onEvolveWeights: (dryRun?: boolean) => Promise<any>;
}

type HubSection = 'today' | 'identity' | 'engine';

const CARD = 'bg-white border border-[#ECE9E2] rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(16,16,16,0.03)]';
const INPUT = 'rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-sm text-zinc-900 outline-none focus:border-[var(--ol-accent)] w-full';
const BTN = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50';
const BTN_DARK = `${BTN} bg-zinc-900 text-white hover:bg-zinc-800`;
const BTN_SOFT = `${BTN} bg-[#F3F1EA] text-zinc-700 hover:bg-[#ECE9E2] border border-[#ECE9E2]`;

const PRESETS = [
  { id: 'athlete', labelEn: 'Athlete', labelIt: 'Atleta / Sportivo', descEn: 'Recovery, strain budget & activewear focus', descIt: 'Focus su recupero, carico fisico e gear sportivo' },
  { id: 'musician', labelEn: 'Musician', labelIt: 'Musicista', descEn: 'Practice streaks, rehearsals & creative energy', descIt: 'Serie di pratica, prove, concerti ed energia creativa' },
  { id: 'entrepreneur', labelEn: 'Entrepreneur', labelIt: 'Imprenditore', descEn: 'Cognitive budget, prep cascades & relationship gifts', descIt: 'Budget cognitivo, preparazione meeting e relazioni' },
  { id: 'student', labelEn: 'Student', labelIt: 'Studente', descEn: 'Study cadence, focus blocks & exam prep', descIt: 'Cadenza studio, blocchi focus e preparazione esami' },
  { id: 'creative', labelEn: 'Creative', labelIt: 'Creativo', descEn: 'Deep inspiration, studio rhythm & reflection', descIt: 'Ispirazione, ritmo creativo e diario giornaliero' },
  { id: 'balanced', labelEn: 'Balanced', labelIt: 'Bilanciato', descEn: 'All-around adaptive Personal OS baseline', descIt: 'Profilo adattivo equilibrato per tutti i pilastri' },
];

export function ProfileStudioView({
  getApi,
  profile,
  manifest,
  insights,
  briefing,
  onBriefingUpdated,
  onOpenTab,
  currentAccountName,
  onOpenAccountModal,
  signalHistory,
  loading,
  saving,
  error,
  onRefresh,
  onApplyPreset,
  onUpdateProfile,
  onEvolveWeights,
}: ProfileStudioViewProps) {
  const { L } = useI18n();
  const [section, setSection] = useState<HubSection>('today');
  const [roles, setRoles] = useState<AdaptiveRole[]>(profile?.roles || []);
  const [localOnly, setLocalOnly] = useState<boolean>(Boolean(profile?.local_only));
  const [city, setCity] = useState<string>(profile?.preferences?.city || '');
  const [briefingTime, setBriefingTime] = useState<string>(profile?.preferences?.briefing_time || '07:30');
  const [briefingTone, setBriefingTone] = useState<string>(profile?.preferences?.briefing_tone || manifest.briefing_tone || 'neutral_warm');
  const [wakeEnabled, setWakeEnabled] = useState<boolean>(profile?.preferences?.wake_briefing_enabled ?? true);

  // New custom role draft
  const [roleLabel, setRoleLabel] = useState('');
  const [roleCategory, setRoleCategory] = useState('craft');
  const [roleCadence, setRoleCadence] = useState('4');
  const [roleKeywords, setRoleKeywords] = useState('');

  // Live trace inspector
  const [trace, setTrace] = useState<DecisionTrace | null>(null);

  useEffect(() => {
    if (!profile) return;
    setRoles(Array.isArray(profile.roles) ? profile.roles : []);
    setLocalOnly(Boolean(profile.local_only));
    setCity(profile.preferences?.city || '');
    setBriefingTime(profile.preferences?.briefing_time || '07:30');
    setBriefingTone(profile.preferences?.briefing_tone || manifest.briefing_tone || 'neutral_warm');
    setWakeEnabled(profile.preferences?.wake_briefing_enabled ?? true);
  }, [profile, manifest.briefing_tone]);

  const handleAddRole = () => {
    if (!roleLabel.trim()) return;
    const newRole: AdaptiveRole = {
      id: `role-${Date.now().toString(36)}`,
      label: roleLabel.trim(),
      category: roleCategory,
      priority_weight: 1.0,
      cadence_target_per_week: Math.max(1, Number(roleCadence) || 3),
      keywords: roleKeywords.split(',').map(s => s.trim()).filter(Boolean),
    };
    setRoles(prev => [...prev, newRole]);
    setRoleLabel('');
    setRoleKeywords('');
  };

  const handleSaveCustom = async () => {
    await onUpdateProfile({
      archetype: roles.length > 0 && profile?.archetype === 'balanced' ? 'custom' : profile?.archetype || 'custom',
      local_only: localOnly,
      roles,
      preferences: {
        ...(profile?.preferences || {}),
        city: city.trim(),
        briefing_time: briefingTime,
        briefing_tone: briefingTone,
        wake_briefing_enabled: wakeEnabled,
      },
    });
  };

  const handleInspectExplain = async () => {
    try {
      const res = await fetch(getApi('/api/hybrid/explain'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision_type: 'profile_evolution' }),
      });
      if (res.ok) {
        const data = await res.json();
        setTrace(data?.trace || data);
      }
    } catch {
      /* noop */
    }
  };

  return (
    <div className="flex-1 overflow-y-auto min-h-0 px-3 sm:px-6 md:px-8 py-5 pb-24 md:pb-8">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header of Dedicated Personal Space */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="h-10 w-10 rounded-2xl border border-[#ECE9E2] flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
            >
              <User className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
                  {currentAccountName
                    ? `${L('Spazio di', 'Space of')} ${currentAccountName}`
                    : L('Spazio Personale', 'My Space')}
                </h1>
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-[#ECE9E2]"
                  style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
                >
                  {manifest.display_role_summary || manifest.archetype}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                {L(
                  'Il centro dedicato a te: briefing giornaliero, energia, abitudini, diario e profilo adattivo.',
                  'Your dedicated personal hub: daily briefing, energy, habits, journal, and adaptive profile.',
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenAccountModal && (
              <button type="button" className={BTN_SOFT} onClick={onOpenAccountModal}>
                <UserCog className="h-3.5 w-3.5" />
                {L('Account locale', 'Local account')}
              </button>
            )}
            <button type="button" className={BTN_SOFT} disabled={loading} onClick={() => void onRefresh()}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Clean 3-tab Segmented Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-[#F3F1EA] p-0.5 border border-[#ECE9E2]">
            {(
              [
                { id: 'today', label: L('Oggi & Sintesi', 'Today & Insights') },
                { id: 'identity', label: L('Chi Sono & Ruoli', 'Identity & Roles') },
                { id: 'engine', label: L('Motore Ibrido', 'Hybrid Engine') },
              ] as const
            ).map(tabItem => (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setSection(tabItem.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  section === tabItem.id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {tabItem.label}
              </button>
            ))}
          </div>

          {onOpenTab && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" className={BTN_SOFT} onClick={() => onOpenTab('journal')}>
                <BookOpen className="h-3.5 w-3.5" /> {L('Diario & Idee', 'Journal & Ideas')}
              </button>
              <button type="button" className={BTN_SOFT} onClick={() => onOpenTab('calendar')}>
                <Calendar className="h-3.5 w-3.5" /> {L('Calendario', 'Calendar')}
              </button>
              <button type="button" className={BTN_SOFT} onClick={() => onOpenTab('wardrobe')}>
                <Shirt className="h-3.5 w-3.5" /> {L('Guardaroba', 'Wardrobe')}
              </button>
              <button type="button" className={BTN_SOFT} onClick={() => onOpenTab('health')}>
                <HeartPulse className="h-3.5 w-3.5" /> {L('Salute', 'Health')}
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">{error}</div>
        )}

        {/* TAB 1: TODAY & INSIGHTS */}
        {section === 'today' && (
          <div className="space-y-4">
            {briefing ? (
              <BriefingBanner
                briefing={briefing}
                getApi={getApi}
                onOpenTab={onOpenTab}
                onBriefingUpdated={onBriefingUpdated}
              />
            ) : (
              <div className={CARD}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900">{L('Briefing Mattutino', 'Morning Briefing')}</h2>
                    <p className="text-xs text-zinc-500">
                      {L(
                        'Genera la sintesi di oggi con meteo, outfit dal guardaroba, impegni ed energia.',
                        'Generate today’s synthesis with weather, wardrobe outfit, agenda, and energy.',
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={BTN_DARK}
                    onClick={async () => {
                      const r = await fetch(getApi('/api/briefing/generate?force=true'), {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ force: true }),
                      });
                      if (r.ok) {
                        const d = await r.json().catch(() => null);
                        onBriefingUpdated?.(d?.briefing || d);
                      }
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {L('Genera Briefing', 'Generate Briefing')}
                  </button>
                </div>
              </div>
            )}

            <AdaptiveInsightCards
              manifest={manifest}
              insights={insights || null}
              getApi={getApi}
              onOpenTab={tab => onOpenTab?.(tab)}
            />
          </div>
        )}

        {/* TAB 2: IDENTITY, ROLES & PREFERENCES */}
        {section === 'identity' && (
          <div className="space-y-4">
            <div className={CARD}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-900">{L('Scegli il tuo Stile / Archetipo', 'Choose your Archetype')}</h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-[#F3F1EA] text-zinc-700 border border-[#ECE9E2]">
                  {L('Attivo:', 'Active:')} {manifest.archetype}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {PRESETS.map(p => {
                  const active = manifest.archetype === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={saving}
                      onClick={() => void onApplyPreset(p.id, false)}
                      className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
                        active
                          ? 'border-[var(--ol-accent)] bg-[#F3F1EA]'
                          : 'border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm text-zinc-900">{L(p.labelIt, p.labelEn)}</span>
                        {active && <Check className="h-4 w-4" style={{ color: 'var(--ol-accent)' }} />}
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1">{L(p.descIt, p.descEn)}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={CARD}>
              <div>
                <h2 className="text-sm font-semibold text-zinc-900">{L('Ruoli, Mestieri & Passioni su misura', 'Custom Roles, Crafts & Passions')}</h2>
                <p className="text-xs text-zinc-500">
                  {L(
                    'Esempio: "Trail Runner", "Chitarrista Jazz", "Fondatore Startup" — Omniko adatta priorità, cadenza e suggerimenti a ciò che fai.',
                    'Example: "Trail Runner", "Jazz Guitarist", "Startup Founder" — Omniko adapts priorities, cadence, and suggestions to your life.',
                  )}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                <input
                  className={`${INPUT} sm:col-span-2`}
                  placeholder={L('Etichetta ruolo (es. Chitarrista Jazz)', 'Role label (e.g. Jazz Guitarist)')}
                  value={roleLabel}
                  onChange={e => setRoleLabel(e.target.value)}
                />
                <select className={INPUT} value={roleCategory} onChange={e => setRoleCategory(e.target.value)}>
                  <option value="fitness">Fitness / Sport</option>
                  <option value="music">Music / Art</option>
                  <option value="work">Work / Founder</option>
                  <option value="study">Study / Research</option>
                  <option value="craft">Craft / Hobby</option>
                </select>
                <input
                  className={INPUT}
                  type="number"
                  min={1}
                  max={14}
                  value={roleCadence}
                  onChange={e => setRoleCadence(e.target.value)}
                  title={L('Sessioni target/settimana', 'Target sessions/week')}
                />
                <button type="button" className={`${BTN_SOFT} justify-center`} onClick={handleAddRole} disabled={!roleLabel.trim()}>
                  <Plus className="h-3.5 w-3.5" /> {L('Aggiungi ruolo', 'Add role')}
                </button>
              </div>
              <input
                className={INPUT}
                placeholder={L('Parole chiave (es. chitarra, prove, jazz)', 'Keywords (e.g. guitar, rehearsal, jazz)')}
                value={roleKeywords}
                onChange={e => setRoleKeywords(e.target.value)}
              />

              {roles.length > 0 && (
                <div className="space-y-2">
                  {roles.map(r => (
                    <div key={r.id} className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-zinc-900">{r.label}</span>{' '}
                        <span className="text-zinc-500">
                          ({r.category} · {r.cadence_target_per_week}×/wk)
                        </span>
                        {r.keywords?.length > 0 && (
                          <span className="ml-2 text-zinc-400">[{r.keywords.join(', ')}]</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setRoles(prev => prev.filter(x => x.id !== r.id))}
                        className="p-1 text-zinc-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-[#ECE9E2] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <label className="text-xs text-zinc-600 space-y-1">
                  <span>{L('Città (meteo locale)', 'City (local weather)')}</span>
                  <input className={INPUT} value={city} onChange={e => setCity(e.target.value)} placeholder="Milan / Rome..." />
                </label>
                <label className="text-xs text-zinc-600 space-y-1">
                  <span>{L('Orario Briefing', 'Briefing Time')}</span>
                  <input className={INPUT} type="time" value={briefingTime} onChange={e => setBriefingTime(e.target.value)} />
                </label>
                <label className="text-xs text-zinc-600 space-y-1">
                  <span>{L('Tono Briefing', 'Briefing Tone')}</span>
                  <select className={INPUT} value={briefingTone} onChange={e => setBriefingTone(e.target.value)}>
                    <option value="neutral_warm">{L('Neutro Caldo', 'Warm Neutral')}</option>
                    <option value="coach_energetic">{L('Coach Energico', 'Energetic Coach')}</option>
                    <option value="creative_warm">{L('Creativo Caldo', 'Warm Creative')}</option>
                    <option value="executive_crisp">{L('Executive Sintetico', 'Crisp Executive')}</option>
                    <option value="mentor_clear">{L('Mentore Chiaro', 'Clear Mentor')}</option>
                  </select>
                </label>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-zinc-800 cursor-pointer">
                    <input type="checkbox" checked={wakeEnabled} onChange={e => setWakeEnabled(e.target.checked)} className="accent-emerald-600" />
                    <span>{L('Briefing al risveglio', 'Wake-check briefing')}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-zinc-900 cursor-pointer">
                    <input type="checkbox" checked={localOnly} onChange={e => setLocalOnly(e.target.checked)} className="accent-emerald-600" />
                    <Lock className="h-3.5 w-3.5 text-emerald-600" />
                    <span>{L('Local-Only Strict (zero cloud)', 'Local-Only Strict (zero egress)')}</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end">
                <button type="button" className={BTN_DARK} disabled={saving} onClick={() => void handleSaveCustom()}>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {saving ? L('Salvataggio...', 'Saving...') : L('Salva preferenze', 'Save preferences')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: HYBRID ENGINE & TRANSPARENCY */}
        {section === 'engine' && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <button type="button" className={BTN_SOFT} disabled={saving} onClick={() => void onEvolveWeights(false)}>
                <Activity className="h-3.5 w-3.5" /> {L('Evolvi pesi dai segnali recenti', 'Evolve weights from recent signals')}
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className={CARD}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-1.5">
                    <Sliders className="h-4 w-4" style={{ color: 'var(--ol-accent)' }} />
                    {L('Priorità UI & Pesi Attivi', 'UI Priority & Active Weights')}
                  </h2>
                  <span className="text-[11px] font-mono text-zinc-500">{manifest.display_role_summary}</span>
                </div>
                <div className="space-y-2 text-xs">
                  <div>
                    <span className="font-semibold text-zinc-700">{L('Ordine Moduli:', 'Module Priority:')} </span>
                    <span className="font-mono text-zinc-600">{manifest.module_priority.join(' → ')}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {Object.entries(manifest.signal_weights || {}).map(([k, v]) => (
                      <div key={k} className="rounded-lg bg-[#FBFAF7] border border-[#ECE9E2] px-2.5 py-1.5 flex justify-between font-mono text-[11px]">
                        <span className="text-zinc-600">{k}</span>
                        <span className="font-semibold text-zinc-900">{Number(v).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className={CARD}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-1.5">
                    <Eye className="h-4 w-4 text-indigo-500" />
                    {L('Trasparenza Decisionale', 'Decision Trace')}
                  </h2>
                  <button type="button" className={BTN_SOFT} onClick={() => void handleInspectExplain()}>
                    <Sparkles className="h-3.5 w-3.5" /> {L('Ispeziona Trace', 'Inspect Trace')}
                  </button>
                </div>
                {trace && (
                  <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-3 text-[11px] font-mono space-y-1">
                    <div>mode: {trace.engine_mode} · {Math.round(trace.latency_ms)}ms · AI: {trace.ai_augmented ? 'yes' : 'no'}</div>
                    {(trace.deterministic_factors || []).slice(0, 4).map((f, i) => (
                      <div key={i} className="text-zinc-600">• {f.name}: {f.detail || f.value}</div>
                    ))}
                  </div>
                )}
                {signalHistory.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    {L('Nessuna evoluzione automatica registrata ancora.', 'No automatic weight evolution logged yet.')}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {signalHistory.slice(0, 8).map(h => (
                      <div key={h.id} className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-1.5 text-[11px] flex items-center justify-between gap-2">
                        <span className="truncate text-zinc-700">{h.signal_type}: {h.reason}</span>
                        <span className="font-mono text-zinc-900 shrink-0">
                          {h.delta >= 0 ? `+${h.delta.toFixed(2)}` : h.delta.toFixed(2)} → {h.new_weight.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
