import { useEffect, useState } from 'react';
import { ArrowLeft, BarChart3, Bot, Boxes, Cpu, Menu, Moon, Search, Settings, Sparkles, Sun, X } from 'lucide-react';
import type { AppTab, GlobalSettings, ModelItem, ServerStatus } from '../types';
import { useI18n } from '../lib/i18n';
import { getNavBackTarget, getNavRoute, hasNavAction } from '../lib/navigation';
import { getTheme, toggleTheme } from '../lib/theme';
import { OmniLogo } from './OmniLogo';

function fmtCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

interface HeaderBarProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  backTargetOverride?: AppTab | null;
  onBack?: () => void;
  setSidebarOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  settings: GlobalSettings;
  status: ServerStatus | null;
  serverOnline?: boolean;
  strataInstances: NonNullable<ServerStatus['strata_instances']>;
  selectedModel: string;
  models: ModelItem[];
  deviceTarget: 'server' | 'device' | 'hybrid';
  isLoadingModel: boolean;
  modelLoadingMessage: string;
  activeModelInfo: any;
  gpuTelemetry: any;
  onUnloadGpuAll: () => Promise<void>;
  getApi: (path: string) => string;
  onOpenConversation?: (id: string) => void | Promise<void>;
  onOpenSearch?: () => void;
  onOpenModelPicker?: () => void;
  adaptiveLabel?: string;
}

/**
 * Header compatto (OL-15): titolo di rotta, back sulle viste figlie,
 * stato sintetico cliccabile (dettagli GPU su richiesta) e utilità rapide.
 */
