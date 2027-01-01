import React, { useEffect, useRef, useState } from 'react';
import { AudioWaveform, Brain, ChevronDown, Columns2, Cpu, FileDown, FileText, Globe, Image as ImageIcon, Lock, Mic, Paperclip, Plus, Send, Shield, ShieldAlert, ShieldCheck, Square, Volume2, VolumeX, X } from 'lucide-react';
import type { AgentMeta, ChatAttachmentItem, ExtensionClipItem, GlobalSettings, Message, PersonaSpec, ServerStatus, SlashCommandSpec } from '../types';
import type { ChatRouteDecision } from '../lib/chatRouting';
import { unlockSharedAudioSync } from '../lib/ttsPlayer';
import { useI18n } from '../lib/i18n';
import { getPersonaColorTheme } from '../lib/personaColors';
import { GeminiSparkle } from './GeminiSparkle';

interface ChatComposerProps {
  inputText: string;
  setInputText: (v: string) => void;
  slashCommands: SlashCommandSpec[];
  slashManualOpen: boolean;
  setSlashManualOpen: React.Dispatch<React.SetStateAction<boolean>>;
  slashActiveIdx: number;
  setSlashActiveIdx: React.Dispatch<React.SetStateAction<number>>;
  chatInputRef: React.RefObject<HTMLTextAreaElement | null>;
  settings: GlobalSettings;
  status: ServerStatus | null;
  quickToggleSetting: (patch: Partial<GlobalSettings>) => void;
  lastTurnAgentMeta?: AgentMeta | null;
  onClearLastTurnAgentMeta?: () => void;
  autoVoiceReply: boolean;
  onToggleAutoVoice: () => void;
  isDictating: boolean;
  onToggleDictation: () => void;
  onOpenVoiceLive: () => void;
  isStreaming: boolean;
  onSendMessage: (textToSend?: string) => void;
  queuedMessages?: Array<{ id: string; text: string; attachments: ChatAttachmentItem[] }>;
  onRemoveQueuedMessage?: (id: string) => void;
  injectedNotes?: Array<{ id: string; text: string; applied: boolean }>;
  btwOpen?: boolean;
  setBtwOpen?: (open: boolean) => void;
  btwMessages?: Message[];
  btwStreamingContent?: string;
  btwStreaming?: boolean;
  onSendBtw?: (text: string) => void;
  onStopBtw?: () => void;
  onStopStreaming: () => void;
  attachments?: ChatAttachmentItem[];
  onAddFiles?: (files: FileList | File[]) => void;
  onRemoveAttachment?: (id: string) => void;
  extensionClip?: ExtensionClipItem | null;
  onAttachExtensionClip?: () => void;
  onDismissExtensionClip?: () => void;
  onExportChat?: () => void;
  canExportChat?: boolean;
  onOpenCompareModels?: () => void;
  routePreview?: ChatRouteDecision | null;
  pendingRouteConfirm?: { decision: ChatRouteDecision } | null;
  routeBlockedNotice?: string | null;
  onConfirmPendingRoute?: () => void;
  onCancelPendingRoute?: () => void;
  onDismissRouteBlockedNotice?: () => void;
  modelBadgeLabel?: string;
  onOpenModelPicker?: () => void;
}

