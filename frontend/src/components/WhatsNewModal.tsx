import { useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

export interface TutorialSlide {
  titleIt: string;
  titleEn: string;
  descIt: string;
  descEn: string;
  image?: string;
}

export interface WhatsNewPayload {
  version: string;
  changesIt: string[];
  changesEn: string[];
  slides: TutorialSlide[];
}

interface Props {
  open: boolean;
  onClose: () => void;
  data: WhatsNewPayload;
}

export function WhatsNewModal({ open, onClose, data }: Props) {
  const { lang, L } = useI18n();
  const [slideIdx, setSlideIdx] = useState(0);

  if (!open) return null;

  const slides = data.slides || [];
  const slide = slides[slideIdx];
  const changes = lang === 'it' ? data.changesIt : data.changesEn;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-title"
    >
      <div className="w-full max-w-xl rounded-2xl border border-[#E7E3DA] bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#ECE9E2]">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--ol-accent)]" />
            <div>
              <h2 id="whats-new-title" className="text-base font-semibold text-zinc-900">
                {L(`Novità in Omniko ${data.version}`, `What's New in Omniko ${data.version}`)}
              </h2>
              <p className="text-[11px] text-zinc-500">
                {L('Aggiornamenti e mini-guida rapida', 'Changelog & quick visual tutorial')}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-zinc-500 hover:bg-[#F3F1EA] cursor-pointer" aria-label={L('Chiudi', 'Close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {slide && (
            <div className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] overflow-hidden">
              {slide.image && (
                <img
                  src={slide.image}
                  alt={L(slide.titleIt, slide.titleEn)}
                  className="w-full h-56 object-cover border-b border-[#ECE9E2]"
                />
              )}
              <div className="p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-zinc-900">{L(slide.titleIt, slide.titleEn)}</div>
                  {slides.length > 1 && (
                    <span className="text-[10px] font-mono text-zinc-500">
                      {slideIdx + 1} / {slides.length}
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-600 leading-relaxed">{L(slide.descIt, slide.descEn)}</p>
              </div>
            </div>
          )}

          {slides.length > 1 && (
            <div className="flex items-center justify-between">
              <button
                type="button"
                disabled={slideIdx === 0}
                onClick={() => setSlideIdx(i => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                {L('Precedente', 'Prev')}
              </button>
              <button
                type="button"
                disabled={slideIdx >= slides.length - 1}
                onClick={() => setSlideIdx(i => Math.min(slides.length - 1, i + 1))}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] disabled:opacity-40 cursor-pointer"
              >
                {L('Successiva', 'Next')}
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="space-y-1.5 pt-2 border-t border-[#ECE9E2]">
            <div className="text-xs font-semibold text-zinc-900">
              {L('Cosa è cambiato', 'Changes in this update')}
            </div>
            <ul className="list-disc list-inside space-y-1 text-xs text-zinc-600">
              {changes.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex justify-end px-5 py-3.5 border-t border-[#ECE9E2] bg-[#FBFAF7]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-700 cursor-pointer"
          >
            {L('Ho capito, inizia', 'Got it, let’s go')}
          </button>
        </div>
      </div>
    </div>
  );
}
