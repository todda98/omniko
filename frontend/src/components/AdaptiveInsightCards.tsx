import { useState } from 'react';
import {
  BatteryCharging,
  CalendarCheck2,
  ChevronRight,
  Flame,
  Gift,
  Info,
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
import { WhyTipModal } from './WhyTipModal';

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
  const [explainType, setExplainType] = useState<string>('energy');
  const [explainTrace, setExplainTrace] = useState<DecisionTrace | null>(null);
  const [explainLoading, setExplainLoading] = useState(false);

  const openExplain = async (decisionType: string, title: string, localTrace?: DecisionTrace) => {
    setExplainTitle(title);
    setExplainType(decisionType);
    setExplainTrace(localTrace || insights?.trace || null);
    setExplainLoading(true);
    try {
      const res = await fetch(getApi('/api/hybrid/explain'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision_type: decisionType, lang }),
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
                  {L('Energia & Focus Oggi', "Today's Energy & Focus")}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {L('Bilancio tra riposo e impegni di oggi', "Balanced from rest & today's schedule")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void openExplain('energy', L('Energia & Focus Oggi', "Today's Energy & Focus"), energy?.trace)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
              title={L('Perché questo consiglio?', 'Why this tip?')}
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
                  <div className="text-[10px] text-zinc-500">{L('Focus Mentale', 'Mental Focus')}</div>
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
                  {L('Prossime 72 Ore: Cosa Preparare', 'Next 72 Hours: Action Checklist')}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {L('Tutto da preparare tra outfit, casa e agenda', 'Upcoming prep across outfit, pantry & calendar')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void openExplain('cascade', L('Prossime 72 Ore: Cosa Preparare', 'Next 72 Hours: Action Checklist'))}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
              title={L('Perché questo consiglio?', 'Why this tip?')}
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
                  {L('Obiettivi & Ritmo Settimanale', 'Weekly Habits & Goals')}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {L('Avanzamento settimanale delle tue routine principali', 'Weekly session progress for your active habits')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab('profile')}
              className="text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer"
            >
              {L('Obiettivi', 'Goals')}
            </button>
          </div>

          {cadence.length === 0 ? (
            <button
              type="button"
              onClick={() => onOpenTab('profile')}
              className="w-full text-left rounded-xl border border-dashed border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2.5 text-xs text-zinc-600 hover:bg-[#F3F1EA] cursor-pointer"
            >
              {L(
                'Configura le tue routine nello Spazio Personale per monitorare il ritmo settimanale.',
                'Configure your habits in My Space to track your weekly sessions.',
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
                  {L('Ricorrenze & Idee Regalo', 'Birthdays & Gift Ideas')}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {L('Idee regalo abbinate dai tuoi appunti locali', 'Thoughtful gift ideas matched from your local notes')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void openExplain('gift', L('Ricorrenze & Idee Regalo', 'Birthdays & Gift Ideas'))}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
              title={L('Perché questo consiglio?', 'Why this tip?')}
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

      <WhyTipModal
        open={Boolean(explainTitle)}
        title={explainTitle || ''}
        decisionType={explainType}
        trace={explainTrace}
        loading={explainLoading}
        onClose={() => setExplainTitle(null)}
      />
    </>
  );
}
