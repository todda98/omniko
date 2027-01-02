import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { registerBackHandler } from '../lib/backNavigation';
import { useI18n } from '../lib/i18n';
import {
  formatPriorityLevel,
  formatSignalHistoryPlain,
  signalWeightsToSliders,
  slidersToSignalWeights,
  type PrioritySliderValues,
} from '../lib/mySpaceCockpit';
import type {
  AdaptiveProfile,
  AdaptiveRole,
  AdaptiveUiManifest,
  SignalHistoryItem,
} from '../types';

interface MySpaceCustomizeDrawerProps {
  open: boolean;
  initialFocusSection?: 'profile' | 'habits' | 'privacy';
  profile: AdaptiveProfile | null;
  manifest: AdaptiveUiManifest;
  signalHistory: SignalHistoryItem[];
  saving: boolean;
  onClose: () => void;
  onApplyPreset: (presetId: string, merge?: boolean) => Promise<any>;
  onUpdateProfile: (patch: Partial<AdaptiveProfile>) => Promise<any>;
  onEvolveWeights: (dryRun?: boolean) => Promise<any>;
}

const FOCUS_PROFILES = [
  {
    id: 'balanced',
    labelEn: 'Balanced',
    labelIt: 'Bilanciato',
    descEn: 'Well-rounded daily plan, outfit & habits',
    descIt: 'Equilibrio tra agenda, outfit e abitudini',
  },
  {
    id: 'entrepreneur',
    labelEn: 'Entrepreneur',
    labelIt: 'Imprenditore',
    descEn: 'Focus protection, meeting prep & relationships',
    descIt: 'Protezione focus, impegni e relazioni',
  },
  {
    id: 'athlete',
    labelEn: 'Athlete',
    labelIt: 'Atleta',
    descEn: 'Recovery, training load & activewear',
    descIt: 'Recupero, carico fisico e abbigliamento tecnico',
  },
  {
    id: 'musician',
    labelEn: 'Musician',
    labelIt: 'Musicista',
    descEn: 'Practice rhythm, rehearsals & creative energy',
    descIt: 'Ritmo pratica, prove ed energia creativa',
  },
  {
    id: 'student',
    labelEn: 'Student',
    labelIt: 'Studente',
    descEn: 'Study sessions, focus blocks & exam prep',
    descIt: 'Sessioni studio, focus e preparazione esami',
  },
  {
    id: 'creative',
    labelEn: 'Creative',
    labelIt: 'Creativo',
    descEn: 'Inspiration, studio cadence & reflection',
    descIt: 'Ispirazione, ritmo creativo e riflessioni',
  },
];

const INPUT_CLS =
  'w-full rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]';

