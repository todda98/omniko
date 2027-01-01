import { useCallback, useEffect, useState } from 'react';
import type { ApiUrlResolver } from '../lib/api';
import { SESSION_CHANGED_EVENT } from '../lib/token';
import type {
  AdaptiveProfile,
  AdaptiveUiManifest,
  HybridInsightsResponse,
  SignalHistoryItem,
} from '../types';

export const DEFAULT_ADAPTIVE_MANIFEST: AdaptiveUiManifest = {
  owner_id: 'default',
  archetype: 'balanced',
  display_role_summary: 'Balanced Personal OS',
  briefing_tone: 'neutral',
  module_priority: ['calendar', 'wardrobe', 'journal', 'profile', 'dashboard', 'health', 'pantry'],
  hidden_modules: [],
  dashboard_cards: [
    'briefing_hero',
    'energy_budgeter',
    'prep_cascades',
    'craft_cadence',
    'gift_linker',
  ],
  key_metrics: [
    { id: 'readiness', label_en: 'Readiness', label_it: 'Prontezza' },
    { id: 'cognitive_budget', label_en: 'Cognitive Budget', label_it: 'Budget Cognitivo' },
    { id: 'craft_streak', label_en: 'Craft Cadence', label_it: 'Costanza Attività' },
  ],
  terminology: {
    craft_noun_en: 'Focus',
    craft_noun_it: 'Attività',
    focus_block_en: 'Session',
    focus_block_it: 'Sessione',
  },
  signal_weights: {
    sleep: 1.0,
    recovery: 1.0,
    activity: 1.0,
    calendar_load: 1.0,
    craft_cadence: 1.0,
    wardrobe_weather: 1.0,
    gift_lookahead: 1.0,
  },
};

export function useAdaptiveProfile(getApi: ApiUrlResolver, serverOnline: boolean, lang = 'en') {
  const [profile, setProfile] = useState<AdaptiveProfile | null>(null);
  const [manifest, setManifest] = useState<AdaptiveUiManifest>(DEFAULT_ADAPTIVE_MANIFEST);
  const [signalHistory, setSignalHistory] = useState<SignalHistoryItem[]>([]);
  const [insights, setInsights] = useState<HybridInsightsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshManifest = useCallback(async () => {
    try {
      const res = await fetch(getApi('/api/profile/adaptive/ui-manifest'));
      if (!res.ok) return null;
      const data = await res.json();
      const nextManifest = (data?.ui_manifest || data) as AdaptiveUiManifest;
      if (nextManifest && Array.isArray(nextManifest.module_priority)) {
        setManifest(nextManifest);
        return nextManifest;
      }
    } catch {
      /* offline or Core endpoint unavailable */
    }
    return null;
  }, [getApi]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profRes, insRes] = await Promise.all([
        fetch(getApi('/api/profile/adaptive')).catch(() => null),
        fetch(getApi(`/api/hybrid/insights?lang=${encodeURIComponent(lang)}`)).catch(() => null),
      ]);
      if (profRes && profRes.ok) {
        const pData = await profRes.json();
        if (pData?.profile) setProfile(pData.profile as AdaptiveProfile);
        else if (pData?.archetype) setProfile(pData as AdaptiveProfile);
        if (pData?.ui_manifest) setManifest(pData.ui_manifest as AdaptiveUiManifest);
        if (Array.isArray(pData?.signal_history)) setSignalHistory(pData.signal_history);
      }
      if (insRes && insRes.ok) {
        const iData = (await insRes.json()) as HybridInsightsResponse;
        setInsights(iData);
        if (iData?.ui_manifest) setManifest(iData.ui_manifest);
      }
    } catch (e: any) {
      setError(e?.message || 'Unable to load adaptive profile');
    } finally {
      setLoading(false);
    }
  }, [getApi, lang]);

  useEffect(() => {
    if (!serverOnline) return;
    void refreshAll();
  }, [serverOnline, refreshAll]);

  useEffect(() => {
    const onSession = () => {
      void refreshAll();
    };
    window.addEventListener(SESSION_CHANGED_EVENT, onSession);
    return () => window.removeEventListener(SESSION_CHANGED_EVENT, onSession);
  }, [refreshAll]);

  const updateProfile = useCallback(
    async (patch: Partial<AdaptiveProfile>) => {
      setSaving(true);
      setError(null);
      try {
        const res = await fetch(getApi('/api/profile/adaptive'), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
        if (data?.profile) setProfile(data.profile as AdaptiveProfile);
        if (data?.ui_manifest) setManifest(data.ui_manifest as AdaptiveUiManifest);
        await refreshAll();
        return data;
      } catch (e: any) {
        setError(e?.message || 'Failed to update adaptive profile');
        return null;
      } finally {
        setSaving(false);
      }
    },
    [getApi, refreshAll],
  );

  const applyPreset = useCallback(
    async (presetId: string, merge = false) => {
      setSaving(true);
      setError(null);
      try {
        const res = await fetch(
          getApi(`/api/profile/adaptive/preset/${encodeURIComponent(presetId)}`),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ merge }),
          },
        );
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
        if (data?.profile) setProfile(data.profile as AdaptiveProfile);
        if (data?.ui_manifest) setManifest(data.ui_manifest as AdaptiveUiManifest);
        await refreshAll();
        return data;
      } catch (e: any) {
        setError(e?.message || 'Failed to apply preset');
        return null;
      } finally {
        setSaving(false);
      }
    },
    [getApi, refreshAll],
  );

  const evolveWeights = useCallback(
    async (dryRun = false) => {
      setSaving(true);
      setError(null);
      try {
        const res = await fetch(
          getApi('/api/profile/adaptive/evolve'),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dry_run: dryRun }),
          },
        );
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
        await refreshAll();
        return data;
      } catch (e: any) {
        setError(e?.message || 'Failed to evolve signal weights');
        return null;
      } finally {
        setSaving(false);
      }
    },
    [getApi, refreshAll],
  );

  return {
    profile,
    manifest,
    signalHistory,
    insights,
    loading,
    saving,
    error,
    refreshManifest,
    refreshAll,
    updateProfile,
    applyPreset,
    evolveWeights,
  };
}
