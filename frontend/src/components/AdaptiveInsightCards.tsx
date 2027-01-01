import { useState } from 'react';
import {
  BatteryCharging,
  CalendarCheck2,
  ChevronRight,
  Eye,
  Flame,
  Gift,
  Info,
  X,
} from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type {
  AdaptiveUiManifest,
  AppTab,
  CraftCadenceItem,
  DecisionTrace,
  GiftMemoryLink,
  HybridInsightsResponse,
  PrepCascadeStep,
} from '../types';

interface AdaptiveInsightCardsProps {
  manifest: AdaptiveUiManifest;
  insights: HybridInsightsResponse | null;
  getApi: ApiUrlResolver;
  onOpenTab: (tab: AppTab) => void;
}

const CARD = 'bg-white border border-[#E7E3DA] rounded-2xl p-4 space-y-3';

export function AdaptiveInsightCards({
  manifest,
  insights,
  getApi,
  onOpenTab,
}: AdaptiveInsightCardsProps) {
  const { L, lang } = useI18n();
  const [explainTitle, setExplainTitle] = useState<string | null>(null);
  const [explainTrace, setExplainTrace] = useState<DecisionTrace | null>(null);
  const [explainLoading, setExplainLoading] = useState(false);

  const openExplain = async (decisionType: string, title: string, localTrace?: DecisionTrace) => {
    setExplainTitle(title);
    setExplainTrace(localTrace || insights?.trace || null);
    setExplainLoading(true);
    try {
      const res = await fetch(getApi('/api/hybrid/explain'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision_type: decisionType }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.trace) setExplainTrace(data.trace);
        else if (data?.deterministic_factors) setExplainTrace(data as DecisionTrace);
      }
    } catch {
      /* keep local trace */
    } finally {
      setExplainLoading(false);
    }
  };

  const energy = insights?.energy_budget;
  const rawCascades = insights?.prep_cascades;
  const cascades: PrepCascadeStep[] = Array.isArray(rawCascades)
    ? rawCascades
    : Array.isArray(rawCascades?.cascades)
      ? rawCascades.cascades
      : [];
  const rawCadence = insights?.craft_cadence;
  const cadence: CraftCadenceItem[] = Array.isArray(rawCadence)
    ? rawCadence
    : Array.isArray(rawCadence?.roles)
      ? rawCadence.roles
      : [];
  const rawGifts = insights?.gift_links;
  const gifts: GiftMemoryLink[] = Array.isArray(rawGifts)
    ? rawGifts
    : Array.isArray(rawGifts?.links)
      ? rawGifts.links
      : [];

  const craftLabel =
    lang === 'en'
      ? manifest.terminology?.craft_noun_en || 'Craft'
      : manifest.terminology?.craft_noun_it || 'Attività';

  const cardOrder = Array.isArray(manifest.dashboard_cards) && manifest.dashboard_cards.length > 0
    ? manifest.dashboard_cards
    : ['energy_budgeter', 'prep_cascades', 'craft_cadence', 'gift_linker'];

  const renderCard = (cardId: string) => {
    if (cardId === 'energy_budgeter') {
      return (
        <div key={cardId} className={CARD}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-8 w-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <BatteryCharging className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  {L('Budget Energia & Cognitivo', 'Energy & Cognitive Budgeter')}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {L('Bilancio recupero vs impegni', 'Recovery vs schedule load')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void openExplain('energy', L('Budget Energia', 'Energy Budget'), energy?.trace)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
              title={L('Spiega decisione', 'Explain decision')}
            >
              <Info className="h-4 w-4" />
            </button>
          </div>

          {energy ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-2">
                  <div className="text-[10px] text-zinc-500">{L('Fisico', 'Physical')}</div>
                  <div className="text-base font-semibold text-zinc-900 tabular-nums">
                    {Math.round(energy.physical_budget)}%
                  </div>
                </div>
                <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-2">
                  <div className="text-[10px] text-zinc-500">{L('Cognitivo', 'Cognitive')}</div>
                  <div className="text-base font-semibold text-zinc-900 tabular-nums">
                    {Math.round(energy.cognitive_budget)}%
                  </div>
                </div>
                <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-2">
                  <div className="text-[10px] text-zinc-500">{L('Creativo', 'Creative')}</div>
                  <div className="text-base font-semibold text-zinc-900 tabular-nums">
                    {Math.round(energy.creative_budget)}%
                  </div>
                </div>
              </div>
              {Array.isArray(energy.overload_warnings) && energy.overload_warnings.length > 0 && (() => {
                const w = energy.overload_warnings[0];
                const msg =
                  typeof w === 'string'
                    ? w
                    : lang === 'en'
                      ? (w.message_en || w.message_it || '')
                      : (w.message_it || w.message_en || '');
                if (!msg) return null;
                return (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                    {msg}
                  </div>
                );
              })()}
            </div>
          ) : (
            <p className="text-xs text-zinc-500">
              {L(
                'Registra segnali o eventi per calcolare il budget giornaliero.',
                'Log signals or calendar events to compute your daily energy budget.',
              )}
            </p>
          )}
        </div>
      );
    }

    if (cardId === 'prep_cascades') {
      return (
        <div key={cardId} className={CARD}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-8 w-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                <CalendarCheck2 className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  {L('Cascate di Preparazione', 'Preparation Cascades')}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {L('Anticipo 72h su outfit, casa e agenda', '72h lookahead across outfit, pantry & agenda')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void openExplain('cascade', L('Cascate di Preparazione', 'Preparation Cascades'))}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
              title={L('Spiega decisione', 'Explain decision')}
            >
              <Info className="h-4 w-4" />
            </button>
          </div>

          {cascades.length === 0 ? (
            <div className="text-xs text-zinc-500 py-2">
              {L('Nessuna preparazione urgente nelle prossime 72 ore.', 'All clear — no urgent prep steps in the next 72 hours.')}
            </div>
          ) : (
            <div className="space-y-2">
              {cascades.slice(0, 3).map((step, idx) => {
                const stepTitle =
                  lang === 'en'
                    ? (step.title_en || step.title || step.source_event || step.kind)
                    : (step.title_it || step.title || step.title_en || step.source_event || step.kind);
                const stepDetail =
                  (lang === 'en' ? step.detail_en : step.detail_it) ||
                  step.detail ||
                  (Array.isArray(step.items) && step.items.length > 0 ? step.items.join(', ') : step.source_event || '');
                return (
                  <button
                    key={step.id || idx}
                    type="button"
                    onClick={() => {
                      const target = step.action_tab;
                      if (target === 'wardrobe' || target === 'calendar' || target === 'pantry' || target === 'journal') {
                        onOpenTab(target);
                      }
                    }}
                    className="w-full text-left rounded-xl bg-[#FBFAF7] hover:bg-[#F3F1EA] border border-[#ECE9E2] px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900 truncate">{stepTitle}</div>
                      {stepDetail && <div className="text-[11px] text-zinc-500 truncate">{stepDetail}</div>}
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (cardId === 'craft_cadence') {
      return (
        <div key={cardId} className={CARD}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                <Flame className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  {L(`Cadenza ${craftLabel} & Passioni`, `${craftLabel} & Passion Cadence`)}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {L('Momentum settimanale dei tuoi ruoli attivi', 'Weekly momentum across your active roles')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab('profile')}
              className="text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer"
            >
              {L('Ruoli', 'Roles')}
            </button>
          </div>

          {cadence.length === 0 ? (
            <button
              type="button"
              onClick={() => onOpenTab('profile')}
              className="w-full text-left rounded-xl border border-dashed border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2.5 text-xs text-zinc-600 hover:bg-[#F3F1EA] cursor-pointer"
            >
              {L(
                'Configura i tuoi ruoli o hobby in Profilo Adattivo per tracciare la cadenza.',
                'Configure your roles or crafts in Adaptive Profile to track weekly cadence.',
              )}
            </button>
          ) : (
            <div className="space-y-2">
              {cadence.slice(0, 3).map((c, idx) => (
                <div key={c.role_id || c.id || idx} className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-900 truncate">{c.label}</span>
                    <span className="text-[11px] font-mono text-zinc-600">
                      {c.sessions_last_7d}/{c.target_per_week} · {Math.round(c.momentum_score)}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#ECE9E2] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-indigo-500"
                      style={{ width: `${Math.min(100, Math.max(4, c.momentum_score))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (cardId === 'gift_linker') {
      return (
        <div key={cardId} className={CARD}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-8 w-8 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center">
                <Gift className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  {L('Serendipity Regali & Memoria', 'Serendipity Gift-Memory Linker')}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {L('Ricorrenze collegate alla memoria locale', 'Upcoming occasions linked to local memory')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void openExplain('gift', L('Gift-Memory Linker', 'Gift-Memory Linker'))}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
              title={L('Spiega decisione', 'Explain decision')}
            >
              <Info className="h-4 w-4" />
            </button>
          </div>

          {gifts.length === 0 ? (
            <button
              type="button"
              onClick={() => onOpenTab('calendar')}
              className="w-full text-left rounded-xl border border-dashed border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2.5 text-xs text-zinc-600 hover:bg-[#F3F1EA] cursor-pointer"
            >
              {L(
                'Aggiungi compleanni o ricorrenze in Calendario per collegare idee regalo dai ricordi.',
                'Add birthdays or occasions in Calendar to link gift ideas from local memories.',
              )}
            </button>
          ) : (
            <div className="space-y-2">
              {gifts.slice(0, 2).map((g, idx) => {
                const firstGift = g.candidate_gifts?.[0] || g.gift_ideas?.[0] || '';
                const firstSnippet = g.evidence?.[0]?.snippet || g.evidence_snippets?.[0] || '';
                return (
                  <button
                    key={g.occasion_id || idx}
                    type="button"
                    onClick={() => onOpenTab('calendar')}
                    className="w-full text-left rounded-xl bg-[#FBFAF7] hover:bg-[#F3F1EA] border border-[#ECE9E2] px-3 py-2 space-y-1 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-900">{g.person_name}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800">
                        {g.days_until === 0 ? L('Oggi', 'Today') : `${g.days_until}d`}
                      </span>
                    </div>
                    {firstGift && (
                      <div className="text-[11px] text-zinc-600 truncate">
                        {L('Idea:', 'Idea:')} {firstGift}
                      </div>
                    )}
                    {!firstGift && firstSnippet && (
                      <div className="text-[11px] text-zinc-500 truncate">{firstSnippet}</div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  const renderedCards = cardOrder.map(renderCard).filter(Boolean);
  if (renderedCards.length === 0) return null;

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {renderedCards}
      </div>

      {explainTitle && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setExplainTitle(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="max-w-lg w-full rounded-2xl border border-[#ECE9E2] bg-white p-5 shadow-2xl space-y-3"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-sm text-zinc-900">
                <Eye className="h-4 w-4 text-emerald-700" />
                <span>{L('Spiegabilità Motore Ibrido:', 'Hybrid Engine Explainability:')} {explainTitle}</span>
              </div>
              <button
                type="button"
                onClick={() => setExplainTitle(null)}
                className="p-1 rounded-lg text-zinc-500 hover:bg-[#F3F1EA] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {explainLoading && !explainTrace ? (
              <div className="text-xs text-zinc-500">{L('Caricamento traccia...', 'Loading trace...')}</div>
            ) : explainTrace ? (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono">
                    mode: {explainTrace.engine_mode}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#F3F1EA] text-zinc-700 font-mono">
                    {Math.round(explainTrace.latency_ms)} ms
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#F3F1EA] text-zinc-700 font-mono">
                    AI: {explainTrace.ai_augmented ? 'yes' : 'no'}
                  </span>
                </div>
                {explainTrace.ai_fallback_reason && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-amber-900">
                    {L('Fallback deterministico:', 'Deterministic fallback:')} {explainTrace.ai_fallback_reason}
                  </div>
                )}
                <div className="space-y-1.5 max-h-64 overflow-y-auto">
                  {(explainTrace.deterministic_factors || []).map((f, i) => (
                    <div key={i} className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-900">{f.name}</div>
                        {f.detail && <div className="text-[11px] text-zinc-500">{f.detail}</div>}
                      </div>
                      <span className="font-mono text-zinc-700 shrink-0">
                        {f.value !== undefined ? String(f.value) : f.score !== undefined ? f.score.toFixed(2) : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-xs text-zinc-500">
                {L('Nessuna traccia disponibile offline.', 'No decision trace available offline.')}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
