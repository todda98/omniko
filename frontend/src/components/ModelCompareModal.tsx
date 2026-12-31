import { useState } from 'react';
import { Columns2, Play, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

export interface CompareModelOption {
  id: string;
  label: string;
}

interface CompareResult {
  text: string;
  ms: number;
  tokens: number;
  tokPerSec: number;
  error?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  getApi: (path: string) => string;
  models: CompareModelOption[];
}

export function ModelCompareModal({ open, onClose, getApi, models }: Props) {
  const { L } = useI18n();
  const [prompt, setPrompt] = useState('');
  const [modelA, setModelA] = useState(models[0]?.id || '');
  const [modelB, setModelB] = useState(models[1]?.id || models[0]?.id || '');
  const [resA, setResA] = useState<CompareResult | null>(null);
  const [resB, setResB] = useState<CompareResult | null>(null);
  const [running, setRunning] = useState(false);

  if (!open) return null;

  const callOne = async (model: string): Promise<CompareResult> => {
    const t0 = performance.now();
    try {
      const r = await fetch(getApi('/v1/chat/completions'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model || undefined,
          messages: [{ role: 'user', content: prompt.trim() }],
          max_tokens: 512,
          stream: false,
        }),
      });
      const ms = Math.round(performance.now() - t0);
      if (!r.ok) {
        return { text: '', ms, tokens: 0, tokPerSec: 0, error: `HTTP ${r.status}` };
      }
      const data = await r.json();
      const text = String(data?.choices?.[0]?.message?.content || '');
      const tokens = Number(data?.usage?.completion_tokens || Math.max(1, Math.round(text.length / 4)));
      const tokPerSec = ms > 0 ? Math.round((tokens / (ms / 1000)) * 10) / 10 : 0;
      return { text, ms, tokens, tokPerSec };
    } catch (e: any) {
      return {
        text: '',
        ms: Math.round(performance.now() - t0),
        tokens: 0,
        tokPerSec: 0,
        error: String(e?.message || 'Network error'),
      };
    }
  };

  const runCompare = async () => {
    if (!prompt.trim() || running) return;
    setRunning(true);
    setResA(null);
    setResB(null);
    const [a, b] = await Promise.all([callOne(modelA), callOne(modelB)]);
    setResA(a);
    setResB(b);
    setRunning(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-2xl border border-[#E7E3DA] bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#ECE9E2]">
          <div className="flex items-center gap-2">
            <Columns2 className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-semibold text-zinc-900">
              {L('Confronto Modelli (Side-by-side)', 'Model Compare (Side-by-side)')}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-zinc-500 hover:bg-[#F3F1EA] cursor-pointer" aria-label={L('Chiudi', 'Close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 border-b border-[#ECE9E2]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 font-medium">{L('Modello A', 'Model A')}</span>
              <input
                type="text"
                value={modelA}
                onChange={e => setModelA(e.target.value)}
                placeholder="e.g. qwen4-35b-a3b-ud-iq4_xs"
                list="compare-models-list"
                className="w-full rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-3 py-1.5 text-xs text-zinc-900"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 font-medium">{L('Modello B', 'Model B')}</span>
              <input
                type="text"
                value={modelB}
                onChange={e => setModelB(e.target.value)}
                placeholder="e.g. gemma3:4b"
                list="compare-models-list"
                className="w-full rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-3 py-1.5 text-xs text-zinc-900"
              />
            </label>
            <datalist id="compare-models-list">
              {models.map(m => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </datalist>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void runCompare(); }}
              placeholder={L('Scrivi una domanda da confrontare su entrambi i modelli...', 'Enter a prompt to compare across both models...')}
              className="flex-1 rounded-xl border border-[#E7E3DA] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-900"
            />
            <button
              type="button"
              disabled={running || !prompt.trim()}
              onClick={() => void runCompare()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 text-white px-4 py-2 text-xs font-medium hover:bg-zinc-700 disabled:opacity-50 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              {running ? L('Confronto...', 'Running...') : L('Confronta', 'Compare')}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {[{ label: modelA || 'Model A', res: resA }, { label: modelB || 'Model B', res: resB }].map((col, i) => (
            <div key={i} className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] p-4 flex flex-col gap-2 min-h-[220px]">
              <div className="flex items-center justify-between gap-2 text-xs border-b border-[#ECE9E2] pb-2">
                <span className="font-semibold text-zinc-900 truncate">{col.label}</span>
                {col.res && !col.res.error && (
                  <span className="text-[11px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full shrink-0">
                    {col.res.tokPerSec} tok/s · {(col.res.ms / 1000).toFixed(2)}s
                  </span>
                )}
              </div>
              {running && !col.res ? (
                <div className="text-xs text-zinc-500 animate-pulse">{L('Generazione in corso...', 'Generating...')}</div>
              ) : col.res?.error ? (
                <div className="text-xs text-rose-700">{col.res.error}</div>
              ) : col.res ? (
                <div className="text-xs text-zinc-800 whitespace-pre-wrap leading-relaxed">{col.res.text}</div>
              ) : (
                <div className="text-xs text-zinc-400">{L('In attesa del prompt...', 'Waiting for prompt...')}</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
