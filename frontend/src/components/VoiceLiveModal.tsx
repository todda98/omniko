import React from 'react';
import {
  AudioWaveform,
  Lock,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { unlockSharedAudioSync } from '../lib/ttsPlayer';
import { useI18n } from '../lib/i18n';
import { useVoiceLiveSession, type VoiceLiveTurnResult } from '../hooks/useVoiceLiveSession';

export type { VoiceLiveTurnResult };

interface VoiceLiveModalProps {
  open: boolean;
  onClose: () => void;
  apiBase: (path: string) => string;
  conversationId: string | null;
  ensureConversationId: () => Promise<string | null>;
  selectedModel: string;
  webSearch: boolean;
  agentMode: boolean;
  agentAccessLevel: 'sandbox' | 'standard' | 'full';
  reasoningEffort: string;
  persona?: string;
  ttsVoice: string;
  onChangeTtsVoice: (voiceId: string) => void;
  voiceLanguage: string;
  onChangeVoiceLanguage: (langCode: string, nextTtsVoice?: string, nextOmniSpeaker?: string) => void;
  voiceEngine: 'pipeline' | 'qwen_omni';
  omniModel: string;
  omniSpeaker: string;
  onChangeVoiceEngine: (engine: 'pipeline' | 'qwen_omni') => void;
  onChangeOmniModel: (modelId: string) => void;
  onChangeOmniSpeaker: (speaker: string) => void;
  tailscaleDns?: string | null;
  onTurnComplete: (convId: string, result: VoiceLiveTurnResult) => void;
}

export const VoiceLiveModal: React.FC<VoiceLiveModalProps> = props => {
  const { L } = useI18n();
  const {
    open,
    onClose,
    apiBase,
    selectedModel,
    ttsVoice,
    onChangeTtsVoice,
    voiceLanguage,
    onChangeVoiceLanguage,
    voiceEngine,
    omniModel,
    omniSpeaker,
    onChangeOmniModel,
    onChangeOmniSpeaker,
  } = props;

  const {
    phase,
    micLevel,
    muted,
    ttsMuted,
    setTtsMuted,
    ttsRate,
    setTtsRate,
    voicesList,
    languagesList,
    userTranscript,
    assistantTranscript,
    statusNote,
    setStatusNote,
    sttInfo,
    omniStatus,
    setOmniStatus,
    ttsVoiceRef,
    voiceLanguageRef,
    omniSpeakerRef,
    httpsTargetUrl,
    orbScale,
    handleOrbTap,
    toggleMute,
    bargeEnabled,
    setBargeEnabled,
  } = useVoiceLiveSession(props);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#FBFAF7] text-[#18181B] flex flex-col justify-between p-4 sm:p-6 select-none">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 max-w-2xl w-full mx-auto">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-white border border-[#ECE9E2] shadow-2xs flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4 text-blue-600" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-zinc-900 flex items-center gap-2 flex-wrap">
              <span>Omniko Live</span>
              <select
                value={voiceLanguage || 'it'}
                onChange={e => {
                  const nextLang = e.target.value;
                  unlockSharedAudioSync();
                  voiceLanguageRef.current = nextLang;
                  const matchingEdge = voicesList.find(v => v.engine === 'edge' && v.lang === nextLang);
                  const keepTtsQwen3 = (ttsVoiceRef.current || '').startsWith('qwen3:');
                  const keepOmniQwen3 = (omniSpeakerRef.current || '').startsWith('qwen3:');
                  const nextTts = keepTtsQwen3 ? ttsVoiceRef.current : matchingEdge?.id || ttsVoiceRef.current;
                  const nextOmni = keepOmniQwen3 ? omniSpeakerRef.current : matchingEdge?.id || omniSpeakerRef.current;
                  if (nextTts) ttsVoiceRef.current = nextTts;
                  if (nextOmni) omniSpeakerRef.current = nextOmni;
                  onChangeVoiceLanguage(nextLang, nextTts, nextOmni);
                }}
                className="text-[11px] bg-white border border-[#E3E0D6] rounded-full px-2 py-0.5 text-zinc-800 focus:outline-none cursor-pointer"
                title={L('Seleziona lingua conversazione', 'Select conversation language')}
              >
                {languagesList.map(l => (
                  <option key={l.code} value={l.code} className="bg-white text-zinc-900">
                    {l.flag} {l.native}
                  </option>
                ))}
              </select>

              {/* Decisione definitiva (2026-12-14): Live solo pipeline
                  cervello Qwen35 + voce Qwen3-TTS. Il motore end-to-end
                  Qwen-Omni e' rimosso dal percorso Live: non sta in VRAM
                  insieme a Strata (32 GB) e la sua ricarica era instabile. */}
              <span
                className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-semibold bg-blue-600/12 text-blue-700 border border-blue-600/20"
                title={L('Motore definitivo: cervello Qwen 35B + voce Qwen3-TTS', 'Pipeline: LLM + Qwen3-TTS voice')}
              >
                {L('Neurale + LLM · definitivo', 'Neural + LLM · pipeline')}
              </span>

              {voiceEngine === 'qwen_omni' ? (
                <>
                  <select
                    value={omniModel || 'Qwen/Qwen2.5-Omni-3B'}
                    onChange={e => {
                      const mid = e.target.value;
                      unlockSharedAudioSync();
                      onChangeOmniModel(mid);
                      fetch(apiBase(`/api/voice/omni/warmup?model=${encodeURIComponent(mid)}`), { method: 'POST' })
                        .then(r => (r.ok ? r.json() : null))
                        .then(d => d && setOmniStatus(d))
                        .catch(() => {});
                    }}
                    className="text-[11px] bg-white border border-emerald-600/30 rounded-full px-2.5 py-0.5 text-emerald-800 focus:outline-none cursor-pointer"
                    title={L('Modello Qwen-Omni', 'Qwen-Omni model')}
                  >
                    <option value="Qwen/Qwen2.5-Omni-3B" className="bg-white text-zinc-900">
                      {L('Qwen2.5-Omni 3B (Veloce)', 'Qwen2.5-Omni 3B (Fast)')}
                    </option>
                    <option value="Qwen/Qwen2.5-Omni-7B" className="bg-white text-zinc-900">
                      Qwen2.5-Omni 7B (Pro)
                    </option>
                  </select>
                  <select
                    value={omniSpeaker || 'edge:it-IT-IsabellaNeural'}
                    onChange={e => {
                      const spk = e.target.value;
                      unlockSharedAudioSync();
                      omniSpeakerRef.current = spk;
                      onChangeOmniSpeaker(spk);
                      if (spk.startsWith('qwen3:')) {
                        fetch(apiBase('/api/voice/qwen3/warmup'), { method: 'POST' }).catch(() => {});
                        setStatusNote(L('Caricamento Qwen3-TTS 1.7B sulla GPU in corso...', 'Loading Qwen3-TTS 1.7B on GPU...'));
                      }
                    }}
                    className="text-[11px] bg-white border border-blue-600/30 rounded-full px-2.5 py-0.5 text-blue-800 focus:outline-none cursor-pointer"
                    title={L('Voce output multilingua', 'Multilingual output voice')}
                  >
                    {voicesList
                      .filter(v => !v.lang || v.lang === 'all' || v.lang === (voiceLanguage || 'it'))
                      .map(v => (
                        <option key={v.id} value={v.id} className="bg-white text-zinc-900">
                          {v.label}
                        </option>
                      ))}
                    <option value="Chelsie" className="bg-white text-zinc-900">
                      {L('Chelsie · Qwen Nativa (EN)', 'Chelsie · Qwen Native (EN)')}
                    </option>
                    <option value="Ethan" className="bg-white text-zinc-900">
                      {L('Ethan · Qwen Nativo (EN)', 'Ethan · Qwen Native (EN)')}
                    </option>
                  </select>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                      omniStatus?.loaded
                        ? 'bg-emerald-600/12 text-emerald-800'
                        : omniStatus?.state === 'error'
                          ? 'bg-red-600/12 text-red-700'
                          : 'bg-amber-600/12 text-amber-800'
                    }`}
                  >
                    {omniStatus?.loaded
                      ? L('GPU Pronto', 'GPU Ready')
                      : omniStatus?.state === 'downloading'
                        ? L(`Download ${omniStatus.progress_pct || 0}% · voce classica`, `Downloading ${omniStatus.progress_pct || 0}% · fallback voice`)
                        : omniStatus?.state === 'loading'
                          ? L(`Omni in avvio ${omniStatus.progress_pct || 0}% · voce classica`, `Starting Omni ${omniStatus.progress_pct || 0}% · fallback voice`)
                          : omniStatus?.state === 'error'
                            ? L('Errore · voce classica', 'Error · fallback voice')
                            : L('In avvio...', 'Starting...')}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-600/12 text-blue-700">
                    {sttInfo?.stt_ready ? `Whisper ${sttInfo.model || 'base'}` : 'Whisper...'}
                  </span>
                  <select
                    value={ttsVoice || 'edge:it-IT-IsabellaNeural'}
                    onChange={e => {
                      const vid = e.target.value;
                      unlockSharedAudioSync();
                      ttsVoiceRef.current = vid;
                      onChangeTtsVoice(vid);
                      fetch(apiBase(`/api/voice/warmup?voice=${encodeURIComponent(vid)}`), { method: 'POST' }).catch(() => {});
                    }}
                    className="text-[11px] bg-white border border-blue-600/30 rounded-full px-2.5 py-0.5 text-blue-800 focus:outline-none cursor-pointer"
                    title={L('Cambia voce AI', 'Change voice')}
                  >
                    {voicesList
                      .filter(v => !v.lang || v.lang === 'all' || v.lang === (voiceLanguage || 'it'))
                      .map(v => (
                        <option key={v.id} value={v.id} className="bg-white text-zinc-900">
                          {v.label}
                        </option>
                      ))}
                  </select>
                </>
              )}
            </div>
            <div className="text-[11px] text-zinc-500 truncate">
              {voiceEngine === 'qwen_omni' ? `${omniModel} · End-to-End GPU` : selectedModel}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTtsRate(r => (r >= 1.25 ? 0.95 : Number((r + 0.15).toFixed(2))))}
            className="px-2.5 py-1.5 rounded-full bg-white hover:bg-[#F3F1EA] border border-[#ECE9E2] text-xs font-mono text-zinc-700 cursor-pointer"
            title={L('Velocità voce', 'Voice speed')}
          >
            {ttsRate.toFixed(2)}x
          </button>
          <button
            type="button"
            onClick={() => setTtsMuted(v => !v)}
            className="p-2 rounded-full bg-white hover:bg-[#F3F1EA] border border-[#ECE9E2] text-zinc-700 cursor-pointer"
            title={ttsMuted ? L('Riattiva voce', 'Unmute voice') : L('Silenzia voce', 'Mute voice')}
          >
            {ttsMuted ? <VolumeX className="h-4 w-4 text-amber-600" /> : <Volume2 className="h-4 w-4 text-blue-600" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white hover:bg-[#F3F1EA] border border-[#ECE9E2] text-zinc-700 cursor-pointer"
            title={L('Chiudi Live', 'Close Live')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Center Orb & Live Transcripts */}
      <div className="flex-1 flex flex-col items-center justify-center max-w-xl w-full mx-auto gap-6 py-4 overflow-hidden">
        {phase === 'blocked' ? (
          <div className="w-full rounded-2xl bg-white border border-amber-500/35 p-5 text-center space-y-3 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-amber-500/15 text-amber-700 flex items-center justify-center mx-auto">
              <Lock className="h-6 w-6" />
            </div>
            <h3 className="text-base font-semibold text-zinc-900">
              {statusNote && /HTTPS|HTTP|contesto sicuro|cifrato/i.test(statusNote)
                ? L('Microfono bloccato su HTTP non cifrato', 'Microphone blocked on unencrypted HTTP')
                : L('Live vocale non avviata', 'Live voice did not start')}
            </h3>
            <p className="text-xs text-zinc-600 leading-relaxed">{statusNote}</p>
            {httpsTargetUrl && (
              <a
                href={httpsTargetUrl}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold text-white transition-colors"
              >
                <Lock className="h-3.5 w-3.5" />
                {L(`Apri su HTTPS Tailscale (${httpsTargetUrl})`, `Open on HTTPS Tailscale (${httpsTargetUrl})`)}
              </a>
            )}
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={handleOrbTap}
              className="relative flex items-center justify-center w-48 h-48 cursor-pointer focus:outline-none group"
              title={phase === 'speaking' || phase === 'thinking' ? L('Tocca per interrompere', 'Tap to interrupt') : L('Tocca per inviare subito', 'Tap to send now')}
            >
              <div
                className="absolute inset-0 rounded-full blur-2xl opacity-45 transition-transform duration-150"
                style={{
                  transform: `scale(${orbScale})`,
                  background:
                    phase === 'speaking'
                      ? 'radial-gradient(circle, #60a5fa 0%, #059669 45%, #d97706 80%, transparent 100%)'
                      : phase === 'thinking' || phase === 'transcribing'
                        ? 'radial-gradient(circle, #93c5fd 0%, #2563eb 55%, transparent 100%)'
                        : 'radial-gradient(circle, #3b82f6 0%, #1d4ed8 45%, #059669 75%, transparent 100%)',
                }}
              />
              <div
                className={`relative w-32 h-32 rounded-full flex items-center justify-center border border-white/60 shadow-xl transition-transform duration-150 ${
                  phase === 'thinking' || phase === 'transcribing' ? 'animate-pulse' : ''
                }`}
                style={{
                  transform: `scale(${Math.min(1.22, 0.94 + micLevel * 0.25)})`,
                  background:
                    phase === 'muted'
                      ? '#ECE9E2'
                      : 'linear-gradient(135deg, #2563EB, #059669, #D97706)',
                }}
              >
                {phase === 'muted' ? (
                  <MicOff className="h-10 w-10 text-zinc-600" />
                ) : phase === 'speaking' ? (
                  <Volume2 className="h-10 w-10 text-white animate-pulse" />
                ) : (
                  <AudioWaveform className="h-10 w-10 text-white" />
                )}
              </div>
            </button>

            <div className="text-xs font-medium text-blue-700 tracking-wide text-center px-4">{statusNote}</div>

            {(userTranscript || assistantTranscript) && (
              <div className="w-full max-h-48 overflow-y-auto rounded-2xl bg-white border border-[#ECE9E2] shadow-sm p-4 space-y-2.5 text-left">
                {userTranscript && (
                  <p className="text-xs text-zinc-500">
                    <span className="font-semibold text-blue-700">{L('Tu: ', 'You: ')}</span>
                    {userTranscript}
                  </p>
                )}
                {assistantTranscript && (
                  <p className="text-sm text-zinc-900 leading-relaxed">{assistantTranscript}</p>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="flex items-center justify-center gap-5 pb-2 max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={toggleMute}
          className={`h-14 w-14 rounded-full flex items-center justify-center transition-all cursor-pointer ${
            muted ? 'bg-amber-500/15 text-amber-800 border border-amber-500/40' : 'bg-white hover:bg-[#F3F1EA] text-zinc-800 border border-[#ECE9E2] shadow-xs'
          }`}
          title={muted ? L('Riattiva microfono', 'Unmute microphone') : L('Metti in muto', 'Mute microphone')}
        >
          {muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
        </button>

        <button
          type="button"
          onClick={() => setBargeEnabled(!bargeEnabled)}
          className={`h-14 w-14 rounded-full flex items-center justify-center transition-all cursor-pointer ${
            bargeEnabled
              ? 'bg-white hover:bg-[#F3F1EA] text-blue-700 border border-[#ECE9E2] shadow-xs'
              : 'bg-[#F3F1EA] text-zinc-400 border border-[#ECE9E2]'
          }`}
          title={
            bargeEnabled
              ? L('Interruzione vocale attiva: parla per fermare Omniko (clic per disattivare)', 'Barge-in active: speak to interrupt Omniko (click to disable)')
              : L('Interruzione vocale disattivata: clic per riattivarla', 'Barge-in disabled: click to enable')
          }
        >
          <AudioWaveform className="h-6 w-6" />
        </button>

        {phase === 'listening' && (
          <button
            type="button"
            onClick={handleOrbTap}
            className="h-14 px-5 rounded-full bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-sm transition-all"
            title={L('Invia frase registrata subito', 'Send recorded phrase now')}
          >
            <Send className="h-4 w-4" />
            {L('Invia ora', 'Send now')}
          </button>
        )}

        {(phase === 'speaking' || phase === 'thinking') && (
          <button
            type="button"
            onClick={handleOrbTap}
            className="h-14 px-5 rounded-full bg-white hover:bg-[#F3F1EA] text-zinc-900 text-xs font-semibold flex items-center gap-2 cursor-pointer border border-[#ECE9E2] shadow-xs transition-all"
          >
            {L('Interrompi', 'Interrupt')}
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          className="h-14 w-14 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg cursor-pointer transition-all"
          title={L('Termina Live', 'End Live')}
        >
          <PhoneOff className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
};
