import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Cpu,
  Download,
  Image as ImageIcon,
  Layers,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { GalleryItem, GlobalSettings, ImageModel, MediaJobStatus } from '../types';
import type { ApiUrlResolver } from '../lib/api';
import { copyTextUniversal } from '../lib/clipboard';
import { withApiToken } from '../lib/server';
import type { MediaBusyNotice } from '../hooks/useMediaStudio';
import { getQuickGalleryItems, isMediaJobBusyUi, isMediaJobGpuActive } from '../lib/mediaStudioState';
import { useI18n } from '../lib/i18n';
import { ModelDiscoverBar } from '../ModelDiscoverBar';

interface MediaStudioViewProps {
  getApi: ApiUrlResolver;
  serverGpuName: string;
  serverGpuVram: string;
  imageModels: ImageModel[];
  selectedImageModel: string;
  setSelectedImageModel: (id: string) => void;
  setMediaSteps: (n: number) => void;
  setMediaGuidance: (n: number) => void;
  settings: GlobalSettings;
  setSettings: React.Dispatch<React.SetStateAction<GlobalSettings>>;
  onSaveGlobalSettings: (s: GlobalSettings) => void;
  onFetchImageModels: () => void;
  imagePrompt: string;
  setImagePrompt: (v: string) => void;
  aspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  setAspectRatio: (r: '1:1' | '16:9' | '9:16' | '4:3' | '3:4') => void;
  mediaSteps: number;
  mediaGuidance: number;
  setMediaSeed: (v: string) => void;
  mediaSeed: string;
  mediaJob: MediaJobStatus;
  setMediaJob: (j: MediaJobStatus) => void;
  gallery: GalleryItem[];
  selectedGalleryItem: GalleryItem | null;
  setSelectedGalleryItem: (item: GalleryItem | null) => void;
  showAdvancedMedia: boolean;
  setShowAdvancedMedia: (v: boolean) => void;
  loadingGallery: boolean;
  inputImage: string | null;
  inputImageName: string | null;
  inputImageDenoise: number;
  setInputImageDenoise: (v: number) => void;
  maskImage: string | null;
  maskImageName: string | null;
  maskInputRef: React.RefObject<HTMLInputElement | null>;
  onMaskUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearMaskImage: () => void;
  isEnhancingPrompt: boolean;
  copiedError: boolean;
  setCopiedError: (v: boolean) => void;
  loras: Array<{ id: string; name: string; filename: string; size_mb: number }>;
  selectedLora: string;
  setSelectedLora: (v: string) => void;
  loraScale: number;
  setLoraScale: (v: number) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  copiedId: string | null;
  onCopy: (text: string, id: string) => void;
  onFetchGallery: () => void;
  onImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearInputImage: () => void;
  onApplyImageAsReference: (item: GalleryItem) => void;
  onReusePrompt?: (item: GalleryItem) => void;
  onSelectImageModel?: (id: string) => void;
  onEnhancePrompt: () => void;
  onGenerateImage: () => void;
  onCancelMedia: () => void;
  onViewActiveJob?: () => void;
  busyNotice?: MediaBusyNotice | null;
  onDismissBusyNotice?: () => void;
  requestError?: string | null;
  onDismissRequestError?: () => void;
  onDeleteGalleryItem: (imgId: string, e: React.MouseEvent) => void;
  computeBackend: 'local' | 'colab';
  setComputeBackend: (b: 'local' | 'colab') => void;
  useDriveCache: boolean;
  setUseDriveCache: (v: boolean) => void;
  colabStatus: { daemon_listening: boolean; browser_connected: boolean; tools_count: number };
  colabConnecting: boolean;
  onConnectColab: () => void;
}

