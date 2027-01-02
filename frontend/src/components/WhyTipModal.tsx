import { useEffect } from 'react';
import { ChevronDown, HelpCircle, ShieldCheck, X } from 'lucide-react';
import { registerBackHandler } from '../lib/backNavigation';
import { useI18n } from '../lib/i18n';
import { formatDecisionTracePlain } from '../lib/mySpaceCockpit';
import type { DecisionTrace } from '../types';

interface WhyTipModalProps {
  open: boolean;
  title: string;
  decisionType: string;
  trace: DecisionTrace | null;
  loading: boolean;
  onClose: () => void;
}

export function WhyTipModal({
  open,
  title,
  decisionType,
  trace,
  loading,
  onClose,
}: WhyTipModalProps) {
  const { L, lang } = useI18n();

  useEffect(() => {
    if (!open) return;
    const unregister = registerBackHandler(80, () => {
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

  const plain = formatDecisionTracePlain(trace, decisionType, lang === 'it' ? 'it' : 'en');
  const rawFactors = Array.isArray(trace?.deterministic_factors) ? trace.deterministic_factors : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="why-tip-modal-title"
    >
      <div
        className="max-w-md w-full rounded-2xl border border-[#ECE9E2] bg-white p-5 shadow-2xl space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="h-8 w-8 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
            >
              <HelpCircle className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {L('Perché questo consiglio?', 'Why this tip?')}
              </div>
              <h2 id="why-tip-modal-title" className="text-sm font-semibold text-zinc-900 truncate">
                {title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-zinc-500 hover:bg-[#F3F1EA] hover:text-zinc-900 transition-colors cursor-pointer"
            aria-label={L('Chiudi', 'Close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading && !trace ? (
          <div className="text-xs text-zinc-500 py-2">
            {L('Sto preparando la spiegazione...', 'Loading explanation...')}
          </div>
        ) : (
          <div className="space-y-3">
            <ul className="space-y-2 text-xs text-zinc-700 leading-relaxed">
              {plain.bullets.map((bullet, idx) => (
                <li
                  key={idx}
                  className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 flex items-start gap-2"
                >
                  <span
                    className="mt-1.5 h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: 'var(--ol-primary)' }}
                  />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>

            <div
              className="rounded-xl px-3 py-2 flex items-center gap-2 text-[11px]"
              style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="font-medium">{plain.summary}</span>
            </div>

            {trace && (
              <details className="group rounded-xl border border-[#ECE9E2] bg-[#FBFAF7]">
                <summary className="px-3 py-2 text-[11px] font-medium text-zinc-500 hover:text-zinc-800 cursor-pointer flex items-center justify-between list-none select-none">
                  <span>{L('Dettagli tecnici (opzionale)', 'Technical details (optional)')}</span>
                  <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-3 pb-3 pt-1 space-y-2 border-t border-[#ECE9E2] text-[11px]">
                  <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                    <span className="px-2 py-0.5 rounded-full bg-[#F3F1EA] text-zinc-700 border border-[#ECE9E2]">
                      mode: {trace.engine_mode}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[#F3F1EA] text-zinc-700 border border-[#ECE9E2]">
                      {Math.round(trace.latency_ms)} ms
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[#F3F1EA] text-zinc-700 border border-[#ECE9E2]">
                      AI: {trace.ai_augmented ? 'yes' : 'no'}
                    </span>
                  </div>
                  {rawFactors.length > 0 && (
                    <div className="space-y-1 max-h-40 overflow-y-auto font-mono text-[10px] text-zinc-600">
                      {rawFactors.map((f, i) => (
                        <div key={i} className="flex justify-between gap-2">
                          <span className="truncate">{f.name}</span>
                          <span className="shrink-0 text-zinc-800">
                            {f.detail || (typeof f.value === 'object' ? JSON.stringify(f.value) : String(f.value ?? ''))}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
