/**
 * Bridge TypeScript verso `LocalLlmBridge.kt` (Google AI Edge LiteRT-LM on-device su Android).
 * Esposto tramite `window.OmniLocalDevice` solo dentro l'APK Android di OmniLocal.
 */

export interface LocalLlmStatus {
  available: boolean;
  loaded: boolean;
  loading: boolean;
  busy: boolean;
  modelName: string;
  backend: string;
  error?: string;
}

export interface LocalLlmModelItem {
  name: string;
  sizeBytes: number;
  sizeGb: number;
  loaded: boolean;
}

export interface LocalLlmImportEvent {
  name?: string;
  copiedBytes?: number;
  totalBytes?: number;
  pct?: number;
  done: boolean;
  sizeBytes?: number;
  error?: string;
}

interface OmniLocalDeviceLlmApi {
  localLlmStatus?: () => string;
  localLlmListModels?: () => string;
  localLlmPickModel?: () => void;
  localLlmLoadModel?: (fileName: string, backend?: string) => void;
  localLlmUnloadModel?: () => void;
  localLlmDeleteModel?: (fileName: string) => boolean;
  localLlmSendMessage?: (prompt: string, systemPrompt: string, resetConversation: boolean) => void;
  localLlmStop?: () => void;
}

function getDeviceApi(): OmniLocalDeviceLlmApi | null {
  const w = typeof window !== 'undefined' ? (window as any) : null;
  const api = w?.OmniLocalDevice as OmniLocalDeviceLlmApi | undefined;
  return api && typeof api.localLlmStatus === 'function' ? api : null;
}

export function isLocalLlmSupported(): boolean {
  return Boolean(getDeviceApi());
}

export function getLocalLlmStatus(): LocalLlmStatus {
  const api = getDeviceApi();
  if (!api?.localLlmStatus) {
    return { available: false, loaded: false, loading: false, busy: false, modelName: '', backend: '' };
  }
  try {
    return JSON.parse(api.localLlmStatus()) as LocalLlmStatus;
  } catch {
    return { available: false, loaded: false, loading: false, busy: false, modelName: '', backend: '' };
  }
}

export function listLocalLlmModels(): LocalLlmModelItem[] {
  const api = getDeviceApi();
  if (!api?.localLlmListModels) return [];
  try {
    return JSON.parse(api.localLlmListModels()) as LocalLlmModelItem[];
  } catch {
    return [];
  }
}

export function pickLocalLlmModel(): void {
  getDeviceApi()?.localLlmPickModel?.();
}

export function loadLocalLlmModel(fileName: string, backend: 'gpu' | 'cpu' = 'gpu'): void {
  getDeviceApi()?.localLlmLoadModel?.(fileName, backend);
}

export function unloadLocalLlmModel(): void {
  getDeviceApi()?.localLlmUnloadModel?.();
}

export function deleteLocalLlmModel(fileName: string): boolean {
  return Boolean(getDeviceApi()?.localLlmDeleteModel?.(fileName));
}

export function stopLocalLlmGeneration(): void {
  getDeviceApi()?.localLlmStop?.();
}

export function runLocalLlmPrompt(
  prompt: string,
  options: {
    systemPrompt?: string;
    resetConversation?: boolean;
    onChunk: (delta: string) => void;
    onDone: (meta: { elapsedMs?: number; chars?: number; cancelled?: boolean; modelName?: string; backend?: string }) => void;
    onError: (err: string) => void;
  },
): () => void {
  const api = getDeviceApi();
  if (!api?.localLlmSendMessage) {
    options.onError(
      (() => { try { return localStorage.getItem('omnilocal-lang') === 'it'; } catch { return false; } })()
        ? 'Motore LiteRT-LM on-device disponibile solo dentro l’app Android Omniko.'
        : 'On-device LiteRT-LM engine is only available inside the Omniko Android app.',
    );
    return () => {};
  }

  let finished = false;
  const cleanup = () => {
    window.removeEventListener('omnilocal:local-llm-chunk', handleChunk as EventListener);
    window.removeEventListener('omnilocal:local-llm-done', handleDone as EventListener);
    window.removeEventListener('omnilocal:local-llm-error', handleError as EventListener);
  };

  const handleChunk = (e: CustomEvent) => {
    if (finished) return;
    const delta = String(e.detail?.delta ?? '');
    if (delta) options.onChunk(delta);
  };
  const handleDone = (e: CustomEvent) => {
    if (finished) return;
    finished = true;
    cleanup();
    options.onDone(e.detail || {});
  };
  const handleError = (e: CustomEvent) => {
    if (finished) return;
    finished = true;
    cleanup();
    options.onError(
      String(
        e.detail?.error ||
          ((() => { try { return localStorage.getItem('omnilocal-lang') === 'it'; } catch { return false; } })()
            ? 'Errore generazione on-device.'
            : 'On-device generation error.'),
      ),
    );
  };

  window.addEventListener('omnilocal:local-llm-chunk', handleChunk as EventListener);
  window.addEventListener('omnilocal:local-llm-done', handleDone as EventListener);
  window.addEventListener('omnilocal:local-llm-error', handleError as EventListener);

  api.localLlmSendMessage(prompt, options.systemPrompt || '', Boolean(options.resetConversation));
  return () => {
    finished = true;
    cleanup();
    api.localLlmStop?.();
  };
}