function DrawerBody({
  initialFocusSection,
  profile,
  manifest,
  signalHistory,
  saving,
  onClose,
  onApplyPreset,
  onUpdateProfile,
  onEvolveWeights,
}: Omit<MySpaceCustomizeDrawerProps, 'open'>) {
  const { L, lang } = useI18n();
  const cLang = lang === 'it' ? 'it' : 'en';

  const [roles, setRoles] = useState<AdaptiveRole[]>(() =>
    Array.isArray(profile?.roles) ? profile.roles : [],
  );
  const [localOnly, setLocalOnly] = useState<boolean>(() => Boolean(profile?.local_only));
  const [city, setCity] = useState<string>(() => profile?.preferences?.city || '');
  const [briefingTime, setBriefingTime] = useState<string>(
    () => profile?.preferences?.briefing_time || '07:30',
  );
  const [briefingTone, setBriefingTone] = useState<string>(
    () => profile?.preferences?.briefing_tone || manifest.briefing_tone || 'neutral_warm',
  );
  const [wakeEnabled, setWakeEnabled] = useState<boolean>(
    () => profile?.preferences?.wake_briefing_enabled ?? true,
  );
  const [sliders, setSliders] = useState<PrioritySliderValues>(() =>
    signalWeightsToSliders(profile?.signal_weights || manifest.signal_weights),
  );

  // New routine draft
  const [roleLabel, setRoleLabel] = useState('');
  const [roleCategory, setRoleCategory] = useState('craft');
  const [roleCadence, setRoleCadence] = useState('4');
  const [roleKeywords, setRoleKeywords] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const handleAddRole = () => {
    const clean = roleLabel.trim();
    if (!clean) return;
    const nextRole: AdaptiveRole = {
      id: `role-${Date.now().toString(36)}`,
      label: clean,
      category: roleCategory,
      priority_weight: 1.0,
      cadence_target_per_week: Math.max(1, Math.min(14, Number(roleCadence) || 3)),
      keywords: roleKeywords
        .split(',')
        .map(s => s.trim())
        .filter(Boolean),
    };
    setRoles(prev => [...prev, nextRole]);
    setRoleLabel('');
    setRoleKeywords('');
    setSavedNotice(false);
  };

  const handleToggleLocalOnly = async (nextVal: boolean) => {
    setLocalOnly(nextVal);
    setSavedNotice(false);
    await onUpdateProfile({ local_only: nextVal });
  };

  const handleSavePreferences = async () => {
    const nextWeights = slidersToSignalWeights(sliders, profile?.signal_weights || manifest.signal_weights);
    const res = await onUpdateProfile({
      local_only: localOnly,
      roles,
      signal_weights: nextWeights,
      preferences: {
        ...(profile?.preferences || {}),
        city: city.trim(),
        briefing_time: briefingTime,
        briefing_tone: briefingTone,
        wake_briefing_enabled: wakeEnabled,
      },
    });
    if (res) {
      setSavedNotice(true);
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Drawer Header */}
      <div className="px-5 py-4 border-b border-[#ECE9E2] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="h-8 w-8 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
          >
            <Sliders className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-900 truncate">
              {L('Personalizza Spazio & Privacy', 'Customize Space & Privacy')}
            </h2>
            <p className="text-[11px] text-zinc-500 truncate">
              {L('Profilo di vita, obiettivi, briefing e dati locali', 'Focus profile, habits, briefing & local privacy')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-full text-zinc-500 hover:bg-[#F3F1EA] hover:text-zinc-900 transition-colors cursor-pointer"
          aria-label={L('Chiudi pannello', 'Close drawer')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {/* 1. Local-Only Strict Privacy Card */}
        <section
          className="rounded-2xl p-3.5 border transition-colors"
          style={
            localOnly
              ? { backgroundColor: 'var(--ol-mint)', borderColor: 'transparent' }
              : { backgroundColor: 'var(--ol-bg)', borderColor: 'var(--ol-border)' }
          }
        >
          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <div className="flex items-start gap-2.5 min-w-0">
              <Lock
                className="h-4 w-4 mt-0.5 shrink-0"
                style={{ color: localOnly ? 'var(--ol-accent)' : 'var(--ol-text-muted)' }}
              />
              <div className="min-w-0">
                <div
                  className="text-xs font-semibold"
                  style={{ color: localOnly ? 'var(--ol-accent)' : 'var(--ol-text)' }}
                >
                  {localOnly
                    ? L('Modalità Local-Only Strict Attiva', 'Local-Only Strict Active')
                    : L('Modalità Privacy Local-Only Strict', 'Local-Only Strict Privacy')}
                </div>
                <p className="text-[11px] text-zinc-600 mt-0.5 leading-relaxed">
                  {L(
                    'Zero invio dati al cloud. Meteo esterno non in cache, Google Sync e AI esterne vengono bloccati; tutto resta su questo dispositivo.',
                    'Zero cloud egress. Uncached external weather, Google Sync, and external AI calls stay blocked; everything remains on this device.',
                  )}
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={localOnly}
              disabled={saving}
              onChange={e => void handleToggleLocalOnly(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-emerald-600 cursor-pointer shrink-0"
            />
          </label>
        </section>

        {/* 2. Focus Profile Selector */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-zinc-900">
                {L('Profilo di Vita', 'Focus Profile')}
              </h3>
              <p className="text-[11px] text-zinc-500">
                {L(
                  'Scegli un profilo di partenza per mettere in evidenza gli strumenti che usi di più.',
                  'Pick a starting profile so Omniko highlights the tools you use most.',
                )}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {FOCUS_PROFILES.map(preset => {
              const active = manifest.archetype === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setSavedNotice(false);
                    void onApplyPreset(preset.id, false);
                  }}
                  className="text-left rounded-xl border p-2.5 transition-all cursor-pointer disabled:opacity-50"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--ol-mint)',
                          borderColor: 'var(--ol-accent)',
                        }
                      : {
                          backgroundColor: 'var(--ol-bg)',
                          borderColor: 'var(--ol-border)',
                        }
                  }
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="text-xs font-semibold truncate"
                      style={{ color: active ? 'var(--ol-accent)' : 'var(--ol-text)' }}
                    >
                      {L(preset.labelIt, preset.labelEn)}
                    </span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--ol-accent)' }} />}
                  </div>
                  <p className="text-[10.5px] text-zinc-500 mt-0.5 leading-snug">
                    {L(preset.descIt, preset.descEn)}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. My Routines & Weekly Goals */}
        <section
          className={`space-y-2.5 pt-2 border-t border-[#ECE9E2] ${
            initialFocusSection === 'habits' ? 'ring-1 ring-[var(--ol-accent)] rounded-2xl p-3 -mx-1' : ''
          }`}
        >
          <div>
            <h3 className="text-xs font-semibold text-zinc-900">
              {L('Le Mie Routine & Passioni', 'My Routines & Goals')}
            </h3>
            <p className="text-[11px] text-zinc-500">
              {L(
                'Aggiungi gli obiettivi settimanali che vuoi monitorare nella plancia.',
                'Add the weekly habits or passions you want to track in your cockpit.',
              )}
            </p>
          </div>

          {roles.length > 0 && (
            <div className="space-y-1.5">
              {roles.map(r => (
                <div
                  key={r.id}
                  className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-zinc-900 truncate">{r.label}</div>
                    <div className="text-[11px] text-zinc-500 truncate">
                      {r.cadence_target_per_week}× / {L('settimana', 'week')}
                      {r.keywords?.length > 0 ? ` · ${r.keywords.join(', ')}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRoles(prev => prev.filter(x => x.id !== r.id));
                      setSavedNotice(false);
                    }}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-[#F3F1EA] cursor-pointer"
                    aria-label={L('Rimuovi obiettivo', 'Remove goal')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-3 space-y-2">
            <input
              className={INPUT_CLS}
              placeholder={L('Nome routine (es. Pratica Chitarra, Corsa...)', 'Habit name (e.g. Guitar Practice, Running...)')}
              value={roleLabel}
              onChange={e => setRoleLabel(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                className={INPUT_CLS}
                value={roleCategory}
                onChange={e => setRoleCategory(e.target.value)}
              >
                <option value="work">{L('Lavoro / Focus', 'Work / Focus')}</option>
                <option value="fitness">{L('Sport / Benessere', 'Fitness / Sport')}</option>
                <option value="music">{L('Musica / Arte', 'Music / Art')}</option>
                <option value="study">{L('Studio / Ricerca', 'Study / Research')}</option>
                <option value="craft">{L('Passione / Hobby', 'Hobby / Craft')}</option>
              </select>
              <input
                className={INPUT_CLS}
                type="number"
                min={1}
                max={14}
                value={roleCadence}
                onChange={e => setRoleCadence(e.target.value)}
                title={L('Sessioni a settimana', 'Sessions per week')}
                aria-label={L('Sessioni a settimana', 'Sessions per week')}
              />
            </div>
            <div className="flex gap-2">
              <input
                className={INPUT_CLS}
                placeholder={L('Parole chiave (es. chitarra, prove)', 'Keywords (e.g. guitar, practice)')}
                value={roleKeywords}
                onChange={e => setRoleKeywords(e.target.value)}
              />
              <button
                type="button"
                disabled={!roleLabel.trim()}
                onClick={handleAddRole}
                className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold bg-[#F3F1EA] text-zinc-800 hover:bg-[#ECE9E2] border border-[#ECE9E2] cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                {L('Aggiungi', 'Add')}
              </button>
            </div>
          </div>
        </section>

        {/* 4. Daily Briefing & Location */}
        <section className="space-y-2.5 pt-2 border-t border-[#ECE9E2]">
          <h3 className="text-xs font-semibold text-zinc-900">
            {L('Briefing Mattutino & Meteo', 'Morning Briefing & Weather')}
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="text-[11px] text-zinc-600 space-y-1">
              <span>{L('Città (meteo locale)', 'City (local weather)')}</span>
              <input
                className={INPUT_CLS}
                value={city}
                onChange={e => {
                  setCity(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder="Milan / Rome..."
              />
            </label>
            <label className="text-[11px] text-zinc-600 space-y-1">
              <span>{L('Orario Briefing', 'Briefing Time')}</span>
              <input
                className={INPUT_CLS}
                type="time"
                value={briefingTime}
                onChange={e => {
                  setBriefingTime(e.target.value);
                  setSavedNotice(false);
                }}
              />
            </label>
          </div>

          <label className="block text-[11px] text-zinc-600 space-y-1">
            <span>{L('Stile del Briefing', 'Briefing Tone')}</span>
            <select
              className={INPUT_CLS}
              value={briefingTone}
              onChange={e => {
                setBriefingTone(e.target.value);
                setSavedNotice(false);
              }}
            >
              <option value="neutral_warm">{L('Equilibrato e caldo', 'Warm & Balanced')}</option>
              <option value="executive_crisp">{L('Sintetico e diretto', 'Crisp & Direct')}</option>
              <option value="coach_energetic">{L('Energico (stile Coach)', 'Energetic Coach')}</option>
              <option value="creative_warm">{L('Creativo e calmo', 'Warm & Creative')}</option>
              <option value="mentor_clear">{L('Chiaro e strutturato', 'Clear Mentor')}</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer pt-0.5">
            <input
              type="checkbox"
              checked={wakeEnabled}
              onChange={e => {
                setWakeEnabled(e.target.checked);
                setSavedNotice(false);
              }}
              className="accent-emerald-600"
            />
            <span>{L('Prepara automaticamente il briefing al mattino', 'Prepare briefing automatically each morning')}</span>
          </label>
        </section>

        {/* 5. Personalization Priorities (Human-friendly sliders replacing raw weights) */}
        <section className="space-y-3 pt-2 border-t border-[#ECE9E2]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-zinc-900">
                {L('Cosa mettere in primo piano', 'What Omniko Prioritizes')}
              </h3>
              <p className="text-[11px] text-zinc-500">
                {L('Regola il peso dei consigli quotidiani.', 'Tune how daily tips weigh your signals.')}
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void onEvolveWeights(false)}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium bg-[#F3F1EA] text-zinc-700 hover:bg-[#ECE9E2] border border-[#ECE9E2] cursor-pointer disabled:opacity-50 shrink-0"
              title={L('Adatta automaticamente dal tuo ritmo degli ultimi 14 giorni', 'Auto-tune from your last 14 days')}
            >
              <Sparkles className="h-3 w-3" />
              {L('Auto-adatta', 'Auto-tune')}
            </button>
          </div>

          <div className="space-y-2.5">
            {(
              [
                {
                  key: 'sleepRecovery',
                  label: L('Sonno & Recupero', 'Sleep & Recovery'),
                },
                {
                  key: 'scheduleLoad',
                  label: L('Carico Agenda & Riunioni', 'Schedule Load'),
                },
                {
                  key: 'weeklyHabits',
                  label: L('Abitudini & Obiettivi', 'Weekly Habits'),
                },
                {
                  key: 'prepAndGifts',
                  label: L('Preparativi, Outfit & Ricorrenze', 'Prep, Outfit & Birthdays'),
                },
              ] as const
            ).map(item => (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-800">{item.label}</span>
                  <span
                    className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
                    style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
                  >
                    {formatPriorityLevel(sliders[item.key], cLang)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.7}
                  step={0.1}
                  value={sliders[item.key]}
                  onChange={e => {
                    const next = Number(e.target.value);
                    setSliders(prev => ({ ...prev, [item.key]: next }));
                    setSavedNotice(false);
                  }}
                  className="w-full accent-[var(--ol-primary)] cursor-pointer"
                />
              </div>
            ))}
          </div>

          {/* Recent Adaptations & Collapsible Technical Details */}
          {signalHistory.length > 0 && (
            <details className="group rounded-xl border border-[#ECE9E2] bg-[#FBFAF7]">
              <summary className="px-3 py-2 text-[11px] font-medium text-zinc-600 cursor-pointer flex items-center justify-between list-none select-none">
                <span>
                  {L('Adattamenti recenti', 'Recent adaptations')} ({signalHistory.length})
                </span>
                <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
              </summary>
              <div className="px-3 pb-2.5 pt-1 border-t border-[#ECE9E2] space-y-1 max-h-36 overflow-y-auto">
                {signalHistory.slice(0, 6).map(h => (
                  <div key={h.id} className="text-[11px] text-zinc-600 flex items-center justify-between gap-2">
                    <span className="truncate">{formatSignalHistoryPlain(h, cLang)}</span>
                    <span className="text-[10px] text-zinc-400 shrink-0">{h.date}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      </div>

      {/* Sticky Footer */}
      <div className="px-5 py-3.5 border-t border-[#ECE9E2] bg-white flex items-center justify-between gap-3 shrink-0">
        <div className="text-[11px] text-zinc-500 min-w-0 truncate">
          {savedNotice ? (
            <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--ol-accent)' }}>
              <Check className="h-3.5 w-3.5" />
              {L('Preferenze salvate', 'Preferences saved')}
            </span>
          ) : (
            <span>
              {city.trim() ? `${city.trim()} · ${briefingTime}` : `${L('Briefing', 'Briefing')} · ${briefingTime}`}
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSavePreferences()}
          className="ol-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
        >
          {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          {saving ? L('Salvataggio...', 'Saving...') : L('Salva preferenze', 'Save preferences')}
        </button>
      </div>
    </div>
  );
}

export function MySpaceCustomizeDrawer({
  open,
  initialFocusSection = 'profile',
  profile,
  manifest,
  signalHistory,
  saving,
  onClose,
  onApplyPreset,
  onUpdateProfile,
  onEvolveWeights,
}: MySpaceCustomizeDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const unregister = registerBackHandler(60, () => {
      onClose();
      return true;
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const bodyKey = `${profile?.updated_at || 'init'}-${manifest.archetype}-${profile?.roles?.length ?? 0}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex justify-end"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Customize Space & Privacy"
    >
      <aside
        className="w-full max-w-md h-full bg-white border-l border-[#ECE9E2] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <DrawerBody
          key={bodyKey}
          initialFocusSection={initialFocusSection}
          profile={profile}
          manifest={manifest}
          signalHistory={signalHistory}
          saving={saving}
          onClose={onClose}
          onApplyPreset={onApplyPreset}
          onUpdateProfile={onUpdateProfile}
          onEvolveWeights={onEvolveWeights}
        />
      </aside>
    </div>
  );
}
