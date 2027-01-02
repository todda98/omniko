import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  CloudSun,
  RefreshCw,
  Shirt,
  Sparkles,
  Square,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { formatBriefingForSpeech } from '../lib/ttsPlayer';
import type { AppTab, MorningBriefing } from '../types';

interface BriefingBannerProps {
  briefing: MorningBriefing | null;
  getApi: ApiUrlResolver;
  onOpenTab?: (tab: AppTab) => void;
  onBriefingUpdated?: (next: MorningBriefing | null) => void;
  onDismiss?: () => void;
  compact?: boolean;
}

export function BriefingBanner({
  briefing,
  getApi,
  onOpenTab,
  onBriefingUpdated,
  onDismiss,
  compact = false,
}: BriefingBannerProps) {
  const { L, lang } = useI18n();
  const [expanded, setExpanded] = useState(!compact);
  const [speaking, setSpeaking] = useState(false);
  const [busyAction, setBusyAction] = useState<'speak' | 'ack' | 'regen' | null>(null);
  const [audioNote, setAudioNote] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  const stopAudio = () => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {}
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      try {
        URL.revokeObjectURL(audioUrlRef.current);
      } catch {}
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    setSpeaking(false);
  };

  useEffect(() => () => stopAudio(), []);

  if (!briefing) return null;

  const handleSpeak = async () => {
    if (speaking) {
      stopAudio();
      return;
    }
    setBusyAction('speak');
    setAudioNote(null);
    try {
      const res = await fetch(getApi(`/api/briefing/${encodeURIComponent(briefing.id)}/speak`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: lang }),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('audio/')) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const el = new Audio(url);
        audioRef.current = el;
        el.onended = () => stopAudio();
        el.onerror = () => stopAudio();
        setSpeaking(true);
        await el.play();
        return;
      }
      const data = await res.json().catch(() => null);
      const b64 = data?.wav_b64 || data?.audio_b64 || '';
      if (res.ok && b64) {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: 'audio/wav' });
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const el = new Audio(url);
        audioRef.current = el;
        el.onended = () => stopAudio();
        el.onerror = () => stopAudio();
        setSpeaking(true);
        await el.play();
        return;
      }
      if (data?.reason === 'audio_unavailable_local_only') {
        setAudioNote(
          L(
            'Audio TTS locale non installato in modalità Local-Only: uso la voce di sistema o mostra il testo.',
            'Local TTS engine not installed in Local-Only mode: falling back to system speech or text.',
          ),
        );
      }
      const rawSpeech = briefing.spoken_script || briefing.text_md || '';
      const speechText = formatBriefingForSpeech(rawSpeech, lang === 'it' ? 'it' : 'en');
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && speechText) {
        const utter = new SpeechSynthesisUtterance(speechText);
        utter.lang = lang === 'it' ? 'it-IT' : 'en-US';
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(utter);
      }
    } catch {
      setAudioNote(L('Impossibile riprodurre il briefing vocale.', 'Unable to play voice briefing.'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAck = async () => {
    setBusyAction('ack');
    try {
      const res = await fetch(getApi(`/api/briefing/${encodeURIComponent(briefing.id)}/ack`), {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        onBriefingUpdated?.(
          data?.briefing || { ...briefing, acknowledged_at: new Date().toISOString() },
        );
      }
    } catch {
      /* noop */
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegenerate = async () => {
    setBusyAction('regen');
    setAudioNote(null);
    try {
      const res = await fetch(
        getApi(`/api/briefing/generate?force=true&lang=${encodeURIComponent(lang)}`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ force: true, lang }),
        },
      );
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.briefing) onBriefingUpdated?.(data.briefing);
        else if (data?.id) onBriefingUpdated?.(data);
      }
    } catch {
      /* noop */
    } finally {
      setBusyAction(null);
    }
  };

  const payload = briefing.payload || {};
  const weather = payload.weather;
  const outfit = payload.outfit;
  const outfitItems = Array.isArray(outfit?.outfits?.[0]?.items)
    ? outfit.outfits[0].items
    : Array.isArray(outfit?.items)
      ? outfit.items
      : [];
  const agenda = Array.isArray(payload.agenda) ? payload.agenda : [];
  const energy = payload.energy_budget;
  const isAcked = Boolean(briefing.acknowledged_at);

  return (
    <section
      className={`rounded-2xl border border-[#ECE9E2] bg-white shadow-[0_1px_2px_rgba(16,16,16,0.04)] ${
        compact ? 'p-3.5 sm:p-4 space-y-2.5' : 'p-4 sm:p-5 space-y-3'
      }`}
      aria-label={L('Briefing Mattutino', 'Morning Briefing')}
    >
      <div className={`flex flex-wrap justify-between gap-2.5 ${compact ? 'items-center' : 'items-start'}`}>
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-[#ECE9E2]"
              style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
            >
              <Sparkles className="h-3 w-3" />
              {L('Briefing del Giorno', 'Morning Briefing')} · {briefing.date}
            </span>
          </div>
          {!compact && (
            <p className="text-xs text-zinc-600">
              {L(
                'Sintesi personalizzata al risveglio con meteo, outfit, agenda ed energia.',
                'Wake-up synthesis tailored to your profile with weather, outfit, agenda & energy.',
              )}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => void handleSpeak()}
            disabled={busyAction === 'speak'}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              speaking
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'bg-zinc-900 text-white hover:bg-zinc-700'
            }`}
          >
            {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            {speaking ? L('Stop Voce', 'Stop Audio') : L('Ascolta', 'Listen')}
          </button>

          <button
            type="button"
            onClick={() => void handleRegenerate()}
            disabled={busyAction === 'regen'}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] cursor-pointer disabled:opacity-50"
            title={L('Rigenera briefing', 'Regenerate briefing')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'regen' ? 'animate-spin' : ''}`} />
          </button>

          {!isAcked && (
            <button
              type="button"
              onClick={() => void handleAck()}
              disabled={busyAction === 'ack'}
              className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              {L('Segna letto', 'Mark read')}
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            className={
              compact
                ? 'inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] cursor-pointer'
                : 'inline-flex items-center justify-center h-8 w-8 rounded-full bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] cursor-pointer'
            }
            aria-label={expanded ? L('Comprimi', 'Collapse') : L('Espandi', 'Expand')}
          >
            {compact && <span>{expanded ? L('Nascondi', 'Hide') : L('Leggi', 'Read brief')}</span>}
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>

          {onDismiss && (
            <button
              type="button"
              onClick={() => {
                stopAudio();
                onDismiss();
              }}
              className="inline-flex items-center justify-center h-8 w-8 rounded-full text-zinc-500 hover:bg-[#F3F1EA] cursor-pointer"
              aria-label={L('Chiudi briefing', 'Dismiss briefing')}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Quick Context Chips */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className={`rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] flex items-center gap-2.5 ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}>
          <CloudSun className="h-4 w-4 text-sky-500 shrink-0" />
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
              {L('Meteo', 'Weather')}
            </div>
            <div className="text-xs font-medium text-zinc-900 truncate">
              {weather?.available
                ? `${weather.city || ''} ${weather.temp_c ?? ''}°C · ${weather.summary_text || ''}`
                : L('Offline / nessuna città', 'Offline / no city set')}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenTab?.('wardrobe')}
          className={`text-left rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] flex items-center gap-2.5 transition-colors cursor-pointer ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}
        >
          <Shirt className="h-4 w-4 text-indigo-500 shrink-0" />
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
              {L('Outfit Oggi', "Today's Outfit")}
            </div>
            <div className="text-xs font-medium text-zinc-900 truncate">
              {outfitItems.length > 0
                ? outfitItems.map(i => i.name).join(' + ')
                : L('Apri Guardaroba', 'Open Wardrobe')}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenTab?.('calendar')}
          className={`text-left rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] flex items-center gap-2.5 transition-colors cursor-pointer ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}
        >
          <Calendar className="h-4 w-4 text-amber-500 shrink-0" />
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
              {L('Agenda', 'Agenda')}
            </div>
            <div className="text-xs font-medium text-zinc-900 truncate">
              {agenda.length > 0
                ? `${agenda.length} ${L('eventi', 'events')} · ${agenda[0].title}`
                : L('Nessun evento oggi', 'Clear schedule today')}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenTab?.('profile')}
          className={`text-left rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] flex items-center gap-2.5 transition-colors cursor-pointer ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}
        >
          <Zap className="h-4 w-4 text-emerald-500 shrink-0" />
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
              {L('Energia Oggi', 'Daily Energy')}
            </div>
            <div className="text-xs font-medium text-zinc-900 truncate">
              {energy ? `${Math.round(energy.energy_envelope)} / 100` : L('Spazio Personale', 'My Space')}
            </div>
          </div>
        </button>
      </div>

      {audioNote && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          {audioNote}
        </div>
      )}

      {expanded && (
        <div className={`rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] p-3.5 text-xs text-zinc-700 leading-relaxed prose prose-sm max-w-none ${compact ? 'max-h-72 overflow-y-auto' : ''}`}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {briefing.text_md || briefing.spoken_script}
          </ReactMarkdown>
        </div>
      )}
    </section>
  );
}
