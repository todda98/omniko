import React, { useEffect, useRef, useState } from 'react';
import type { AppTab, GalleryItem, ImageModel, MediaJobStatus } from '../types';
import type { ApiUrlResolver } from '../lib/api';
import { ensureNotificationPermission, notifyCompletion } from '../lib/notifications';
import { rememberMediaTicket, withApiToken } from '../lib/server';
import { pickLang } from '../lib/i18n';
import {
  isMediaJobBusyUi,
  isMediaJobGpuActive,
  parseCancelResponse,
  parseGenerateResponse,
  shouldAcceptPollResponse,
  shouldNotifyJobCompletion,
} from '../lib/mediaStudioState';

export interface MediaBusyNotice {
  message: string;
  activeJob: MediaJobStatus | null;
}

export function useMediaStudio(
  getApi: ApiUrlResolver,
  serverGpuName: string,
  setActiveTab: (tab: AppTab) => void,
) {
  const [imageModels, setImageModels] = useState<ImageModel[]>([]);
  const [selectedImageModel, setSelectedImageModel] = useState<string>('FLUX.2-klein-9B');
  const [imagePrompt, setImagePrompt] = useState<string>('');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16' | '4:3' | '3:4'>('1:1');
  const [mediaSteps, setMediaSteps] = useState<number>(20);
  const [mediaGuidance, setMediaGuidance] = useState<number>(4.0);
  const [mediaSeed, setMediaSeed] = useState<string>('');
  const [mediaJob, setMediaJob] = useState<MediaJobStatus>({
    status: 'idle',
    progress_pct: 0,
    message: '',
  });
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [selectedGalleryItem, setSelectedGalleryItem] = useState<GalleryItem | null>(null);
  const [showAdvancedMedia, setShowAdvancedMedia] = useState(false);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [inputImage, setInputImage] = useState<string | null>(null);
  const [inputImageName, setInputImageName] = useState<string | null>(null);
  const [inputImageDenoise, setInputImageDenoise] = useState<number>(1.0);
  // Fase 5.3: inpainting — maschera (bianco = zona da rigenerare)
  const [maskImage, setMaskImage] = useState<string | null>(null);
  const [maskImageName, setMaskImageName] = useState<string | null>(null);
  const maskInputRef = useRef<HTMLInputElement | null>(null);
  const [isEnhancingPrompt, setIsEnhancingPrompt] = useState(false);
  const [copiedError, setCopiedError] = useState(false);
  const [loras, setLoras] = useState<Array<{ id: string; name: string; filename: string; size_mb: number }>>([]);
  const [selectedLora, setSelectedLora] = useState<string>('');
  const [loraScale, setLoraScale] = useState<number>(0.8);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busyNotice, setBusyNotice] = useState<MediaBusyNotice | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [computeBackend, setComputeBackendState] = useState<'local' | 'colab'>(() => {
    try {
      return localStorage.getItem('omnilocal_media_backend') === 'colab' ? 'colab' : 'local';
    } catch {
      return 'local';
    }
  });
  const [useDriveCache, setUseDriveCacheState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('omnilocal_media_drive_cache') !== 'off';
    } catch {
      return true;
    }
  });
  const [colabStatus, setColabStatus] = useState<{
    daemon_listening: boolean;
    browser_connected: boolean;
    tools_count: number;
  }>({ daemon_listening: false, browser_connected: false, tools_count: 0 });
  const [colabConnecting, setColabConnecting] = useState(false);

  const setComputeBackend = (next: 'local' | 'colab') => {
    setComputeBackendState(next);
    try {
      localStorage.setItem('omnilocal_media_backend', next);
    } catch {}
  };

  const setUseDriveCache = (next: boolean) => {
    setUseDriveCacheState(next);
    try {
      localStorage.setItem('omnilocal_media_drive_cache', next ? 'on' : 'off');
    } catch {}
  };

  const fetchColabStatus = async () => {
    try {
      const r = await fetch(getApi('/api/integrations/colab/status'));
      if (r.ok) {
        const d = await r.json();
        setColabStatus({
          daemon_listening: Boolean(d.daemon_listening),
          browser_connected: Boolean(d.browser_connected),
          tools_count: Number(d.tools_count || 0),
        });
      }
    } catch {
      // ignore on Core-only servers
    }
  };

  const handleConnectColab = async () => {
    if (colabConnecting) return;
    setColabConnecting(true);
    setRequestError(null);
    try {
      const r = await fetch(getApi('/api/integrations/colab/connect'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ open_browser: true }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
      setColabStatus({
        daemon_listening: Boolean(d.daemon_listening),
        browser_connected: Boolean(d.browser_connected),
        tools_count: Number(d.tools_count || 0),
      });
      if (!d.browser_connected) {
        setRequestError(
          pickLang(
            'Daemon Colab attivo, ma la scheda Google Colab non ha completato il collegamento entro 60s. Accedi a Google Colab nel browser (imposta GPU L4/A100/T4) e clicca di nuovo "Apri Colab & Collega".',
            'Colab daemon is active, but the Google Colab tab did not finish connecting within 60s. Sign into Google Colab in your browser (select L4/A100/T4 GPU) and click "Open Colab & Connect" again.',
          ),
        );
      }
    } catch (err: any) {
      setRequestError(pickLang(`Errore collegamento Google Colab: ${String(err?.message || err)}`, `Google Colab connection error: ${String(err?.message || err)}`));
    } finally {
      setColabConnecting(false);
    }
  };

  // Identita' richieste / protezione polling e risposte fuori ordine (OL-07).
  const notifiedJobIdsRef = useRef<Set<string>>(new Set());
  const trackedJobIdRef = useRef<string | null>(null);
  const pollInFlightRef = useRef(false);
  const pollSeqRef = useRef(0);
  const latestAppliedSeqRef = useRef(0);
  const serverEpochRef = useRef(0);

  // Se cambia server (nuovo getApi), invalida risposte tardive del server precedente.
  useEffect(() => {
    serverEpochRef.current += 1;
    trackedJobIdRef.current = null;
    pollInFlightRef.current = false;
  }, [getApi]);

  const mergeScannedDiffusionModels = (diffusionModels: any[]) => {
    setImageModels(prev => {
      const existingIds = new Set(prev.map(p => p.id));
      const newScanned = diffusionModels
        .filter((m: any) => !existingIds.has(m.name) && !existingIds.has(m.path))
        .map((m: any) => ({
          id: m.path,
          name: m.name.replace(/\.(safetensors|ckpt)$/i, ''),
          badge: pickLang('Locale', 'Local'),
          family: pickLang('Rilevato', 'Detected'),
          description: pickLang(`Pesi rilevati sul disco (${m.size_gb} GB): ${m.path}`, `Weights found on disk (${m.size_gb} GB): ${m.path}`),
          vram_mb: Math.round(m.size_gb * 1024),
          default_steps: 20,
          default_guidance: 4.0,
          recommended: false,
          tags: [pickLang('Locale', 'Local'), 'Auto-Scan'],
          is_cached: true,
          cached_gb: m.size_gb,
          total_gb: m.size_gb,
          cache_pct: 100,
        }));
      return [...prev, ...newScanned];
    });
  };

  const fetchImageModels = async () => {
    try {
      const [mRes, lRes] = await Promise.all([
        fetch(getApi('/api/media/models')),
        fetch(getApi('/api/media/loras')).catch(() => null),
      ]);
      if (mRes.ok) {
        const data = await mRes.json();
        if (data.models && data.models.length > 0) {
          setImageModels(data.models);
        }
      }
      if (lRes && lRes.ok) {
        const lData = await lRes.json();
        setLoras(lData.loras || []);
      }
      void fetchColabStatus();
    } catch (e) {
      console.error('Errore caricamento modelli immagine:', e);
    }
  };

  const fetchGallery = async () => {
    try {
      setLoadingGallery(true);
      const res = await fetch(getApi('/api/media/gallery'));
      if (res.ok) {
        const data = await res.json();
        setGallery(data.images || []);
        // Spec Fase 1.4: memorizza i ticket HMAC per gli <img> della galleria
        for (const img of data.images || []) {
          if (img?.filename && img?.file_ticket) {
            rememberMediaTicket(img.filename, img.file_ticket, img.file_ticket_expires_at || 0);
          }
        }
      }
    } catch (e) {
      console.error('Errore caricamento galleria:', e);
    } finally {
      setLoadingGallery(false);
    }
  };

  const pollMediaStatus = async (options?: { force?: boolean; adoptActive?: boolean }) => {
    if (pollInFlightRef.current && !options?.force) return;
    const reqEpoch = serverEpochRef.current;
    const reqSeq = ++pollSeqRef.current;
    const trackedId = options?.adoptActive ? null : trackedJobIdRef.current;

    pollInFlightRef.current = true;
    try {
      let res: Response;
      if (trackedId) {
        res = await fetch(getApi(`/api/media/jobs/${encodeURIComponent(trackedId)}`));
        if (res.status === 404) {
          res = await fetch(getApi('/api/media/status'));
        }
      } else {
        res = await fetch(getApi('/api/media/status'));
      }
      if (!res.ok) return;

      const data: MediaJobStatus = await res.json();
      if (
        !shouldAcceptPollResponse({
          reqSeq,
          latestAppliedSeq: latestAppliedSeqRef.current,
          reqEpoch,
          currentEpoch: serverEpochRef.current,
          trackedJobId: trackedJobIdRef.current,
          incomingJob: data,
          adoptActive: options?.adoptActive,
        })
      ) {
        return;
      }

      latestAppliedSeqRef.current = reqSeq;
      if (options?.adoptActive && data.job_id) {
        trackedJobIdRef.current = data.job_id;
      } else if (!trackedJobIdRef.current && isMediaJobGpuActive(data.status) && data.job_id) {
        trackedJobIdRef.current = data.job_id;
      }

      setMediaJob(data);
      if (isMediaJobGpuActive(data.status)) {
        setBusyNotice(null);
      }

      if (data.status === 'done') {
        fetchGallery();
        if (shouldNotifyJobCompletion(data, notifiedJobIdsRef.current)) {
          void notifyCompletion(
            pickLang('Immagine pronta', 'Image ready'),
            data.message || pickLang('La generazione in Media Studio è completata.', 'Media Studio generation is complete.'),
          );
        }
      }
    } catch (e) {
      console.error('Errore polling media status:', e);
    } finally {
      if (reqEpoch === serverEpochRef.current) {
        pollInFlightRef.current = false;
      }
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setInputImage(reader.result as string);
        setInputImageName(file.name);
      };
      reader.readAsDataURL(file);
    }
  };

  const clearInputImage = () => {
    setInputImage(null);
    setInputImageName(null);
    setMaskImage(null);
    setMaskImageName(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (maskInputRef.current) {
      maskInputRef.current.value = '';
    }
  };

  const handleMaskUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setMaskImage(reader.result as string);
        setMaskImageName(file.name);
      };
      reader.readAsDataURL(file);
    }
  };

  const clearMaskImage = () => {
    setMaskImage(null);
    setMaskImageName(null);
    if (maskInputRef.current) {
      maskInputRef.current.value = '';
    }
  };

  const selectImageModel = (modelId: string) => {
    setSelectedImageModel(modelId);
    const found = imageModels.find(m => m.id === modelId);
    if (found) {
      setMediaSteps(found.default_steps);
      setMediaGuidance(found.default_guidance);
      if (found.colab_only && computeBackend !== 'colab') {
        setComputeBackend('colab');
      }
    }
  };

  const reusePromptFromItem = (item: GalleryItem) => {
    if (item?.prompt) {
      setImagePrompt(item.prompt);
    }
    if (item?.model_id && imageModels.some(m => m.id === item.model_id)) {
      selectImageModel(item.model_id);
    }
    setSelectedGalleryItem(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const applyImageAsReference = (item: GalleryItem) => {
    setInputImage(withApiToken(getApi(item.url)));
    setInputImageName(item.filename);
    setSelectedGalleryItem(null);
    setActiveTab('media');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEnhancePrompt = async () => {
    if (!imagePrompt.trim() || isEnhancingPrompt) return;
    try {
      setIsEnhancingPrompt(true);
      const res = await fetch(getApi('/api/media/enhance-prompt'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: imagePrompt.trim(), target_model: selectedImageModel }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.enhanced_prompt) {
          setImagePrompt(data.enhanced_prompt);
        }
      } else {
        const err = await res.json();
        alert(err.detail || pickLang('Impossibile migliorare il prompt in questo momento.', 'Unable to enhance prompt right now.'));
      }
    } catch (e) {
      console.error('Errore miglioramento prompt:', e);
    } finally {
      setIsEnhancingPrompt(false);
    }
  };

  const handleGenerateImage = async () => {
    const selectedCfg = imageModels.find(m => m.id === selectedImageModel);
    const is3dModel = selectedCfg?.media_type === '3d' || selectedImageModel === 'Hunyuan3D-2';
    const effectivePrompt =
      imagePrompt.trim() || (is3dModel && inputImage ? pickLang('Foto -> Modello 3D .GLB (Hunyuan3D-2)', 'Photo -> 3D .GLB Model (Hunyuan3D-2)') : '');
    if (!effectivePrompt || isMediaJobBusyUi(mediaJob.status)) return;
    void ensureNotificationPermission();

    const prevJob = mediaJob;
    const reqEpoch = serverEpochRef.current;
    const reqSeq = ++pollSeqRef.current;
    setBusyNotice(null);
    setRequestError(null);
    const effectiveBackend: 'local' | 'colab' = selectedCfg?.colab_only ? 'colab' : computeBackend;
    const targetGpuLabel = effectiveBackend === 'colab' ? 'Google Colab GPU (Drive)' : serverGpuName;

    setMediaJob({
      job_id: null,
      status: 'submitting',
      progress_pct: 0,
      message: is3dModel
        ? pickLang(`Invio richiesta Foto -> 3D .GLB su ${targetGpuLabel}...`, `Sending Photo -> 3D .GLB request to ${targetGpuLabel}...`)
        : maskImage && inputImage
        ? pickLang(`Invio richiesta inpainting su ${targetGpuLabel}...`, `Sending inpainting request to ${targetGpuLabel}...`)
        : inputImage
        ? pickLang(`Invio richiesta modifica immagine su ${targetGpuLabel}...`, `Sending image-edit request to ${targetGpuLabel}...`)
        : pickLang(`Invio richiesta generazione su ${targetGpuLabel}...`, `Sending generation request to ${targetGpuLabel}...`),
    });

    try {
      const payload = {
        prompt: effectivePrompt,
        model_id: selectedImageModel,
        aspect_ratio: aspectRatio,
        steps: mediaSteps,
        guidance: mediaGuidance,
        seed: mediaSeed.trim() ? parseInt(mediaSeed.trim(), 10) : null,
        input_image: inputImage,
        denoise: inputImage ? inputImageDenoise : 1.0,
        mask_image: inputImage && maskImage ? maskImage : null,
        lora: selectedLora || null,
        lora_scale: selectedLora ? loraScale : null,
        compute_backend: effectiveBackend,
        use_drive_cache: useDriveCache,
      };

      const res = await fetch(getApi('/api/media/generate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let body: any = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }

      if (reqEpoch !== serverEpochRef.current) return;

      const outcome = parseGenerateResponse(res.ok, res.status, body);
      latestAppliedSeqRef.current = Math.max(latestAppliedSeqRef.current, reqSeq);

      if (outcome.kind === 'accepted') {
        trackedJobIdRef.current = outcome.jobId;
        setMediaJob(outcome.job);
      } else if (outcome.kind === 'busy') {
        // Mantieni intatti prompt e parametri; offri "Vedi lavoro attivo" senza falso successo.
        setMediaJob(prevJob.status === 'submitting' ? { status: 'idle', progress_pct: 0, message: '' } : prevJob);
        setBusyNotice({
          message: outcome.message,
          activeJob: outcome.activeJob,
        });
      } else {
        setMediaJob(prevJob.status === 'submitting' ? { status: 'idle', progress_pct: 0, message: '' } : prevJob);
        setRequestError(outcome.message);
      }
    } catch (e) {
      console.error('Errore generazione immagine:', e);
      if (reqEpoch !== serverEpochRef.current) return;
      setMediaJob(prevJob.status === 'submitting' ? { status: 'idle', progress_pct: 0, message: '' } : prevJob);
      setRequestError(
        pickLang(
          'Connessione al server assente o interrotta. Prompt e parametri sono stati conservati.',
          'Server connection missing or lost. Your prompt and parameters were kept.',
        ),
      );
    }
  };

  const handleViewActiveJob = async () => {
    const knownActive = busyNotice?.activeJob || null;
    setBusyNotice(null);
    setRequestError(null);
    if (knownActive) {
      if (knownActive.job_id) {
        trackedJobIdRef.current = knownActive.job_id;
      }
      setMediaJob(knownActive);
    }
    await pollMediaStatus({ force: true, adoptActive: true });
  };

  const handleCancelMedia = async () => {
    if (mediaJob.status === 'cancelling' || mediaJob.status === 'submitting') return;
    const prevJob = mediaJob;
    const targetJobId = mediaJob.job_id || trackedJobIdRef.current;
    const reqEpoch = serverEpochRef.current;
    const reqSeq = ++pollSeqRef.current;

    setRequestError(null);
    setMediaJob({
      ...prevJob,
      status: 'cancelling',
      message: pickLang('Annullamento richiesto...', 'Cancellation requested...'),
    });

    try {
      const cancelPath = targetJobId
        ? `/api/media/cancel?job_id=${encodeURIComponent(targetJobId)}`
        : '/api/media/cancel';
      const res = await fetch(getApi(cancelPath), { method: 'POST' });

      let body: any = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }

      if (reqEpoch !== serverEpochRef.current) return;

      const outcome = parseCancelResponse(res.ok, res.status, body);
      latestAppliedSeqRef.current = Math.max(latestAppliedSeqRef.current, reqSeq);

      if (outcome.kind === 'cancelled') {
        if (!targetJobId || trackedJobIdRef.current === targetJobId) {
          trackedJobIdRef.current = null;
        }
        setMediaJob(outcome.job);
      } else {
        setMediaJob(prevJob);
        setRequestError(outcome.message);
      }
    } catch (e) {
      console.error('Errore annullamento operazione media:', e);
      if (reqEpoch !== serverEpochRef.current) return;
      setMediaJob(prevJob);
      setRequestError(pickLang('Impossibile contattare il server per annullare la generazione.', 'Unable to reach server to cancel generation.'));
    }
  };

  const handleDeleteGalleryItem = async (imgId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm(pickLang('Vuoi eliminare questa immagine dalla galleria?', 'Delete this image from the gallery?'))) return;
    try {
      const res = await fetch(getApi(`/api/media/gallery/${imgId}`), {
        method: 'DELETE',
      });
      if (res.ok) {
        if (selectedGalleryItem?.id === imgId) {
          setSelectedGalleryItem(null);
        }
        fetchGallery();
      }
    } catch (e) {
      console.error('Errore eliminazione immagine:', e);
    }
  };

  return {
    imageModels,
    setImageModels,
    selectedImageModel,
    setSelectedImageModel,
    selectImageModel,
    reusePromptFromItem,
    imagePrompt,
    setImagePrompt,
    aspectRatio,
    setAspectRatio,
    mediaSteps,
    setMediaSteps,
    mediaGuidance,
    setMediaGuidance,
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
    setInputImage,
    inputImageName,
    setInputImageName,
    inputImageDenoise,
    setInputImageDenoise,
    maskImage,
    maskImageName,
    maskInputRef,
    handleMaskUpload,
    clearMaskImage,
    isEnhancingPrompt,
    copiedError,
    setCopiedError,
    loras,
    selectedLora,
    setSelectedLora,
    loraScale,
    setLoraScale,
    fileInputRef,
    fetchImageModels,
    mergeScannedDiffusionModels,
    fetchGallery,
    pollMediaStatus,
    handleImageUpload,
    clearInputImage,
    applyImageAsReference,
    handleEnhancePrompt,
    handleGenerateImage,
    handleCancelMedia,
    handleViewActiveJob,
    busyNotice,
    setBusyNotice,
    requestError,
    setRequestError,
    handleDeleteGalleryItem,
    computeBackend,
    setComputeBackend,
    useDriveCache,
    setUseDriveCache,
    colabStatus,
    colabConnecting,
    fetchColabStatus,
    handleConnectColab,
  };
}