export function HeaderBar({
  activeTab,
  setActiveTab,
  backTargetOverride,
  onBack,
  setSidebarOpen,
  setSettingsOpen,
  settings,
  status,
  serverOnline = true,
  strataInstances,
  selectedModel,
  models,
  deviceTarget,
  isLoadingModel,
  modelLoadingMessage,
  activeModelInfo,
  gpuTelemetry,
  onUnloadGpuAll,
  getApi,
  onOpenConversation,
  onOpenSearch,
  onOpenModelPicker,
  adaptiveLabel,
}: HeaderBarProps) {
  const { t, L } = useI18n();
  const [dark, setDark] = useState(() => getTheme() === 'dark');
  const [detailOpen, setDetailOpen] = useState(false);
  const [tokenSummary, setTokenSummary] = useState<{
    total_tokens?: number;
    total_prompt_tokens?: number;
    total_completion_tokens?: number;
    api_tokens?: number;
    total_messages?: number;
    avg_tokens_per_sec?: number;
  } | null>(null);
  const [tokenSummaryLoading, setTokenSummaryLoading] = useState(false);

  useEffect(() => {
    const syncTheme = () => setDark(getTheme() === 'dark');
    window.addEventListener('omnilocal-theme-change', syncTheme);
    window.addEventListener('omnilocal-appearance-change', syncTheme);
    return () => {
      window.removeEventListener('omnilocal-theme-change', syncTheme);
      window.removeEventListener('omnilocal-appearance-change', syncTheme);
    };
  }, []);
  const [widgetState, setWidgetState] = useState<'idle' | 'busy' | 'ok' | 'chat' | 'err'>('idle');
  const routeMeta = getNavRoute(activeTab);
  const backTarget = backTargetOverride !== undefined ? backTargetOverride : getNavBackTarget(activeTab);
  const showBackButton = Boolean(backTarget && backTarget !== activeTab);

  useEffect(() => {
    setDetailOpen(false);
  }, [activeTab]);

  useEffect(() => {
    if (!detailOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailOpen]);

  useEffect(() => {
    if (!detailOpen) return;
    let cancelled = false;
    setTokenSummaryLoading(true);
    (async () => {
      try {
        const res = await fetch(getApi('/api/stats/activity?days=30'));
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) setTokenSummary(json);
      } catch {
        /* keep previous summary if available */
      } finally {
        if (!cancelled) setTokenSummaryLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [detailOpen, getApi]);

  const handleLaunchWidget = async () => {
    if (widgetState === 'busy') return;
    setWidgetState('busy');
    try {
      const res = await fetch(getApi('/api/agent/widget/launch'), { method: 'POST' });
      if (!res.ok) {
        setWidgetState('err');
      } else {
        const data = await res.json();
        if (data?.visible === false && data?.conv_id && onOpenConversation) {
          await onOpenConversation(String(data.conv_id));
          setWidgetState('chat');
        } else {
          setWidgetState('ok');
        }
      }
    } catch {
      setWidgetState('err');
    }
    window.setTimeout(() => setWidgetState('idle'), 3500);
  };

  const provider = settings.llm_provider || 'local';
  const engineErr = status?.engine_error || '';
  const isAuthErr = /401|403|api key/i.test(engineErr);
  const serverConnected = Boolean(serverOnline && status?.engine_online);
  const syntheticStatus = isLoadingModel
    ? L('Caricamento…', 'Loading…')
    : deviceTarget === 'device'
      ? L('Telefono', 'Device')
      : !serverOnline
        ? L('Offline', 'Offline')
        : provider === 'strata'
        ? (status?.engine_online
            ? L('Server Locale', 'Local Server')
            : isAuthErr
              ? L('API key richiesta', 'API key required')
              : L('Server API offline', 'API Server offline'))
        : provider === 'api'
          ? (status?.engine_online ? (settings.api_provider_preset || 'API') : L('API non configurata', 'API not configured'))
          : status?.engine_online
            ? L('PC online', 'PC online')
            : status
              ? L('PC a riposo', 'PC idle')
              : 'Offline';

  const pillLabel = isLoadingModel
    ? L('Caricamento…', 'Loading…')
    : !serverOnline && deviceTarget !== 'device'
      ? L('Offline', 'Offline')
      : isAuthErr
        ? L('API key', 'API key')
        : L('Sistema & Stats', 'System & Stats');

  const statusDotCls = isLoadingModel
    ? 'bg-amber-500 animate-ping'
    : serverConnected || deviceTarget === 'device'
      ? 'bg-emerald-500'
      : !serverOnline
        ? 'bg-amber-500'
        : isAuthErr
          ? 'bg-amber-500'
          : 'bg-zinc-400';

  const activeModelTitle =
    (status?.active_model && !status.active_model.startsWith('Nessuno')
      ? status.active_model.split(/[/\\]/).pop()?.replace(/\.gguf$/i, '')
      : '') ||
    models.find(m => m.id === selectedModel)?.name?.split('(')[0].trim() ||
    (provider === 'strata' ? strataInstances[0]?.model_id || 'Strata' : settings.api_model || 'No active model');

  const ctxK = status?.context_size
    ? `${Math.round(status.context_size / 1024)}K`
    : `${Math.round((settings.context_window || 51200) / 1024)}K`;

  return (
    <>
      <header className="shrink-0 bg-white/95 backdrop-blur-md z-10 border-b border-[#ECE9E2] px-3 sm:px-5" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        <div className="flex items-center justify-between w-full h-14 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {showBackButton && backTarget && (
              <button
                type="button"
                onClick={() => {
                  if (onBack) onBack();
                  else setActiveTab(backTarget);
                }}
                className="inline-flex items-center justify-center h-9 w-9 rounded-full text-zinc-600 hover:text-zinc-900 hover:bg-[#F3F1EA] active:scale-95 transition-all shrink-0 cursor-pointer"
                title={`${t('backTo')} ${t(getNavRoute(backTarget).titleKey)}`}
                aria-label={`${t('backTo')} ${t(getNavRoute(backTarget).titleKey)}`}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="inline-flex items-center justify-center h-9 w-9 rounded-full text-zinc-600 hover:text-zinc-900 hover:bg-[#F3F1EA] active:scale-95 transition-all md:hidden shrink-0 cursor-pointer"
              title={t('openMenu')}
              aria-label={t('openMenu')}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <OmniLogo size={24} className="shrink-0" />
              <span className="text-[15px] leading-none font-semibold text-[#18181B] tracking-tight truncate">
                {activeTab === 'chat' ? (
                  'Omniko'
                ) : routeMeta.shortTitleKey ? (
                  <>
                    <span className="sm:hidden">{t(routeMeta.shortTitleKey)}</span>
                    <span className="hidden sm:inline">{t(routeMeta.titleKey)}</span>
                  </>
                ) : (
                  t(routeMeta.titleKey)
                )}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0 justify-end shrink-0">
            {hasNavAction(activeTab, 'image_model_picker') && onOpenModelPicker && (
              <button
                type="button"
                onClick={onOpenModelPicker}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[#F3F1EA] hover:bg-[#ECE9E2] border border-[#ECE9E2] text-xs font-medium leading-none text-zinc-700 transition-colors cursor-pointer shrink-0"
                title={L('Scegli modello immagine', 'Choose image model')}
              >
                <Boxes className="h-3.5 w-3.5 shrink-0" />
                <span>{L('Modello', 'Model')}</span>
              </button>
            )}

            {adaptiveLabel && (
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="hidden lg:inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-[#ECE9E2] text-xs font-medium leading-none transition-opacity hover:opacity-90 cursor-pointer shrink-0 max-w-[170px]"
                style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
                title={L('Apri Spazio Personale', 'Open My Space')}
              >
                <span className="truncate">{adaptiveLabel}</span>
              </button>
            )}

            {onOpenSearch && (
              <button
                type="button"
                onClick={onOpenSearch}
                className="inline-flex items-center justify-center gap-1.5 h-9 w-9 lg:w-auto lg:px-3 rounded-full bg-[#F3F1EA] hover:bg-[#ECE9E2] border border-[#ECE9E2] text-xs font-medium leading-none text-zinc-700 hover:text-zinc-900 transition-colors cursor-pointer shrink-0"
                title={L('Ricerca rapida (Ctrl+K)', 'Quick search (Ctrl+K)')}
                aria-label={L('Ricerca rapida', 'Quick search')}
              >
                <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden lg:inline">{L('Cerca', 'Search')}</span>
                <kbd className="hidden lg:inline-flex items-center rounded border border-[#E3E0D6] bg-white px-1 py-0.5 text-[10px] font-mono text-zinc-500">
                  Ctrl+K
                </kbd>
              </button>
            )}

            {/* STATO SINTETICO & TELEMETRIA IN ALTO A DESTRA */}
            <button
              type="button"
              onClick={() => setDetailOpen(v => !v)}
              className={`inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-full border text-xs font-medium leading-none transition-colors cursor-pointer shrink-0 max-w-[152px] sm:max-w-none ${
                activeTab === 'dashboard'
                  ? 'ol-nav-active border-transparent'
                  : 'bg-[#F3F1EA] hover:bg-[#ECE9E2] border-[#ECE9E2] text-zinc-800'
              }`}
              title={`${syntheticStatus} · ${L('Mostra GPU, token e telemetria sistema', 'Show GPU, tokens & system telemetry')}`}
              aria-label={`${pillLabel} (${syntheticStatus})`}
              aria-expanded={detailOpen}
            >
              <span className={`h-2 w-2 rounded-full shrink-0 ${statusDotCls}`} aria-hidden="true" />
              <span className="truncate">{pillLabel}</span>
              <span className="hidden md:inline font-mono tabular-nums text-[11px] opacity-70">· {ctxK}</span>
            </button>

            {hasNavAction(activeTab, 'pc_widget') && (
              <button
                type="button"
                onClick={handleLaunchWidget}
                disabled={widgetState === 'busy'}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[#F3F1EA] hover:bg-[#ECE9E2] border border-[#ECE9E2] text-xs font-medium leading-none text-zinc-700 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                title={L("Apre il widget desktop dell'Agente PC oppure la chat dedicata Agente PC", 'Open PC Agent desktop widget or dedicated PC Agent chat')}
              >
                <Bot className="h-4 w-4 shrink-0" />
                <span>
                  {widgetState === 'busy'
                    ? L('Apro...', 'Opening...')
                    : widgetState === 'ok'
                      ? L('Widget attivo', 'Widget active')
                      : widgetState === 'chat'
                        ? L('Chat Agente PC', 'PC Agent Chat')
                        : widgetState === 'err'
                          ? L('Errore widget', 'Widget error')
                          : L('Agente PC', 'PC Agent')}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDark(toggleTheme() === 'dark')}
              className="hidden sm:inline-flex items-center justify-center h-9 w-9 rounded-full text-zinc-600 hover:text-zinc-900 hover:bg-[#F3F1EA] transition-colors cursor-pointer shrink-0"
              title={dark ? L('Passa al tema chiaro', 'Switch to light theme') : L('Passa al tema scuro', 'Switch to dark theme')}
              aria-label={dark ? L('Passa al tema chiaro', 'Switch to light theme') : L('Passa al tema scuro', 'Switch to dark theme')}
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'settings' ? 'chat' : 'settings')}
              className={`inline-flex items-center justify-center h-9 w-9 rounded-full transition-colors cursor-pointer shrink-0 ${
                activeTab === 'settings'
                  ? 'ol-nav-active'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-[#F3F1EA]'
              }`}
              title={t('navSettings')}
              aria-label={t('navSettings')}
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {detailOpen && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={L('Sistema, GPU e statistiche token', 'System, GPU & token stats')}>
          <div className="absolute inset-0 bg-black/30" onClick={() => setDetailOpen(false)} aria-hidden="true" />
          <div className="relative mx-auto mt-16 w-[min(430px,calc(100%-24px))] sm:mr-5 sm:ml-auto rounded-2xl border border-[#ECE9E2] bg-white p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-sm text-zinc-900">
                <Cpu className="h-4 w-4 text-emerald-700" />
                <span>{L('Sistema & Stats', 'System & Stats')}</span>
              </div>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                className="p-2 rounded-full text-zinc-500 hover:bg-[#F3F1EA] cursor-pointer"
                aria-label={L('Chiudi dettagli sistema', 'Close system details')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-3 space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">{L('Stato', 'Status')}</span>
                <span className="font-semibold text-zinc-900">{syntheticStatus}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">{L('Modello attivo', 'Active model')}</span>
                <span className="font-mono text-zinc-900 truncate max-w-[230px]" title={activeModelTitle}>
                  {activeModelTitle}
                </span>
              </div>
              {isLoadingModel && modelLoadingMessage && (
                <div className="text-amber-700 text-[11px]">{modelLoadingMessage}</div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">{L('Contesto', 'Context')}</span>
                <span className="font-mono text-zinc-800">{ctxK}</span>
              </div>
              {gpuTelemetry?.vram_used_mb ? (
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">VRAM GPU</span>
                  <span className="font-mono text-zinc-800">
                    {(gpuTelemetry.vram_used_mb / 1024).toFixed(1)} GB
                    {gpuTelemetry.vram_total_mb ? ` / ${(gpuTelemetry.vram_total_mb / 1024).toFixed(1)} GB` : ''}
                  </span>
                </div>
              ) : null}
              {activeModelInfo?.status && (
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">{L('Motore locale', 'Local engine')}</span>
                  <span className="font-mono text-zinc-700">{activeModelInfo.status}</span>
                </div>
              )}
            </div>

            <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-600">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                  {L('Token & Attività (30g)', 'Tokens & Activity (30d)')}
                </span>
                {tokenSummaryLoading && (
                  <span className="text-[10px] font-normal text-zinc-400">{L('Aggiorno…', 'Updating…')}</span>
                )}
              </div>
              {tokenSummary ? (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-white border border-[#ECE9E2] px-2.5 py-1.5">
                    <div className="text-[10px] text-zinc-500">{L('Token totali', 'Total tokens')}</div>
                    <div className="font-semibold text-zinc-900 tabular-nums">{fmtCompact(tokenSummary.total_tokens || 0)}</div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#ECE9E2] px-2.5 py-1.5">
                    <div className="text-[10px] text-zinc-500">{L('Token API', 'API tokens')}</div>
                    <div className="font-semibold text-zinc-900 tabular-nums">{fmtCompact(tokenSummary.api_tokens || 0)}</div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#ECE9E2] px-2.5 py-1.5">
                    <div className="text-[10px] text-zinc-500">{L('Risposte', 'Replies')}</div>
                    <div className="font-semibold text-zinc-900 tabular-nums">{tokenSummary.total_messages || 0}</div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#ECE9E2] px-2.5 py-1.5">
                    <div className="text-[10px] text-zinc-500">{L('Velocità media', 'Avg speed')}</div>
                    <div className="font-semibold text-zinc-900 tabular-nums">{tokenSummary.avg_tokens_per_sec || 0} tok/s</div>
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-zinc-500">
                  {tokenSummaryLoading
                    ? L('Caricamento statistiche token…', 'Loading token stats…')
                    : L('Statistiche disponibili quando il server è connesso.', 'Stats available when server is connected.')}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setDetailOpen(false);
                setActiveTab('dashboard');
              }}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl ol-btn-primary px-3 text-xs font-semibold transition-colors cursor-pointer"
            >
              <BarChart3 className="h-4 w-4 shrink-0" />
              <span>{L('Apri Dashboard Telemetria & Token', 'Open Telemetry & Token Dashboard')}</span>
            </button>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setDetailOpen(false);
                  setSettingsOpen(true);
                }}
                className="flex-1 min-h-[40px] rounded-xl border border-[#ECE9E2] bg-[#F3F1EA] hover:bg-[#ECE9E2] px-3 text-xs font-semibold text-zinc-800 cursor-pointer"
              >
                {L('Regola parametri chat', 'Chat settings')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetailOpen(false);
                  setActiveTab('hub');
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] rounded-xl border border-[#ECE9E2] bg-white hover:bg-[#F3F1EA] px-3 text-xs font-semibold text-zinc-800 cursor-pointer"
              >
                <Boxes className="h-3.5 w-3.5" /> {t('navModels')}
              </button>
              {status?.engine_online && (
                <button
                  type="button"
                  onClick={() => {
                    void onUnloadGpuAll();
                    setDetailOpen(false);
                  }}
                  className="w-full min-h-[40px] rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 px-3 text-xs font-semibold text-red-700 cursor-pointer"
                >
                  {t('unloadGpu')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
