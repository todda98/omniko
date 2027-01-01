import { useEffect, useState } from 'react';
import { Cpu, Download, Loader2, Play, Square, Trash2, Upload } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import {
  deleteLocalLlmModel,
  getLocalLlmStatus,
  isLocalLlmSupported,
  listLocalLlmModels,
  loadLocalLlmModel,
  pickLocalLlmModel,
  unloadLocalLlmModel,
  type LocalLlmImportEvent,
  type LocalLlmModelItem,
  type LocalLlmStatus,
} from '../lib/localLlm';

interface LocalPhoneModelCardProps {
  onEngineModeChange?: (enabled: boolean) => void;
  phoneLocalActive?: boolean;
}

export function LocalPhoneModelCard({ onEngineModeChange, phoneLocalActive }: LocalPhoneModelCardProps) {
  const { L } = useI18n();
  const supported = isLocalLlmSupported();
  const [status, setStatus] = useState<LocalLlmStatus>(() => getLocalLlmStatus());
  const [models, setModels] = useState<LocalLlmModelItem[]>(() => listLocalLlmModels());
  const [importState, setImportState] = useState<LocalLlmImportEvent | null>(null);
  const [backendPref, setBackendPref] = useState<'gpu' | 'cpu'>('gpu');
  const [localToggle, setLocalToggle] = useState<boolean>(() => {
    try {
      return localStorage.getItem('omnilocal_phone_local_llm') === '1';
    } catch {
      return false;
    }
  });
  const effectivePhoneActive = phoneLocalActive ?? localToggle;

  const handleTogglePhoneLocal = (next: boolean) => {
    setLocalToggle(next);
    try {
      localStorage.setItem('omnilocal_phone_local_llm', next ? '1' : '0');
    } catch {}
    onEngineModeChange?.(next);
  };

  const refresh = () => {
    setStatus(getLocalLlmStatus());
    setModels(listLocalLlmModels());
  };

  useEffect(() => {
    if (!supported) return;
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail) setStatus(detail as LocalLlmStatus);
      setModels(listLocalLlmModels());
    };
    const onImport = (e: Event) => {
      const detail = (e as CustomEvent).detail as LocalLlmImportEvent | undefined;
      if (!detail) return;
      setImportState(detail);
      if (detail.done || detail.error) {
        setModels(listLocalLlmModels());
      }
    };
    window.addEventListener('omnilocal:local-llm-status', onStatus);
    window.addEventListener('omnilocal:local-llm-import', onImport);
    refresh();
    return () => {
      window.removeEventListener('omnilocal:local-llm-status', onStatus);
      window.removeEventListener('omnilocal:local-llm-import', onImport);
    };
  }, [supported]);

  if (!supported) {
    return (
      <div className="rounded-2xl border border-[#ECE9E2] bg-white p-4 text-xs text-zinc-600 flex items-center gap-2.5">
        <Cpu className="h-4 w-4 text-zinc-500 shrink-0" />
        <span>
          <strong>{L('Modelli On-Device (LiteRT-LM):', 'On-Device Models (LiteRT-LM):')}</strong>{' '}
          {L(
            "disponibile dentro l'APK Android di Omniko (es. MedGemma 2 E4B .litertlm su Galaxy S25 Ultra, 100% offline).",
            'available inside the Omniko Android APK (e.g. MedGemma 2 E4B .litertlm on Galaxy S25 Ultra, 100% offline).',
          )}
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-emerald-500/35 bg-emerald-50/40 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
            <Cpu className="h-4 w-4 text-emerald-700" />
            <span>{L('Motore On-Device Telefono (LiteRT-LM)', 'On-Device Phone Engine (LiteRT-LM)')}</span>
          </div>
          <p className="text-[11px] text-zinc-600">
            {L('Esegui modelli ', 'Run ')}
            <code className="font-mono">.litertlm</code>{' '}
            {L('(es. ', '(e.g. ')}
            <strong>MedGemma 2 E4B</strong>
            {L(') direttamente sullo smartphone, anche senza PC né internet.', ') directly on your phone, with no PC or internet required.')}
          </p>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 border ${
            status.loaded
              ? 'bg-emerald-500/15 text-emerald-800 border-emerald-500/35'
              : status.loading
                ? 'bg-amber-500/15 text-amber-800 border-amber-500/35'
                : 'bg-white text-zinc-600 border-[#ECE9E2]'
          }`}
        >
          {status.loading ? L('Caricamento...', 'Loading...') : status.loaded ? L(`Attivo (${status.backend})`, `Active (${status.backend})`) : L('Inattivo', 'Idle')}
        </span>
      </div>

      <label className="flex items-center justify-between gap-2 rounded-xl bg-white border border-[#ECE9E2] px-3 py-2 cursor-pointer">
        <span className="text-xs font-medium text-zinc-800">
          {L('Usa il modello del telefono per la chat (offline / privato)', 'Use phone model for chat (offline / private)')}
        </span>
        <input
          type="checkbox"
          checked={Boolean(effectivePhoneActive)}
          onChange={e => handleTogglePhoneLocal(e.target.checked)}
        />
      </label>

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => pickLocalLlmModel()}
          className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Upload className="h-3.5 w-3.5" />
          {L('Importa file .litertlm', 'Import .litertlm file')}
        </button>

        <div className="inline-flex rounded-xl border border-[#ECE9E2] bg-white p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setBackendPref('gpu')}
            className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
              backendPref === 'gpu' ? 'bg-emerald-600 text-white' : 'text-zinc-600'
            }`}
          >
            GPU
          </button>
          <button
            type="button"
            onClick={() => setBackendPref('cpu')}
            className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
              backendPref === 'cpu' ? 'bg-emerald-600 text-white' : 'text-zinc-600'
            }`}
          >
            CPU
          </button>
        </div>

        {status.loaded && (
          <button
            type="button"
            onClick={() => unloadLocalLlmModel()}
            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-zinc-100 border border-[#ECE9E2] text-zinc-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Square className="h-3 w-3" />
            {L('Scarica', 'Unload')}
          </button>
        )}
      </div>

      {importState && !importState.done && !importState.error && (
        <div className="rounded-xl bg-white border border-amber-300 px-3 py-2 text-[11px] text-amber-900 space-y-1">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-semibold">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {L(`Importazione ${importState.name}...`, `Importing ${importState.name}...`)}
            </span>
            <span>{importState.pct ?? 0}%</span>
          </div>
          <div className="h-1.5 bg-amber-100 rounded-full overflow-hidden">
            <div className="h-full bg-amber-500 transition-all" style={{ width: `${importState.pct ?? 0}%` }} />
          </div>
        </div>
      )}

      {(importState?.error || status.error) && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[11px] text-red-700">
          {importState?.error || status.error}
        </div>
      )}

      {models.length === 0 ? (
        <div className="rounded-xl bg-white border border-dashed border-[#D8D3C8] p-3 text-[11px] text-zinc-600 flex items-center gap-2">
          <Download className="h-4 w-4 text-zinc-400 shrink-0" />
          <span>
            {L('Nessun modello importato. Tocca ', 'No models imported yet. Tap ')}
            <strong>{L('Importa file .litertlm', 'Import .litertlm file')}</strong>
            {L(' e scegli il file scaricato (es. ', ' and pick your downloaded file (e.g. ')}
            <code className="font-mono">medgemma-2-e4b-it.litertlm</code>).
          </span>
        </div>
      ) : (
        <div className="space-y-1.5">
          {models.map(m => (
            <div
              key={m.name}
              className="rounded-xl bg-white border border-[#ECE9E2] px-3 py-2 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-900 truncate">{m.name}</div>
                <div className="text-[10px] text-zinc-500">{m.sizeGb.toFixed(2)} GB</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {m.loaded ? (
                  <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-800 text-[10px] font-bold">
                    {L('Caricato', 'Loaded')}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={status.loading}
                    onClick={() => loadLocalLlmModel(m.name, backendPref)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Play className="h-3 w-3" />
                    {L('Carica', 'Load')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (deleteLocalLlmModel(m.name)) refresh();
                  }}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                  title={L('Elimina modello dal telefono', 'Delete model from phone')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