export function ChatComposer({
  inputText,
  setInputText,
  slashCommands,
  slashManualOpen,
  setSlashManualOpen,
  slashActiveIdx,
  setSlashActiveIdx,
  chatInputRef,
  settings,
  status,
  quickToggleSetting,
  lastTurnAgentMeta = null,
  onClearLastTurnAgentMeta,
  autoVoiceReply,
  onToggleAutoVoice,
  isDictating,
  onToggleDictation,
  onOpenVoiceLive,
  isStreaming,
  onSendMessage,
  queuedMessages = [],
  onRemoveQueuedMessage,
  injectedNotes = [],
  btwOpen = false,
  setBtwOpen,
  btwMessages = [],
  btwStreamingContent = '',
  btwStreaming = false,
  onSendBtw,
  onStopBtw,
  onStopStreaming,
  attachments = [],
  onAddFiles,
  onRemoveAttachment,
  extensionClip,
  onAttachExtensionClip,
  onDismissExtensionClip,
  onExportChat,
  canExportChat = false,
  onOpenCompareModels,
  routePreview = null,
  pendingRouteConfirm = null,
  routeBlockedNotice = null,
  onConfirmPendingRoute,
  onCancelPendingRoute,
  onDismissRouteBlockedNotice,
  modelBadgeLabel,
  onOpenModelPicker,
}: ChatComposerProps) {
  const { t, L } = useI18n();
  const effectiveModelBadge = modelBadgeLabel || L('Modello', 'Model');
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [shieldMenuOpen, setShieldMenuOpen] = useState(false);
  const composerToolbarRef = useRef<HTMLDivElement | null>(null);

  // Auto-espansione del campo di testo (fino a ~9-10 righe leggibili su mobile e desktop,
  // poi scroll interno fluido; si richiude subito a 1 riga quando il testo viene inviato o svuotato).
  useEffect(() => {
    const el = chatInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxPx = typeof window !== 'undefined'
      ? Math.max(144, Math.min(240, Math.round(window.innerHeight * 0.34)))
      : 220;
    const next = Math.min(el.scrollHeight, maxPx);
    el.style.height = `${Math.max(28, next)}px`;
    el.style.overflowY = el.scrollHeight > maxPx ? 'auto' : 'hidden';
  }, [inputText, chatInputRef]);

  useEffect(() => {
    if (!plusMenuOpen && !shieldMenuOpen) return;
    const onOutside = (ev: MouseEvent) => {
      if (composerToolbarRef.current && !composerToolbarRef.current.contains(ev.target as Node)) {
        setPlusMenuOpen(false);
        setShieldMenuOpen(false);
      }
    };
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setPlusMenuOpen(false);
        setShieldMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [plusMenuOpen, shieldMenuOpen]);

  // "/btw <domanda>" manda nella corsia laterale parallela (stile Antigravity):
  // la chat principale — anche se sta generando — non viene toccata.
  const submitCurrent = () => {
    const m = inputText.trim().match(/^\/btw\s+([\s\S]+)$/i);
    if (m && onSendBtw) {
      onSendBtw(m[1].trim());
      setInputText('');
      setSlashManualOpen(false);
      return;
    }
    onSendMessage();
  };
  const lastBtwAnswer = [...btwMessages].reverse().find(m => m.role === 'assistant')?.content || '';
  const personaOptions: PersonaSpec[] = (status?.personas && status.personas.length > 0)
    ? status.personas
    : [
        { id: 'default', label: L('Predefinita', 'Default'), domain: 'global', local_only: false, tier: 'free', unlocked: true },
        { id: 'salute', label: L('🩺 Salute', '🩺 Health'), domain: 'health', local_only: true, tier: 'free', unlocked: true },
        { id: 'coach', label: L('🏋️ Personal Trainer', '🏋️ Personal Trainer'), domain: 'fitness', local_only: true, tier: 'free', unlocked: true },
        { id: 'casa', label: L('🏠 Casa', '🏠 Home'), domain: 'home', local_only: false, tier: 'paid', unlocked: true },
        { id: 'mail', label: L('📬 Mail & Agenda', '📬 Mail & Agenda'), domain: 'mail', local_only: true, tier: 'paid', unlocked: true },
        { id: 'assistente', label: L('Assistente personale', 'Personal assistant'), domain: 'profile', local_only: false, tier: 'free', unlocked: true },
        { id: 'programmatore', label: L('💻 Programmatore senior', '💻 Senior developer'), domain: 'dev', local_only: false, tier: 'free', unlocked: true },
      ];
  const activePersonaSpec = personaOptions.find(p => p.id === (settings.persona || 'default')) || personaOptions[0];
  const isAutoHandoffPill =
    (settings.persona || 'default') === 'default' &&
    Boolean(lastTurnAgentMeta && lastTurnAgentMeta.persona_id && lastTurnAgentMeta.persona_id !== 'default');
  const displayPersonaId = isAutoHandoffPill ? lastTurnAgentMeta!.persona_id : activePersonaSpec.id;
  const displayPersonaSpec = personaOptions.find(p => p.id === displayPersonaId) || activePersonaSpec;
  const displayColorTheme = getPersonaColorTheme(
    isAutoHandoffPill ? (lastTurnAgentMeta?.color || displayPersonaSpec.color) : displayPersonaSpec.color,
  );
  const displayLocalOnly = isAutoHandoffPill ? Boolean(lastTurnAgentMeta?.local_only ?? displayPersonaSpec.local_only) : displayPersonaSpec.local_only;

  // --- Tag agente con @ (es. @coach, @TheRock): palette come quella `/...` ---
  const mentionTokenForPersona = (p: PersonaSpec): string => {
    if (p.customized) {
      const joined = (p.label || '').replace(/^[^\wÀ-ÿ]+/, '').replace(/[^A-Za-z0-9_-]+/g, '');
      if (joined.length >= 2) return joined;
    }
    return p.id;
  };
  const mentionMatch = (() => {
    const m = inputText.match(/(^|\s)@([A-Za-z0-9_-]*)$/);
    return m ? { start: inputText.length - (m[0].length - m[1].length), token: m[2].toLowerCase() } : null;
  })();
  const mentionAliases: Record<string, string> = {
    salute: 'salute medico health',
    coach: 'coach trainer fitness palestra therock rock',
    casa: 'casa home domotica',
    mail: 'mail email agenda calendario',
    programmatore: 'programmatore coder dev codice',
  };
  const matchedMentions = mentionMatch
    ? personaOptions.filter(p => {
        if (p.id === 'default') return false;
        const hay = `${p.id} ${p.label} ${p.domain} ${mentionTokenForPersona(p)} ${mentionAliases[p.id] || ''}`
          .toLowerCase();
        return !mentionMatch.token || hay.includes(mentionMatch.token);
      })
    : [];
  const showMentionPalette = Boolean(mentionMatch && matchedMentions.length > 0);
  const applyMention = (p: PersonaSpec) => {
    if (!mentionMatch) return;
    const next = `${inputText.slice(0, mentionMatch.start)}@${mentionTokenForPersona(p)} `;
    setInputText(next);
    onClearLastTurnAgentMeta?.();
    quickToggleSetting({ persona: p.id });
    setTimeout(() => chatInputRef.current?.focus(), 20);
  };
  return (
    <div className="safe-bottom-padding px-2.5 sm:px-6 pt-1.5 sm:pt-2 pb-2 sm:pb-4 bg-[#FBFAF7] relative">
      {(() => {
        const trimmed = inputText.trimStart();
        const autoSlash =
          trimmed.startsWith('/') &&
          !trimmed.slice(1).includes(' ') &&
          !trimmed.includes('\n');
        const showPalette = slashManualOpen || autoSlash;
        if (!showPalette) return null;

        const filterToken = autoSlash ? trimmed.slice(1).toLowerCase() : '';
        const matched = slashCommands.filter(
          c =>
            !filterToken ||
            c.command.toLowerCase().includes(filterToken) ||
            c.title.toLowerCase().includes(filterToken) ||
            c.badge.toLowerCase().includes(filterToken),
        );
        if (matched.length === 0) return null;
        const safeIdx = Math.min(slashActiveIdx, matched.length - 1);

        return (
          <div className="max-w-3xl mx-auto mb-2.5 rounded-3xl border border-[#ECE9E2] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 border-b border-[#ECE9E2] text-[11px] text-zinc-700">
              <span className="flex items-center gap-2 font-medium">
                <GeminiSparkle size="sm" />
                {t('agentsLabel')}
              </span>
              <button
                type="button"
                onClick={() => setSlashManualOpen(false)}
                className="text-zinc-400 hover:text-zinc-900 px-1.5 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-[#F3F1EA]">
              {matched.map((cmd, i) => (
                <button
                  key={cmd.command}
                  type="button"
                  onClick={() => {
                    setInputText(`/${cmd.command} `);
                    setSlashManualOpen(false);
                    setSlashActiveIdx(0);
                    setTimeout(() => chatInputRef.current?.focus(), 20);
                  }}
                  className={`w-full px-4 py-2.5 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                    i === safeIdx ? 'bg-[#F3F1EA] text-zinc-900' : 'hover:bg-[#FBFAF7] text-zinc-800'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-700">/{cmd.command}</span>
                      <span className="text-xs font-medium text-zinc-900 truncate">{cmd.title}</span>
                    </div>
                    <p className="text-[11px] text-zinc-500 truncate mt-0.5">{cmd.description}</p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-[#FBFAF7] text-zinc-600 shrink-0 border border-[#ECE9E2]">
                    {cmd.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {showMentionPalette && (
        <div className="max-w-3xl mx-auto mb-2.5 rounded-3xl border border-[#ECE9E2] bg-white shadow-xl overflow-hidden">
          <div className="px-4 py-2 border-b border-[#ECE9E2] text-[11px] text-zinc-500">
            Tagga uno o più agenti — compariranno come <span className="font-mono font-semibold text-blue-700">@nome</span> nel messaggio
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-[#F3F1EA]">
            {matchedMentions.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onMouseDown={e => { e.preventDefault(); applyMention(p); }}
                className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  i === Math.min(slashActiveIdx, matchedMentions.length - 1) ? 'bg-[#F3F1EA] text-zinc-900' : 'hover:bg-[#FBFAF7] text-zinc-800'
                }`}
              >
                <span className="min-w-0 flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-blue-700">@{mentionTokenForPersona(p)}</span>
                  <span className="text-xs font-medium text-zinc-900 truncate">{p.label}</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-[#FBFAF7] text-zinc-600 shrink-0">
                  {p.domain}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {extensionClip && (
        <div className="max-w-3xl mx-auto mb-2 px-3.5 py-2 rounded-2xl bg-white border border-blue-200 shadow-2xs flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="h-3.5 w-3.5 text-blue-600 shrink-0" />
            <span className="truncate font-medium text-zinc-800">
              Scheda Chrome: {extensionClip.title || extensionClip.url}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onAttachExtensionClip && (
              <button
                type="button"
                onClick={onAttachExtensionClip}
                className="px-2.5 py-1 rounded-full bg-blue-600 text-white text-[11px] font-medium hover:bg-blue-700 cursor-pointer"
              >
                Allega
              </button>
            )}
            {onDismissExtensionClip && (
              <button
                type="button"
                onClick={onDismissExtensionClip}
                className="p-1 rounded-full text-zinc-400 hover:text-zinc-800 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <input
        ref={imageInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={e => {
          if (e.target.files && e.target.files.length > 0 && onAddFiles) {
            onAddFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="*/*"
        className="hidden"
        onChange={e => {
          if (e.target.files && e.target.files.length > 0 && onAddFiles) {
            onAddFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      <form
        onSubmit={e => {
          e.preventDefault();
          setSlashManualOpen(false);
          submitCurrent();
        }}
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          if (e.dataTransfer?.files && e.dataTransfer.files.length > 0 && onAddFiles) {
            e.preventDefault();
            onAddFiles(e.dataTransfer.files);
          }
        }}
        className="w-full max-w-3xl mx-auto bg-white rounded-[24px] sm:rounded-[28px] border border-[#ECE9E2] px-3 sm:px-4 pt-2.5 sm:pt-3 pb-2 sm:pb-2.5 focus-within:border-zinc-300 transition-colors shadow-[0_8px_26px_rgba(24,24,27,0.08)]"
      >
        {btwOpen && (
          <div className="mb-2 rounded-3xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2">
            <div className="flex items-center gap-2 pb-1.5">
              <span className="text-[11px] font-semibold text-zinc-500 tracking-wide">
                {L('DOMANDE A LATO · /btw', 'SIDE QUESTIONS · /btw')}
              </span>
              <span className="flex-1" />
              {btwStreaming && onStopBtw && (
                <button
                  type="button"
                  onClick={onStopBtw}
                  className="inline-flex items-center gap-1 rounded-full bg-red-600 hover:bg-red-500 text-white text-[10px] font-semibold px-2 py-0.5 cursor-pointer"
                  title={L('Ferma la risposta a lato', 'Stop side reply')}
                >
                  <Square className="h-3 w-3" /> Stop
                </button>
              )}
              {lastBtwAnswer && (
                <button
                  type="button"
                  onClick={() => {
                    const snippet = `[${L('Da /btw', 'From /btw')}: ${lastBtwAnswer.slice(0, 600)}]`;
                    if (isStreaming) {
                      onSendMessage(snippet);
                    } else {
                      setInputText(`${inputText.trim() ? `${inputText.trim()} ` : ''}${snippet} `);
                    }
                  }}
                  className="rounded-full bg-white border border-[#ECE9E2] text-zinc-800 text-[10px] font-semibold px-2 py-0.5 hover:bg-[#F3F1EA] cursor-pointer"
                  title={isStreaming ? L('Inietta subito nel turno in corso', 'Inject into current turn') : L("Inserisce l'ultima risposta a lato nel messaggio principale", 'Insert latest side reply into main chat')}
                >
                  {isStreaming ? L('Invia al turno in corso', 'Send to current turn') : L('Porta nella chat principale', 'Move to main chat')}
                </button>
              )}
              {setBtwOpen && (
                <button
                  type="button"
                  onClick={() => setBtwOpen(false)}
                  className="text-zinc-400 hover:text-zinc-800 cursor-pointer"
                  title={L('Chiudi pannello /btw', 'Close /btw panel')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="max-h-52 overflow-y-auto flex flex-col gap-1.5 pr-1">
              {btwMessages.length === 0 && !btwStreamingContent && (
                <div className="text-[11px] text-zinc-500">
                  {L('Scrivi ', 'Type ')}
                  <span className="font-mono font-semibold">{L('/btw la tua domanda', '/btw your question')}</span>
                  {L(' e premi Invio: risponde qui in parallelo, senza toccare la chat principale.', ' and press Enter: answers in parallel without affecting the main chat.')}
                </div>
              )}
              {btwMessages.map(m => (
                <div
                  key={m.id}
                  className={`rounded-xl px-2.5 py-1.5 text-[12px] leading-snug whitespace-pre-wrap break-words ${
                    m.role === 'user'
                      ? 'bg-zinc-900 text-white self-end max-w-[90%]'
                      : 'bg-white border border-violet-200 text-zinc-800 self-start max-w-[95%]'
                  }`}
                >
                  {m.content}
                </div>
              ))}
              {btwStreamingContent && (
                <div className="rounded-xl px-2.5 py-1.5 text-[12px] leading-snug whitespace-pre-wrap break-words bg-white border border-violet-200 text-zinc-800 self-start max-w-[95%]">
                  {btwStreamingContent}
                  <span className="text-violet-500"> ▍</span>
                </div>
              )}
            </div>
          </div>
        )}
        {injectedNotes.length > 0 && (
          <div className="flex flex-col gap-1 pb-2 mb-1.5 border-b border-[#F3F1EA]">
            <div className="text-[10px] font-semibold tracking-wide text-emerald-700">
              {L('INFO AGGIUNTIVE NEL TURNO IN CORSO', 'ADDED CONTEXT IN CURRENT TURN')}
            </div>
            {injectedNotes.map(n => (
              <div
                key={n.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 max-w-full"
              >
                <span className="shrink-0 text-[10px] font-bold">{n.applied ? '✓' : '⚡'}</span>
                <span className="truncate">{n.text}</span>
                <span className="text-[10px] text-emerald-700/80 shrink-0">
                  {n.applied ? L('recepita', 'applied') : L('in coda', 'queued')}
                </span>
              </div>
            ))}
          </div>
        )}
        {queuedMessages.length > 0 && (
          <div className="flex flex-col gap-1 pb-2 mb-1.5 border-b border-[#F3F1EA]">
            <div className="text-[10px] font-semibold tracking-wide text-zinc-400">
              {L('IN CODA — PARTE APPENA FINISCE LA RISPOSTA ATTUALE', 'QUEUED — SENDS WHEN CURRENT REPLY FINISHES')}
            </div>
            {queuedMessages.map(q => (
              <div
                key={q.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-50 border border-blue-200 text-[11px] text-zinc-800 max-w-full"
              >
                <Send className="h-3 w-3 text-blue-600 shrink-0" />
                <span className="truncate">{q.text || L('Allegati', 'Attachments')}</span>
                {q.attachments.length > 0 && (
                  <span className="text-zinc-400 shrink-0">+{q.attachments.length} 📎</span>
                )}
                {onRemoveQueuedMessage && (
                  <button
                    type="button"
                    onClick={() => onRemoveQueuedMessage(q.id)}
                    className="text-zinc-400 hover:text-zinc-900 cursor-pointer shrink-0"
                    title={L('Rimuovi dalla coda', 'Remove from queue')}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pb-2 mb-1.5 border-b border-[#F3F1EA]">
            {attachments.map(att => (
              <div
                key={att.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] text-[11px] text-zinc-800 max-w-[210px]"
              >
                {att.kind === 'image' && att.data_url ? (
                  <img src={att.data_url} alt={att.name} className="h-5 w-5 rounded object-cover shrink-0" />
                ) : att.kind === 'image' ? (
                  <ImageIcon className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <FileText className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                )}
                <span className="truncate font-medium">{att.name}</span>
                {onRemoveAttachment && (
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(att.id)}
                    className="text-zinc-400 hover:text-zinc-900 cursor-pointer shrink-0"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {pendingRouteConfirm && (
          <div className="mb-2 rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/50 px-3 py-2 text-xs text-amber-950 dark:text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-semibold">{pendingRouteConfirm.decision.badgeLabel}</div>
              <div className="text-amber-900 dark:text-amber-200/90 mt-0.5">{pendingRouteConfirm.decision.reason}</div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onCancelPendingRoute}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-800 border border-amber-300 dark:border-amber-600/70 text-amber-950 dark:text-amber-100 font-medium hover:bg-amber-100 dark:hover:bg-zinc-700 cursor-pointer"
              >
                {L('Annulla', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={onConfirmPendingRoute}
                className="px-2.5 py-1 rounded-lg bg-amber-700 dark:bg-amber-600 text-white font-semibold hover:bg-amber-800 dark:hover:bg-amber-500 cursor-pointer"
              >
                {L('Conferma e invia', 'Confirm & send')}
              </button>
            </div>
          </div>
        )}

        {routeBlockedNotice && (
          <div className="mb-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-rose-900 dark:text-rose-100 flex items-center justify-between gap-2">
            <span>{routeBlockedNotice}</span>
            {onDismissRouteBlockedNotice && (
              <button
                type="button"
                onClick={onDismissRouteBlockedNotice}
                className="text-rose-500 dark:text-rose-300 hover:text-rose-900 dark:hover:text-white cursor-pointer shrink-0"
                aria-label={L('Chiudi avviso', 'Dismiss notice')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        <textarea
          ref={chatInputRef}
          value={inputText}
          onPaste={e => {
            const pastedFiles = e.clipboardData?.files;
            if (pastedFiles && pastedFiles.length > 0 && onAddFiles) {
              onAddFiles(pastedFiles);
            }
          }}
          onChange={e => {
            setInputText(e.target.value);
            setSlashActiveIdx(0);
            if (slashManualOpen && e.target.value.includes(' ')) {
              setSlashManualOpen(false);
            }
          }}
          onKeyDown={e => {
            if (showMentionPalette) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSlashActiveIdx(prev => (prev + 1) % matchedMentions.length);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSlashActiveIdx(prev => (prev - 1 + matchedMentions.length) % matchedMentions.length);
                return;
              }
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                e.preventDefault();
                applyMention(matchedMentions[Math.min(slashActiveIdx, matchedMentions.length - 1)]);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setInputText(inputText.replace(/@([A-Za-z0-9_-]*)$/, ''));
                return;
              }
            }
            const trimmed = inputText.trimStart();
            const autoSlash =
              trimmed.startsWith('/') &&
              !trimmed.slice(1).includes(' ') &&
              !trimmed.includes('\n');
            const paletteOpen = slashManualOpen || autoSlash;
            if (paletteOpen) {
              const filterToken = autoSlash ? trimmed.slice(1).toLowerCase() : '';
              const matched = slashCommands.filter(
                c =>
                  !filterToken ||
                  c.command.toLowerCase().includes(filterToken) ||
                  c.title.toLowerCase().includes(filterToken) ||
                  c.badge.toLowerCase().includes(filterToken),
              );
              if (matched.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSlashActiveIdx(prev => (prev + 1) % matched.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSlashActiveIdx(prev => (prev - 1 + matched.length) % matched.length);
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && trimmed.length > 0 && !matched.some(m => trimmed === `/${m.command}`))) {
                  e.preventDefault();
                  const chosen = matched[Math.min(slashActiveIdx, matched.length - 1)];
                  setInputText(`/${chosen.command} `);
                  setSlashManualOpen(false);
                  setSlashActiveIdx(0);
                  return;
                }
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setSlashManualOpen(false);
                return;
              }
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              setSlashManualOpen(false);
              submitCurrent();
            }
          }}
          placeholder={
            isStreaming
              ? L('Aggiungi info al turno in corso (o /btw per domanda a lato)...', 'Add info to the current turn (or /btw for a side question)...')
              : t('composerPlaceholder')
          }
          rows={1}
          className="w-full bg-transparent border-0 text-[15px] text-zinc-900 placeholder-zinc-400 focus:outline-none focus-visible:outline-none resize-none max-h-[34vh] sm:max-h-60 min-h-[28px] leading-6 select-text overflow-y-auto overscroll-contain"
        />

        {void routePreview}
        {/* BARRA COMPOSER PULITA STILE ANTIGRAVITY: [+] [Modello ⌄] ... [Scudo Permessi] [Mic] [Live] [Invia] */}
        <div ref={composerToolbarRef} className="relative flex items-center justify-between gap-2 pt-2">
          {/* LATO SINISTRO: + (allega/comandi) + selettore Modello (locale o API) */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShieldMenuOpen(false);
                  setPlusMenuOpen(v => !v);
                }}
                aria-expanded={plusMenuOpen}
                aria-label={L('Allega file, foto o comandi', 'Attach files, photos or commands')}
                title={L('Allega file, foto, comandi / o @agente', 'Attach files, photos, / commands or @agent')}
                className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors cursor-pointer shrink-0 ${
                  plusMenuOpen
                    ? 'ol-nav-active border-[var(--ol-accent)]'
                    : 'bg-[#F3F1EA] hover:bg-[#ECE9E2] border-[#ECE9E2] text-zinc-700 hover:text-zinc-900'
                }`}
              >
                <Plus className="h-4 w-4" />
              </button>

              {plusMenuOpen && (
                <div className="absolute bottom-full left-0 mb-2 w-60 rounded-2xl border border-[#ECE9E2] bg-white shadow-xl p-1.5 space-y-0.5 z-30">
                  {onAddFiles && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          imageInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer text-left"
                      >
                        <ImageIcon className="h-4 w-4 text-emerald-600 shrink-0" />
                        <span>{L('Foto / Galleria', 'Photo / Gallery')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer text-left"
                      >
                        <Paperclip className="h-4 w-4 text-[var(--ol-accent)] shrink-0" />
                        <span>{L('Documento / PDF / File', 'Document / PDF / File')}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setSlashManualOpen(v => !v);
                      setSlashActiveIdx(0);
                      setTimeout(() => chatInputRef.current?.focus(), 20);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer text-left"
                  >
                    <span className="inline-flex h-4 w-4 items-center justify-center font-mono font-bold text-[var(--ol-accent)]">/</span>
                    <span>{L('Comandi agenti (/)', 'Agent commands (/)')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setInputText(inputText && !/\s$/.test(inputText) ? `${inputText} @` : `${inputText}@`);
                      setSlashActiveIdx(0);
                      setTimeout(() => chatInputRef.current?.focus(), 20);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer text-left"
                  >
                    <span className="inline-flex h-4 w-4 items-center justify-center font-mono font-bold text-[var(--ol-accent)]">@</span>
                    <span>{L('Tagga un agente (@)', 'Mention an agent (@)')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setBtwOpen?.(true);
                      if (!inputText.trim().startsWith('/btw')) {
                        setInputText(`/btw ${inputText}`.trimStart());
                      }
                      setTimeout(() => chatInputRef.current?.focus(), 20);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer text-left"
                  >
                    <span className="inline-flex h-4 w-4 items-center justify-center font-mono text-[10px] font-bold text-violet-600">btw</span>
                    <span>{L('Domanda a lato (/btw con contesto)', 'Side question (/btw with context)')}</span>
                  </button>
                  {onOpenCompareModels && (
                    <button
                      type="button"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        onOpenCompareModels();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer text-left"
                    >
                      <Columns2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>{L('Confronta 2 modelli (affiancati)', 'Compare 2 models (side-by-side)')}</span>
                    </button>
                  )}
                  {onExportChat && (
                    <button
                      type="button"
                      disabled={!canExportChat}
                      onClick={() => {
                        setPlusMenuOpen(false);
                        onExportChat();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer text-left disabled:opacity-40"
                    >
                      <FileDown className="h-4 w-4 text-zinc-500 shrink-0" />
                      <span>{L('Esporta chat (.md)', 'Export chat (.md)')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {onOpenModelPicker && (
              <button
                type="button"
                onClick={onOpenModelPicker}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-medium border bg-[#F3F1EA] hover:bg-[#ECE9E2] border-[#ECE9E2] text-zinc-800 transition-colors cursor-pointer shrink-0 max-w-[175px] sm:max-w-[230px]"
                title={L('Scegli modello in locale (GPU / Strata) o tramite API', 'Choose local model (GPU / Strata) or API')}
              >
                {settings.llm_provider === 'api' ? (
                  <Globe className="h-3.5 w-3.5 text-[var(--ol-accent)] shrink-0" />
                ) : (
                  <Cpu className="h-3.5 w-3.5 text-[var(--ol-accent)] shrink-0" />
                )}
                <span className="truncate">{effectiveModelBadge}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </button>
            )}

            {displayPersonaId !== 'default' && (
              <span
                className={`hidden sm:inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11px] font-medium shrink-0 ${displayColorTheme.pill}`}
                title={displayLocalOnly ? `${displayPersonaSpec.label} (${L('100% locale', '100% local')})` : displayPersonaSpec.label}
              >
                {displayLocalOnly ? <Lock className="h-3 w-3 shrink-0" /> : <span className={`h-1.5 w-1.5 rounded-full ${displayColorTheme.swatch}`} />}
                <span className="truncate max-w-[110px]">{displayPersonaSpec.label}</span>
              </span>
            )}
          </div>

          {/* LATO DESTRO: Scudo Permessi + Microfono + Chat Live + Invia/Stop */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="relative">
              {(() => {
                const accessLvl = settings.agent_access_level || 'full';
                const agentOn = settings.agent_mode !== 'off';
                const ShieldIcon = !agentOn ? Shield : accessLvl === 'full' ? ShieldAlert : ShieldCheck;
                const activeExtras =
                  (settings.web_search === 'on' ? 1 : 0) +
                  (settings.pc_control === 'on' ? 1 : 0) +
                  (autoVoiceReply ? 1 : 0);
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setShieldMenuOpen(v => !v);
                    }}
                    aria-expanded={shieldMenuOpen}
                    aria-label={L('Permessi, Web e controlli di questa chat', 'Permissions, Web & controls for this chat')}
                    title={L('Permessi agente, Controllo PC, Web, Pensiero e Voce', 'Agent permissions, PC Control, Web, Thinking & Voice')}
                    className={`relative inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-full border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                      shieldMenuOpen
                        ? 'ol-nav-active border-[var(--ol-accent)]'
                        : agentOn && accessLvl === 'full'
                          ? 'bg-[#F3F1EA] hover:bg-[#ECE9E2] border-[#ECE9E2] text-zinc-800'
                          : 'bg-[#F3F1EA] hover:bg-[#ECE9E2] border-[#ECE9E2] text-zinc-700'
                    }`}
                  >
                    <ShieldIcon className="h-4 w-4 text-[var(--ol-accent)] shrink-0" />
                    <span className="hidden md:inline capitalize">{agentOn ? accessLvl : 'Off'}</span>
                    {activeExtras > 0 && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ol-accent)] shrink-0" aria-hidden="true" />
                    )}
                  </button>
                );
              })()}

              {shieldMenuOpen && (
                <div className="absolute bottom-full right-0 mb-2 w-[min(320px,calc(100vw-32px))] rounded-2xl border border-[#ECE9E2] bg-white shadow-2xl p-3.5 space-y-3 z-30 text-left">
                  <div className="flex items-center justify-between border-b border-[#ECE9E2] pb-2">
                    <span className="text-xs font-semibold text-zinc-900">{L('Permessi e opzioni chat', 'Permissions & chat options')}</span>
                    <span className="text-[10px] font-mono text-zinc-500">
                      {status?.context_size ? `${Math.round(status.context_size / 1024)}K` : `${Math.round((settings.context_window || 51200) / 1024)}K`}
                    </span>
                  </div>

                  {/* Livello accesso agente */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-zinc-700">{L('Agente PC (tool workspace)', 'PC Agent (workspace tools)')}</span>
                      <button
                        type="button"
                        onClick={() => quickToggleSetting({ agent_mode: settings.agent_mode !== 'off' ? 'off' : 'on' })}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                          settings.agent_mode !== 'off' ? 'ol-btn-primary' : 'bg-[#F3F1EA] text-zinc-600'
                        }`}
                      >
                        {settings.agent_mode !== 'off' ? L('Attivo', 'On') : L('Spento', 'Off')}
                      </button>
                    </div>
                    {settings.agent_mode !== 'off' && (
                      <div className="grid grid-cols-3 gap-1">
                        {(['sandbox', 'standard', 'full'] as const).map(lvl => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => quickToggleSetting({ agent_access_level: lvl })}
                            className={`py-1.5 rounded-xl border text-[11px] font-medium capitalize cursor-pointer transition-colors ${
                              (settings.agent_access_level || 'full') === lvl
                                ? 'ol-nav-active border-[var(--ol-accent)]'
                                : 'bg-[#FBFAF7] border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Interruttori rapidi: Controllo PC, Web, Voce */}
                  <div className="space-y-1.5 pt-1 border-t border-[#ECE9E2]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-700">{L('Controllo PC (mouse/tastiera)', 'PC Control (mouse/keyboard)')}</span>
                      <button
                        type="button"
                        onClick={() => quickToggleSetting({ pc_control: settings.pc_control === 'on' ? 'off' : 'on' })}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                          settings.pc_control === 'on' ? 'ol-btn-primary' : 'bg-[#F3F1EA] text-zinc-600'
                        }`}
                      >
                        {settings.pc_control === 'on' ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-700 flex items-center gap-1.5">
                        <Globe className="h-3.5 w-3.5 text-zinc-500" /> {L('Ricerca Web live', 'Live web search')}
                      </span>
                      <button
                        type="button"
                        onClick={() => quickToggleSetting({ web_search: settings.web_search === 'on' ? 'off' : 'on' })}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                          settings.web_search === 'on' ? 'ol-btn-primary' : 'bg-[#F3F1EA] text-zinc-600'
                        }`}
                      >
                        {settings.web_search === 'on' ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-700 flex items-center gap-1.5">
                        {autoVoiceReply ? <Volume2 className="h-3.5 w-3.5 text-zinc-500" /> : <VolumeX className="h-3.5 w-3.5 text-zinc-500" />}
                        {L('Lettura vocale automatica', 'Auto read-aloud')}
                      </span>
                      <button
                        type="button"
                        onClick={onToggleAutoVoice}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                          autoVoiceReply ? 'ol-btn-primary' : 'bg-[#F3F1EA] text-zinc-600'
                        }`}
                      >
                        {autoVoiceReply ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>

                  {/* Ragionamento + Profilo agente */}
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#ECE9E2]">
                    <label className="space-y-1 text-[11px]">
                      <span className="text-zinc-500 flex items-center gap-1"><Brain className="h-3 w-3" /> {L('Pensiero', 'Thinking')}</span>
                      <select
                        value={settings.reasoning_effort || 'medium'}
                        onChange={e => quickToggleSetting({ reasoning_effort: e.target.value as GlobalSettings['reasoning_effort'] })}
                        className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-2 py-1.5 text-xs text-zinc-900"
                      >
                        <option value="off">{L('Spento', 'Off')}</option>
                        <option value="low">{L('Basso', 'Low')}</option>
                        <option value="medium">{L('Medio', 'Medium')}</option>
                        <option value="high">{L('Alto', 'High')}</option>
                      </select>
                    </label>
                    <label className="space-y-1 text-[11px]">
                      <span className="text-zinc-500">{L('Agente', 'Agent')}</span>
                      <select
                        value={displayPersonaId}
                        onChange={e => {
                          onClearLastTurnAgentMeta?.();
                          quickToggleSetting({ persona: e.target.value });
                        }}
                        className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-2 py-1.5 text-xs text-zinc-900"
                      >
                        {personaOptions.map(p => (
                          <option key={p.id} value={p.id}>
                            {isAutoHandoffPill && p.id === displayPersonaId ? `⚡ ${p.label}` : p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleDictation}
              className={`flex h-9 w-9 items-center justify-center rounded-full shrink-0 transition-all cursor-pointer ${
                isDictating
                  ? 'bg-red-600/15 text-red-700 border border-red-500/40 animate-pulse'
                  : 'bg-[#F3F1EA] hover:bg-[#ECE9E2] text-zinc-700'
              }`}
              title={isDictating ? L('Ferma dettatura', 'Stop dictation') : L('Detta con microfono', 'Voice dictation')}
              aria-label={isDictating ? L('Ferma dettatura', 'Stop dictation') : L('Detta con microfono', 'Voice dictation')}
            >
              <Mic className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                unlockSharedAudioSync();
                onOpenVoiceLive();
              }}
              className="flex h-9 px-3 items-center justify-center gap-1.5 rounded-full bg-[#F3F1EA] hover:bg-[#ECE9E2] border border-[#ECE9E2] text-zinc-800 text-xs font-medium shrink-0 transition-all cursor-pointer"
              title={L('Apri Chat Vocale Live', 'Open Live Voice Chat')}
              aria-label={L('Apri Chat Vocale Live', 'Open Live Voice Chat')}
            >
              <AudioWaveform className="h-4 w-4 text-[var(--ol-accent)]" />
              <span className="hidden sm:inline">Live</span>
            </button>

            {isStreaming ? (
              <>
                <button
                  type="submit"
                  disabled={!inputText.trim() && attachments.length === 0}
                  className="flex h-9 w-9 items-center justify-center rounded-full ol-btn-primary disabled:opacity-40 shrink-0 transition-all cursor-pointer shadow-2xs"
                  title={L('Aggiungi info al turno in corso (integra subito nel contesto)', 'Add info to current turn')}
                  aria-label={L('Aggiungi info al turno in corso', 'Add info to current turn')}
                >
                  <Send className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onStopStreaming}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white shrink-0 transition-all cursor-pointer"
                  title={L('Interrompi generazione', 'Stop generation')}
                  aria-label={L('Interrompi generazione', 'Stop generation')}
                >
                  <Square className="h-4 w-4" />
                </button>
              </>
            ) : (
              <button
                type="submit"
                disabled={!inputText.trim() && attachments.length === 0}
                className="flex h-9 w-9 items-center justify-center rounded-full ol-btn-primary disabled:opacity-40 shrink-0 transition-all cursor-pointer shadow-2xs"
                title={L('Invia messaggio', 'Send message')}
                aria-label={L('Invia messaggio', 'Send message')}
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </form>
      <div className="text-center text-[10px] leading-tight text-zinc-500 mt-1.5 px-2">
        {t('composerDisclaimer')}
      </div>
    </div>
  );
}