export function MediaStudioView(props: MediaStudioViewProps) {
  const {
    getApi,
    serverGpuName,
    serverGpuVram,
    imageModels,
    selectedImageModel,
    setSelectedImageModel,
    setMediaSteps,
    setMediaGuidance,
    settings,
    setSettings,
    onSaveGlobalSettings,
    onFetchImageModels,
    imagePrompt,
    setImagePrompt,
    aspectRatio,
    setAspectRatio,
    mediaSteps,
    mediaGuidance,
    mediaSeed,
    setMediaSeed,
    mediaJob,
    setMediaJob,
    gallery,
    selectedGalleryItem,
    setSelectedGalleryItem,
    showAdvancedMedia,
    setShowAdvancedMedia,
    loadingGallery,
    inputImage,
    inputImageName,
    inputImageDenoise,
    setInputImageDenoise,
    maskImage,
    maskImageName,
    maskInputRef,
    onMaskUpload,
    onClearMaskImage,
    isEnhancingPrompt,
    copiedError,
    setCopiedError,
    loras,
    selectedLora,
    setSelectedLora,
    loraScale,
    setLoraScale,
    fileInputRef,
    copiedId,
    onCopy,
    onFetchGallery,
    onImageUpload,
    onClearInputImage,
    onApplyImageAsReference,
    onReusePrompt,
    onSelectImageModel,
    onEnhancePrompt,
    onGenerateImage,
    onCancelMedia,
    onViewActiveJob,
    busyNotice,
    onDismissBusyNotice,
    requestError,
    onDismissRequestError,
    onDeleteGalleryItem,
    computeBackend,
    setComputeBackend,
    useDriveCache,
    setUseDriveCache,
    colabStatus,
    colabConnecting,
    onConnectColab,
  } = props;

  const { t, L } = useI18n();

  // Full gallery & 2-image compare modal state
  const [fullGalleryOpen, setFullGalleryOpen] = useState(false);
  const [galleryQuery, setGalleryQuery] = useState('');
  const [compareMode, setCompareMode] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);

  const visibleModels = imageModels.filter(m => computeBackend === 'colab' || !m.colab_only);
  const selectedModelCfg = imageModels.find(m => m.id === selectedImageModel);
  const is3dSelected = selectedModelCfg?.media_type === '3d' || selectedImageModel === 'Hunyuan3D-2';
  const canSubmitMedia =
    (Boolean(imagePrompt.trim()) || (is3dSelected && Boolean(inputImage))) &&
    !isMediaJobBusyUi(mediaJob.status);

  const quickItems = getQuickGalleryItems(gallery, 5);

  const filteredGallery = gallery.filter(g => {
    const q = galleryQuery.trim().toLowerCase();
    if (!q) return true;
    return g.prompt.toLowerCase().includes(q) || (g.model_name || '').toLowerCase().includes(q);
  });

  const compareItems = compareIds
    .map(id => gallery.find(g => g.id === id))
    .filter((g): g is GalleryItem => Boolean(g));

  const toggleCompare = (id: string) => {
    setCompareIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : prev.length >= 2 ? [prev[1], id] : [...prev, id],
    );
  };

  const handleModelDropdownChange = (modelId: string) => {
    if (onSelectImageModel) {
      onSelectImageModel(modelId);
      return;
    }
    setSelectedImageModel(modelId);
    const m = imageModels.find(item => item.id === modelId);
    if (m) {
      setMediaSteps(m.default_steps);
      setMediaGuidance(m.default_guidance);
      if (m.colab_only && computeBackend !== 'colab') {
        setComputeBackend('colab');
      }
    }
  };

  const handleReusePrompt = (item: GalleryItem) => {
    if (onReusePrompt) {
      onReusePrompt(item);
      return;
    }
    if (item.prompt) setImagePrompt(item.prompt);
    if (item.model_id && imageModels.some(m => m.id === item.model_id)) {
      handleModelDropdownChange(item.model_id);
    }
    setSelectedGalleryItem(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const compareRows = (a: GalleryItem, b: GalleryItem) => [
    { label: t('paramModel'), a: a.model_name || '—', b: b.model_name || '—', changed: (a.model_name || '') !== (b.model_name || '') },
    { label: t('paramSteps'), a: String(a.steps), b: String(b.steps), changed: a.steps !== b.steps },
    { label: t('paramCfg'), a: String(a.guidance), b: String(b.guidance), changed: a.guidance !== b.guidance },
    { label: t('paramSeed'), a: String(a.seed ?? '—'), b: String(b.seed ?? '—'), changed: a.seed !== b.seed },
    { label: t('paramSize'), a: `${a.width}×${a.height}`, b: `${b.width}×${b.height}`, changed: a.width !== b.width || a.height !== b.height },
    { label: t('paramPrompt'), a: a.prompt, b: b.prompt, changed: a.prompt !== b.prompt },
  ];

  const isDefaultModel = (settings.default_image_model || selectedImageModel) === selectedImageModel;

  return (
    <div className="flex-1 px-3 sm:px-6 py-4 sm:py-6 safe-bottom-padding overflow-y-auto max-w-4xl mx-auto w-full space-y-5">
      {/* 1. COMPACT HEADER BAR */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600/10 text-blue-700 shrink-0">
            <Wand2 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-zinc-900 truncate">
              {L('Media Studio', 'Media Studio')}
            </h1>
            <p className="text-[11px] text-zinc-500 truncate">
              {computeBackend === 'colab'
                ? L('Google Colab GPU + cache Google Drive', 'Google Colab GPU + Google Drive cache')
                : `${serverGpuName} (${serverGpuVram})`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-xl border border-[#ECE9E2] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setComputeBackend('local')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                computeBackend === 'local'
                  ? 'bg-zinc-900 text-white'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {L('GPU Locale', 'Local GPU')}
            </button>
            <button
              type="button"
              onClick={() => setComputeBackend('colab')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                computeBackend === 'colab'
                  ? 'bg-amber-500 text-white'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {L('Colab GPU', 'Colab GPU')}
            </button>
          </div>
          {computeBackend === 'local' && (
            <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
              {L('Arbiter Attivo', 'GPU Ready')}
            </span>
          )}
        </div>
      </div>

      {computeBackend === 'colab' && (
        <div className="rounded-2xl border border-amber-300/70 bg-amber-50/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
              <span className={`h-2 w-2 rounded-full ${colabStatus.browser_connected ? 'bg-emerald-600' : 'bg-amber-500 animate-pulse'}`} />
              <span>
                {colabStatus.browser_connected
                  ? L(`Google Colab connesso (${colabStatus.tools_count} tool)`, `Google Colab connected (${colabStatus.tools_count} tools)`)
                  : L('Collega la scheda browser Google Colab per generare', 'Connect your Google Colab browser tab to generate')}
              </span>
            </div>
            <label className="inline-flex items-center gap-2 text-[11px] text-amber-900 cursor-pointer">
              <input type="checkbox" checked={useDriveCache} onChange={e => setUseDriveCache(e.target.checked)} />
              <span>{L('Cache modelli e output su Google Drive', 'Cache models & outputs on Google Drive')}</span>
            </label>
          </div>
          <button
            type="button"
            onClick={onConnectColab}
            disabled={colabConnecting}
            className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            {colabConnecting
              ? L('Pairing Colab (60s)...', 'Pairing Colab (60s)...')
              : colabStatus.browser_connected
                ? L('Ricollega Colab', 'Reconnect Colab')
                : L('Apri Colab & Collega', 'Open Colab & Connect')}
          </button>
        </div>
      )}

      {/* 2. "NEW CHAT"-STYLE COMPOSER CARD */}
      <div className="rounded-3xl border border-[#E7E3DA] bg-white p-4 sm:p-5 shadow-sm space-y-3">
        {/* Reference image pill if attached */}
        {inputImage && (
          <div className="p-2.5 rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <img src={inputImage} alt={L('Riferimento', 'Reference')} className="h-11 w-11 rounded-xl object-cover border border-[#ECE9E2] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-900 truncate">
                  {inputImageName || L('Foto di riferimento', 'Reference photo')}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                  <span>{L('Denoise', 'Denoise')}: {Math.round(inputImageDenoise * 100)}%</span>
                  <input
                    type="range"
                    min="0.2"
                    max="1.0"
                    step="0.05"
                    value={inputImageDenoise}
                    onChange={e => setInputImageDenoise(parseFloat(e.target.value))}
                    className="w-24 accent-zinc-900 h-1 cursor-pointer"
                  />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearInputImage}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-white cursor-pointer"
              title={L('Rimuovi foto', 'Remove photo')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Prompt Textarea */}
        <textarea
          value={imagePrompt}
          onChange={e => setImagePrompt(e.target.value)}
          onKeyDown={e => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSubmitMedia) {
              e.preventDefault();
              onGenerateImage();
            }
          }}
          placeholder={
            is3dSelected
              ? L(
                  'Carica una foto di riferimento qui sotto e descrivi brevemente l’oggetto 3D (.GLB)...',
                  'Attach a reference photo below and optionally describe the 3D object (.GLB)...',
                )
              : inputImage
                ? L(
                    'Descrivi come trasformare la foto allegata...',
                    'Describe how to edit or transform the attached photo...',
                  )
                : L(
                    'Descrivi l’immagine che vuoi creare (Ctrl/Cmd + Invio per generare)...',
                    'Describe the image you want to create (Ctrl/Cmd + Enter to generate)...',
                  )
          }
          rows={3}
          className="w-full bg-transparent text-sm sm:text-[15px] text-zinc-900 placeholder-zinc-400 focus:outline-none resize-y min-h-[76px]"
        />

        {/* Composer Toolbar: Single <select> Model Dropdown + Reference Attach + Enhance + Generate */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F3F1EA]">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <label className="sr-only" htmlFor="media-model-select">{t('mediaSelectModel')}</label>
            <select
              id="media-model-select"
              aria-label={t('mediaSelectModel')}
              value={selectedImageModel}
              onChange={e => handleModelDropdownChange(e.target.value)}
              className="max-w-[260px] sm:max-w-[300px] rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] px-3 py-2 text-xs font-medium text-zinc-900 focus:outline-none focus:border-zinc-900 cursor-pointer"
            >
              {visibleModels.map(m => {
                const statusTag =
                  computeBackend === 'colab' || m.colab_only
                    ? L('Colab', 'Colab')
                    : m.is_cached
                      ? L('Pronto', 'Ready')
                      : L('Download', 'Download');
                return (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.badge} · {statusTag})
                  </option>
                );
              })}
              {visibleModels.length === 0 && (
                <option value={selectedImageModel}>{selectedImageModel}</option>
              )}
            </select>

            <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={onImageUpload} />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] px-3 py-2 text-xs font-medium text-zinc-700 transition-colors cursor-pointer"
              title={L('Allega foto di riferimento (Img2Img / 3D)', 'Attach reference photo (Img2Img / 3D)')}
            >
              <Paperclip className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{L('Foto', 'Reference')}</span>
            </button>

            <button
              type="button"
              onClick={onEnhancePrompt}
              disabled={!imagePrompt.trim() || isEnhancingPrompt}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/80 hover:bg-blue-100/80 px-3 py-2 text-xs font-semibold text-blue-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              title={L('Arricchisci il prompt con il modello LLM locale', 'Enhance prompt with local LLM')}
            >
              <Sparkles className={`h-3.5 w-3.5 ${isEnhancingPrompt ? 'animate-spin' : ''}`} />
              <span>{isEnhancingPrompt ? L('Miglioro...', 'Enhancing...') : L('Migliora con AI', 'Enhance with AI')}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAdvancedMedia(!showAdvancedMedia)}
              className="inline-flex items-center gap-1 rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] px-2.5 py-2 text-xs font-medium text-zinc-600 cursor-pointer"
              aria-expanded={showAdvancedMedia}
              title={t('mediaShowAdvanced')}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t('mediaShowAdvanced')}</span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showAdvancedMedia ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onGenerateImage}
              disabled={!canSubmitMedia}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition-all cursor-pointer ${
                !canSubmitMedia
                  ? 'bg-[#F3F1EA] text-zinc-400 cursor-not-allowed'
                  : computeBackend === 'colab'
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : 'bg-zinc-900 hover:bg-zinc-700 text-white'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>
                {mediaJob.status === 'submitting'
                  ? t('mediaSubmitting')
                  : mediaJob.status === 'cancelling'
                    ? t('mediaCancelling')
                    : isMediaJobGpuActive(mediaJob.status)
                      ? L('In corso...', 'Running...')
                      : is3dSelected
                        ? L('Genera 3D', 'Generate 3D')
                        : L('Genera', 'Generate')}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* LIVE JOB & STATUS BANNERS */}
      {busyNotice && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-50/90 p-4 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="font-semibold text-amber-800">{t('mediaBusyTitle')}</div>
            <p className="text-amber-800/90">{busyNotice.message}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onViewActiveJob && (
              <button
                type="button"
                onClick={onViewActiveJob}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
              >
                {t('mediaViewActiveJob')}
              </button>
            )}
            {onDismissBusyNotice && (
              <button
                type="button"
                onClick={onDismissBusyNotice}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-800 text-[11px] font-medium cursor-pointer"
              >
                {L('Chiudi', 'Dismiss')}
              </button>
            )}
          </div>
        </div>
      )}

      {requestError && (
        <div className="rounded-2xl border border-red-500/40 bg-red-50/85 p-4 text-xs text-red-800 flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <div className="font-semibold text-red-700">{L('Richiesta non confermata', 'Request not confirmed')}</div>
            <p>{requestError}</p>
          </div>
          {onDismissRequestError && (
            <button
              type="button"
              onClick={onDismissRequestError}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-red-100 border border-red-300 text-red-700 text-[11px] font-medium shrink-0 cursor-pointer"
            >
              {L('Chiudi', 'Dismiss')}
            </button>
          )}
        </div>
      )}

      {(mediaJob.status === 'submitting' || mediaJob.status === 'cancelling') && (
        <div className="rounded-2xl border border-indigo-400/40 bg-indigo-50/80 p-4 flex items-center gap-3 text-xs text-indigo-800">
          <RefreshCw className="h-4 w-4 text-indigo-700 animate-spin shrink-0" />
          <span className="font-semibold">
            {mediaJob.message || (mediaJob.status === 'submitting' ? t('mediaSubmitting') : t('mediaCancelling'))}
          </span>
        </div>
      )}

      {(mediaJob.status === 'cancelled' || mediaJob.status === 'timed_out') && (
        <div className="rounded-2xl border border-zinc-300 bg-[#F3F1EA] p-4 flex items-center justify-between gap-3 text-xs text-zinc-700">
          <span className="font-medium">
            {mediaJob.message || (mediaJob.status === 'timed_out' ? t('mediaTimedOut') : t('mediaCancelled'))}
          </span>
          <button
            type="button"
            onClick={() => setMediaJob({ status: 'idle', progress_pct: 0, message: '' })}
            className="px-2.5 py-1 rounded-lg bg-white hover:bg-zinc-100 border border-zinc-300 text-zinc-700 text-[11px] font-medium cursor-pointer"
          >
            {L('Chiudi', 'Dismiss')}
          </button>
        </div>
      )}

      {isMediaJobGpuActive(mediaJob.status) && (
        <div className="rounded-2xl border border-blue-600/40 bg-blue-50/80 p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between text-xs gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <RefreshCw className="h-4 w-4 text-blue-700 animate-spin shrink-0" />
              <span className="font-semibold text-blue-800 truncate">
                {mediaJob.message || L('Generazione in corso...', 'Generating...')}
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="font-bold text-blue-700">{mediaJob.progress_pct}%</span>
              <button
                type="button"
                onClick={onCancelMedia}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-red-50 border border-red-300 text-red-700 text-[11px] font-medium cursor-pointer"
              >
                {L('Annulla', 'Cancel')}
              </button>
            </div>
          </div>

          <div className="w-full bg-white rounded-full h-2 overflow-hidden border border-blue-200">
            <div
              className="bg-blue-600 h-2 rounded-full transition-all duration-300"
              style={{ width: `${mediaJob.progress_pct}%` }}
            />
          </div>

          {mediaJob.step_info && (
            <div className="flex items-center justify-between text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
              <span>
                {L('Passo:', 'Step:')} <strong>{mediaJob.step_info.current_step}</strong> / {mediaJob.step_info.total_steps}
              </span>
              {mediaJob.step_info.eta_seconds != null && (
                <span>ETA ~{mediaJob.step_info.eta_seconds.toFixed(1)}s</span>
              )}
            </div>
          )}

          {mediaJob.logs && mediaJob.logs.length > 0 && (
            <div className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] p-2.5 text-[11px] font-mono max-h-28 overflow-y-auto space-y-0.5">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-700 pb-1">
                <Terminal className="h-3 w-3" /> {L('Log motore', 'Engine logs')}
              </div>
              {mediaJob.logs.map((line, i) => (
                <div key={i} className="text-zinc-600 leading-tight">{line}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {mediaJob.status === 'error' && (
        <div className="rounded-2xl border border-red-500/40 bg-red-50/80 p-4 text-xs text-red-700 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold">{L('Errore Generazione', 'Generation Error')}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextUniversal(mediaJob.error || mediaJob.message || 'Error');
                  if (ok) {
                    setCopiedError(true);
                    setTimeout(() => setCopiedError(false), 2500);
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-red-300 text-red-700 text-[11px] font-medium cursor-pointer"
              >
                {copiedError ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
                {copiedError ? L('Copiato', 'Copied') : L('Copia errore', 'Copy error')}
              </button>
              <button
                type="button"
                onClick={() => setMediaJob({ status: 'idle', progress_pct: 0, message: '' })}
                className="px-2.5 py-1 rounded-lg bg-white border border-zinc-300 text-zinc-700 text-[11px] cursor-pointer"
              >
                {L('Chiudi', 'Dismiss')}
              </button>
            </div>
          </div>
          <div className="max-h-40 overflow-y-auto p-2.5 rounded-xl bg-white border border-red-200 font-mono text-[11px] whitespace-pre-wrap break-all">
            {mediaJob.error || mediaJob.message || L('Errore durante la generazione.', 'Error during generation.')}
          </div>
        </div>
      )}

      {/* 3. QUICK GALLERY (4-5 MOST RECENT IMAGES DIRECTLY BELOW COMPOSER) */}
      <section className="space-y-2.5" aria-label={t('mediaQuickGallery')}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-zinc-600" />
            <h2 className="text-sm font-semibold text-zinc-900">{t('mediaQuickGallery')}</h2>
            <span className="text-[11px] text-zinc-500 font-mono">
              {quickItems.length}/{gallery.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onFetchGallery}
              disabled={loadingGallery}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-white border border-transparent hover:border-[#ECE9E2] cursor-pointer"
              title={t('refreshGallery')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingGallery ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setFullGalleryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium bg-white border border-[#E7E3DA] text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span>{t('mediaAllCreations')} ({gallery.length}) / {L('Confronta', 'Compare')}</span>
            </button>
          </div>
        </div>

        {quickItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#E7E3DA] bg-white/60 p-6 text-center space-y-1.5">
            <ImageIcon className="h-8 w-8 text-zinc-400 mx-auto" />
            <p className="text-xs font-medium text-zinc-700">{t('noImages')}</p>
            <p className="text-[11px] text-zinc-500">
              {L(
                'Scrivi un prompt sopra e premi Genera: le tue ultime 5 creazioni appariranno subito qui.',
                'Write a prompt above and click Generate: your latest 5 creations will appear right here.',
              )}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
            {quickItems.map(item => (
              <div
                key={item.id}
                onClick={() => setSelectedGalleryItem(item)}
                className="group relative rounded-2xl overflow-hidden border border-[#E7E3DA] bg-white hover:border-zinc-900/40 cursor-pointer transition-all shadow-xs flex flex-col"
              >
                <div className="aspect-square w-full bg-[#FBFAF7] overflow-hidden relative">
                  <img
                    src={withApiToken(getApi(item.url))}
                    alt={item.prompt}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/75 via-black/35 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onApplyImageAsReference(item);
                      }}
                      className="p-1.5 rounded-lg bg-white/90 hover:bg-white text-zinc-900 cursor-pointer"
                      title={t('mediaUseReference')}
                    >
                      <Wand2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        handleReusePrompt(item);
                      }}
                      className="p-1.5 rounded-lg bg-white/90 hover:bg-white text-zinc-900 cursor-pointer"
                      title={t('mediaReusePrompt')}
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <a
                      href={withApiToken(getApi(item.glb_url || item.url))}
                      download={item.glb_filename || item.filename}
                      onClick={e => e.stopPropagation()}
                      className="p-1.5 rounded-lg bg-white/90 hover:bg-white text-zinc-900"
                      title={L('Scarica', 'Download')}
                    >
                      <Download className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={e => onDeleteGalleryItem(item.id, e)}
                      className="p-1.5 rounded-lg bg-white/90 hover:bg-red-50 text-red-700 cursor-pointer"
                      title={t('delete')}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="p-2 space-y-0.5">
                  <div className="text-[10px] font-semibold text-zinc-500 truncate">{item.model_name || 'Diffuser'}</div>
                  <div className="text-[11px] text-zinc-800 line-clamp-1">{item.prompt}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. COLLAPSIBLE SECONDARY ADVANCED CONTROLS */}
      {showAdvancedMedia && (
        <section className="rounded-2xl border border-[#E7E3DA] bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F1EA] pb-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800">
              <SlidersHorizontal className="h-4 w-4 text-zinc-600" />
              <span>{t('mediaShowAdvanced')}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                const newS = { ...settings, default_image_model: selectedImageModel };
                setSettings(newS);
                onSaveGlobalSettings(newS);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                isDefaultModel
                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                  : 'bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA]'
              }`}
            >
              <Star className="h-3 w-3" />
              {isDefaultModel ? L('Modello Predefinito', 'Default Model') : L('Imposta Predefinito', 'Set as Default')}
            </button>
          </div>

          {/* Aspect ratio */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-700">{L('Proporzioni', 'Aspect Ratio')}</label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { id: '1:1', label: L('1:1 Quadrato', '1:1 Square'), desc: '1024×1024' },
                { id: '16:9', label: L('16:9 Orizzontale', '16:9 Landscape'), desc: '1280×720' },
                { id: '9:16', label: L('9:16 Verticale', '9:16 Portrait'), desc: '720×1280' },
                { id: '4:3', label: L('4:3 Classico', '4:3 Classic'), desc: '1152×864' },
                { id: '3:4', label: L('3:4 Poster', '3:4 Poster'), desc: '864×1152' },
              ].map(ar => (
                <button
                  key={ar.id}
                  type="button"
                  onClick={() => setAspectRatio(ar.id as any)}
                  className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                    aspectRatio === ar.id
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-[#FBFAF7] border-[#ECE9E2] text-zinc-700 hover:bg-white'
                  }`}
                >
                  <div className="font-semibold text-xs">{ar.label}</div>
                  <div className={`text-[10px] ${aspectRatio === ar.id ? 'text-zinc-300' : 'text-zinc-500'}`}>{ar.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Steps, Guidance, Seed */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-zinc-700">
                <span>{t('paramSteps')}:</span>
                <span className="font-semibold">{mediaSteps}</span>
              </div>
              <input
                type="range"
                min="4"
                max="60"
                step="1"
                value={mediaSteps}
                onChange={e => setMediaSteps(parseInt(e.target.value, 10))}
                className="w-full accent-zinc-900 h-1.5 bg-[#F3F1EA] rounded-lg cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs text-zinc-700">
                <span>{L('Guidance Scale:', 'Guidance Scale:')}</span>
                <span className="font-semibold">{mediaGuidance.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min="0"
                max="10"
                step="0.5"
                value={mediaGuidance}
                onChange={e => setMediaGuidance(parseFloat(e.target.value))}
                className="w-full accent-zinc-900 h-1.5 bg-[#F3F1EA] rounded-lg cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-zinc-700 block">{L('Seed (casuale se vuoto):', 'Seed (random if empty):')}</label>
              <input
                type="text"
                placeholder={L('es: 42', 'e.g. 42')}
                value={mediaSeed}
                onChange={e => setMediaSeed(e.target.value)}
                className="w-full bg-[#FBFAF7] border border-[#ECE9E2] rounded-lg px-2.5 py-1.5 text-xs text-zinc-800 focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          {/* LoRA */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-2 border-t border-[#F3F1EA]">
            <div className="sm:col-span-2 space-y-1">
              <label className="text-xs text-zinc-700 block">
                {L(`LoRA Opzionale (${loras.length} disponibili):`, `Optional LoRA (${loras.length} available):`)}
              </label>
              <select
                value={selectedLora}
                onChange={e => setSelectedLora(e.target.value)}
                className="w-full bg-[#FBFAF7] border border-[#ECE9E2] rounded-lg px-2.5 py-1.5 text-xs text-zinc-800 focus:outline-none focus:border-zinc-900"
              >
                <option value="">{L('Nessuna LoRA', 'No LoRA')}</option>
                {loras.map(l => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.size_mb} MB)
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-zinc-700">
                <span>{L('Peso LoRA:', 'LoRA Weight:')}</span>
                <span className="font-semibold">{loraScale.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.1"
                max="1.5"
                step="0.05"
                disabled={!selectedLora}
                value={loraScale}
                onChange={e => setLoraScale(parseFloat(e.target.value))}
                className="w-full accent-zinc-900 h-1.5 bg-[#F3F1EA] rounded-lg cursor-pointer disabled:opacity-40"
              />
            </div>
          </div>

          {/* Inpainting Mask when inputImage is active */}
          {inputImage && (
            <div className="pt-2 border-t border-[#F3F1EA] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-700">{L('Maschera Inpainting', 'Inpainting Mask')}</span>
                <span className="text-[11px] text-zinc-500">{L('Bianco = zona da rigenerare', 'White = region to regenerate')}</span>
              </div>
              {!maskImage ? (
                <div
                  onClick={() => maskInputRef.current?.click()}
                  className="border-2 border-dashed border-[#ECE9E2] hover:border-zinc-900/40 rounded-xl p-2.5 flex items-center justify-center gap-2 cursor-pointer text-xs text-zinc-600"
                >
                  <input ref={maskInputRef} type="file" accept="image/*" className="hidden" onChange={onMaskUpload} />
                  <Upload className="h-3.5 w-3.5" />
                  <span>{L('Carica maschera (bianco = rigenera)', 'Upload mask image (white = regenerate)')}</span>
                </div>
              ) : (
                <div className="p-2 rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <img src={maskImage} alt={L('Maschera', 'Mask')} className="h-9 w-9 object-cover rounded-lg" />
                    <span className="text-xs text-zinc-800 truncate">{maskImageName || L('Maschera attiva', 'Active mask')}</span>
                  </div>
                  <button type="button" onClick={onClearMaskImage} className="p-1 text-zinc-500 hover:text-red-600 cursor-pointer">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Model Discovery Bar */}
          <div className="pt-2 border-t border-[#F3F1EA]">
            <ModelDiscoverBar
              kind="image"
              getApi={getApi}
              hwLabel={serverGpuName}
              onImageModelSelected={(repoId, isTurbo) => {
                onFetchImageModels();
                handleModelDropdownChange(repoId);
                setMediaSteps(isTurbo ? 4 : 24);
                setMediaGuidance(isTurbo ? 0.0 : 5.5);
              }}
            />
          </div>

          <div className="p-3 rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] text-[11px] text-zinc-600 flex items-start gap-2">
            <Cpu className="h-4 w-4 text-zinc-600 shrink-0 mt-0.5" />
            <span>
              {computeBackend === 'colab'
                ? L(
                    'Esecuzione su Google Colab GPU con pesi salvati su Google Drive.',
                    'Runs on Google Colab GPU with model weights cached on Google Drive.',
                  )
                : L(
                    'Lo swap VRAM scarica automaticamente il modello chat durante la generazione immagini e lo ripristina al termine.',
                    'Dynamic VRAM swap temporarily unloads chat weights during image diffusion and restores them afterward.',
                  )}
            </span>
          </div>
        </section>
      )}

      {/* FULL SEARCHABLE GALLERY & COMPARE MODAL */}
      {fullGalleryOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setFullGalleryOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={t('gallery')}
        >
          <div
            className="max-w-5xl w-full bg-[#FBFAF7] border border-[#ECE9E2] rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90dvh]"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 border-b border-[#ECE9E2] bg-white flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-blue-700" />
                <h3 className="text-sm font-semibold text-zinc-900">
                  {t('gallery')} ({gallery.length} {t('creations')})
                </h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    value={galleryQuery}
                    onChange={e => setGalleryQuery(e.target.value)}
                    placeholder={t('searchGallery')}
                    className="pl-8 pr-2.5 py-1.5 rounded-lg border border-[#ECE9E2] bg-[#FBFAF7] text-xs text-zinc-800 w-44 sm:w-56"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCompareMode(v => !v);
                    setCompareIds([]);
                    setShowCompare(false);
                  }}
                  className={`p-1.5 rounded-lg cursor-pointer ${compareMode ? 'bg-blue-600 text-white' : 'text-zinc-600 hover:bg-[#F3F1EA]'}`}
                  title={t('compareToggle')}
                >
                  <Columns2 className="h-4 w-4" />
                </button>
                {compareItems.length === 2 && (
                  <button
                    type="button"
                    onClick={() => setShowCompare(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                  >
                    {t('compareBtn')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFullGalleryOpen(false)}
                  className="p-1.5 rounded-lg text-zinc-600 hover:bg-[#F3F1EA] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {compareMode && (
                <div className="mb-3 text-[11px] text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                  {t('compareHint')}
                </div>
              )}
              {filteredGallery.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  {gallery.length === 0 ? t('noImages') : t('noSearchResults')}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {filteredGallery.map(item => {
                    const isSel = compareIds.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        onClick={() => (compareMode ? toggleCompare(item.id) : setSelectedGalleryItem(item))}
                        className={`group rounded-xl overflow-hidden border bg-white cursor-pointer flex flex-col ${
                          isSel ? 'border-blue-600 ring-2 ring-blue-600' : 'border-[#ECE9E2]'
                        }`}
                      >
                        <div className="aspect-square w-full bg-[#FBFAF7] relative overflow-hidden">
                          {compareMode && isSel && (
                            <span className="absolute top-2 left-2 z-10 h-6 w-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
                              {compareIds.indexOf(item.id) + 1}
                            </span>
                          )}
                          <img
                            src={withApiToken(getApi(item.url))}
                            alt={item.prompt}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="p-3 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] text-zinc-500">
                            <span className="font-semibold text-blue-700">{item.model_name || 'Diffuser'}</span>
                            <span>{item.width}×{item.height}</span>
                          </div>
                          <p className="text-xs text-zinc-700 line-clamp-2">{item.prompt}</p>
                          <div className="flex items-center justify-between pt-1.5 border-t border-[#F3F1EA] text-[10px] text-zinc-500">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                handleReusePrompt(item);
                                setFullGalleryOpen(false);
                              }}
                              className="text-blue-700 hover:underline cursor-pointer"
                            >
                              {t('mediaReusePrompt')}
                            </button>
                            <button
                              type="button"
                              onClick={e => onDeleteGalleryItem(item.id, e)}
                              className="text-zinc-500 hover:text-red-700 p-1 cursor-pointer"
                              title={t('delete')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* LIGHTBOX MODAL */}
      {selectedGalleryItem && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          onClick={() => setSelectedGalleryItem(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-[#FBFAF7] border border-[#ECE9E2] rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90dvh]"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 border-b border-[#ECE9E2] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded text-xs font-semibold bg-blue-600/10 text-blue-700 border border-blue-600/30">
                  {selectedGalleryItem.model_name}
                </span>
                <span className="text-xs text-zinc-600">
                  {selectedGalleryItem.width} × {selectedGalleryItem.height} px
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGalleryItem(null)}
                className="p-1 rounded-lg text-zinc-600 hover:text-zinc-900 hover:bg-[#F3F1EA] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto flex items-center justify-center p-4 bg-black/50">
              <img
                src={withApiToken(getApi(selectedGalleryItem.url))}
                alt={selectedGalleryItem.prompt}
                className="max-h-[60dvh] max-w-full rounded-lg object-contain shadow-2xl"
              />
            </div>

            <div className="p-4 border-t border-[#ECE9E2] bg-white space-y-3">
              <div className="space-y-1">
                <span className="text-[11px] font-semibold uppercase text-zinc-500">{t('paramPrompt')}:</span>
                <p className="text-xs text-zinc-800 leading-relaxed max-h-20 overflow-y-auto">{selectedGalleryItem.prompt}</p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#ECE9E2] text-xs">
                <div className="flex items-center gap-3 text-[11px] text-zinc-600">
                  <span>{t('paramSteps')}: <strong className="text-zinc-800">{selectedGalleryItem.steps}</strong></span>
                  <span>{t('paramCfg')}: <strong className="text-zinc-800">{selectedGalleryItem.guidance}</strong></span>
                  {selectedGalleryItem.seed != null && (
                    <span>{t('paramSeed')}: <strong className="text-zinc-800">{selectedGalleryItem.seed}</strong></span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onApplyImageAsReference(selectedGalleryItem)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    {t('mediaUseReference')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReusePrompt(selectedGalleryItem)}
                    className="px-3 py-1.5 rounded-lg bg-[#F3F1EA] hover:bg-[#ECE9E2] text-xs text-zinc-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('mediaReusePrompt')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopy(selectedGalleryItem.prompt, 'modal-prompt')}
                    className="px-3 py-1.5 rounded-lg bg-[#F3F1EA] hover:bg-[#ECE9E2] text-xs text-zinc-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === 'modal-prompt' ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                    {L('Copia Prompt', 'Copy Prompt')}
                  </button>
                  <a
                    href={withApiToken(getApi(selectedGalleryItem.glb_url || selectedGalleryItem.url))}
                    download={selectedGalleryItem.glb_filename || selectedGalleryItem.filename}
                    className={`px-3 py-1.5 rounded-lg text-xs text-white font-medium flex items-center gap-1.5 ${selectedGalleryItem.glb_url ? 'bg-amber-600 hover:bg-amber-700' : 'bg-[#2563EB] hover:bg-blue-700'}`}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {selectedGalleryItem.glb_url ? L('Scarica .GLB', 'Download .GLB') : L('Scarica HD', 'Download HD')}
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2-IMAGE COMPARE MODAL */}
      {showCompare && compareItems.length === 2 && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowCompare(false)}
        >
          <div
            className="relative max-w-5xl w-full bg-[#FBFAF7] border border-[#ECE9E2] rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[92dvh]"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 border-b border-[#ECE9E2] flex items-center justify-between bg-white">
              <div className="flex items-center gap-2">
                <Columns2 className="h-5 w-5 text-blue-700" />
                <h3 className="text-base font-semibold text-zinc-900">{t('compareTitle')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCompare(false)}
                className="p-1 rounded-lg text-zinc-600 hover:text-zinc-900 hover:bg-[#F3F1EA] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {compareItems.map(it => (
                  <div key={it.id} className="space-y-2">
                    <div className="rounded-xl overflow-hidden border border-[#ECE9E2] bg-black/60">
                      <img
                        src={withApiToken(getApi(it.url))}
                        alt={it.prompt}
                        className="w-full max-h-[38dvh] object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-600">
                      <span className="px-1.5 py-0.5 rounded bg-blue-600/10 text-blue-700 border border-blue-600/30 font-semibold">
                        {it.model_name || 'Diffuser'}
                      </span>
                      <span>{new Date(it.created_at).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[#ECE9E2] bg-white divide-y divide-[#ECE9E2] overflow-hidden">
                {compareRows(compareItems[0], compareItems[1]).map(row => (
                  <div
                    key={row.label}
                    className={`grid grid-cols-[90px_1fr_1fr] gap-2 px-3 py-2 text-[11px] ${row.changed ? 'bg-amber-500/10' : ''}`}
                  >
                    <span className="font-semibold text-zinc-600 uppercase text-[10px] pt-0.5">{row.label}</span>
                    <span className="text-zinc-800 break-words whitespace-pre-wrap">{row.a}</span>
                    <span className={`break-words whitespace-pre-wrap ${row.changed ? 'text-amber-800 font-medium' : 'text-zinc-800'}`}>
                      {row.b}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-zinc-500">{t('diffLegend')}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
