import React, { useRef, useState } from 'react';
import type { GlobalSettings, VoiceStyleConfig } from '../types';
import { createStreamingTtsQueue, type StreamingTtsQueue, unlockSharedAudioSync } from '../lib/ttsPlayer';
import { ensureMicPermission, micBlockReason } from '../lib/micPermission';
import { pickLang } from '../lib/i18n';
import type { ApiUrlResolver } from '../lib/api';

export function useVoice(deps: {
  getApi: ApiUrlResolver;
  settings: GlobalSettings;
  setInputText: React.Dispatch<React.SetStateAction<string>>;
  chatInputRef: React.RefObject<HTMLTextAreaElement | null>;
  setWebSearchProgress: (msg: string) => void;
}) {
  const { getApi, settings, setInputText, chatInputRef, setWebSearchProgress } = deps;

  const [voiceLiveOpen, setVoiceLiveOpen] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const dictationRecRef = useRef<{ stop: () => void } | null>(null);
  const [autoVoiceReply, setAutoVoiceReply] = useState<boolean>(() => {
    try {
      return localStorage.getItem('omnilocal_auto_voice') === '1';
    } catch {
      return false;
    }
  });
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const chatTtsRef = useRef<StreamingTtsQueue | null>(null);

  const [availableVoices, setAvailableVoices] = useState<
    Array<{ id: string; name: string; label: string; gender?: string; lang?: string; engine?: string; quality?: string; downloaded?: boolean }>
  >([
    { id: 'edge:it-IT-IsabellaNeural', name: 'Isabella', label: 'Isabella · Neural (IT)', gender: 'F', lang: 'it', engine: 'edge', downloaded: true },
    { id: 'edge:it-IT-GiuseppeMultilingualNeural', name: 'Giuseppe', label: 'Giuseppe · Neural (IT)', gender: 'M', lang: 'it', engine: 'edge', downloaded: true },
    { id: 'qwen3:serena', name: 'Serena · Qwen3', label: 'Serena · Qwen3 1.7B (GPU)', gender: 'F', lang: 'all', engine: 'qwen3', downloaded: false },
    { id: 'piper:it_IT-paola-medium', name: 'Paola · Piper', label: 'Paola · Piper Offline (CPU)', gender: 'F', lang: 'it', engine: 'piper', downloaded: true },
  ]);

  const [availableLanguages, setAvailableLanguages] = useState<Array<{ code: string; name: string; native: string; flag: string }>>([
    { code: 'it', name: 'Italiano', native: 'Italiano', flag: '🇮🇹' },
    { code: 'en', name: 'Inglese', native: 'English', flag: '🇺🇸' },
    { code: 'es', name: 'Spagnolo', native: 'Español', flag: '🇪🇸' },
    { code: 'fr', name: 'Francese', native: 'Français', flag: '🇫🇷' },
    { code: 'de', name: 'Tedesco', native: 'Deutsch', flag: '🇩🇪' },
    { code: 'pt', name: 'Portoghese', native: 'Português', flag: '🇵🇹' },
    { code: 'zh', name: 'Cinese', native: '中文', flag: '🇨🇳' },
    { code: 'ja', name: 'Giapponese', native: '日本語', flag: '🇯🇵' },
    { code: 'ko', name: 'Coreano', native: '한국어', flag: '🇰🇷' },
    { code: 'ru', name: 'Russo', native: 'Русский', flag: '🇷🇺' },
  ]);

  const fetchVoicesCatalog = async () => {
    try {
      const r = await fetch(getApi('/api/voice/voices'));
      const d = r.ok ? await r.json() : null;
      if (d?.voices?.length) setAvailableVoices(d.voices);
      if (d?.languages?.length) setAvailableLanguages(d.languages);
    } catch {}
  };

  const handleToggleDictation = async () => {
    if (isDictating && dictationRecRef.current) {
      dictationRecRef.current.stop();
      dictationRecRef.current = null;
      setIsDictating(false);
      return;
    }
    const insecureHint = await micBlockReason();
    if (insecureHint) {
      alert(insecureHint);
      return;
    }
    const micOk = await ensureMicPermission();
    if (!micOk) {
      alert(
        pickLang(
          'Permesso microfono negato. Su Android: Impostazioni › App › Omniko › Autorizzazioni › Microfono, oppure tocca di nuovo il tasto e scegli "Consenti".',
          'Microphone permission denied. On Android: Settings › Apps › Omniko › Permissions › Microphone, or tap again and choose "Allow".',
        ),
      );
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      // Resta nella chat: mai aprire la Live come ripiego dalla dettatura.
      alert(
        pickLang(
          'Microfono non disponibile in questo browser (getUserMedia assente). Prova Chrome/Edge aggiornati; resti in questa chat.',
          'Microphone unavailable in this browser (getUserMedia missing). Try an updated Chrome/Edge.',
        ),
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const chosenMime = mimeCandidates.find(m => MediaRecorder.isTypeSupported(m)) || '';
      const rec = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = e => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        setIsDictating(false);
        const blob = new Blob(chunks, { type: rec.mimeType || chosenMime || 'audio/webm' });
        if (blob.size < 800) {
          setWebSearchProgress(
            pickLang(
              'Registrazione troppo corta/vuota: parla più a lungo e vicino al microfono.',
              'Recording too short or empty: speak longer and closer to the microphone.',
            ),
          );
          return;
        }
        setWebSearchProgress(pickLang('Trascrizione Whisper...', 'Transcribing with Whisper...'));
        let showErr = false;
        try {
          const buf = await blob.arrayBuffer();
          const sttLang = settings.voice_language || pickLang('it', 'en');
          const res = await fetch(getApi(`/api/voice/stt?language=${encodeURIComponent(sttLang)}&mime=${encodeURIComponent(blob.type)}`), {
            method: 'POST',
            headers: { 'Content-Type': blob.type || 'audio/webm' },
            body: buf,
          });
          if (!res.ok) {
            let detail = `HTTP ${res.status}`;
            try {
              const errBody = await res.json();
              if (errBody?.detail) detail = String(errBody.detail);
            } catch {}
            showErr = true;
            setWebSearchProgress(
              pickLang(
                `Trascrizione fallita (${detail}). Riprova a dettare da questa chat.`,
                `Transcription failed (${detail}). Please try dictating again.`,
              ),
            );
            return;
          }
          const data = await res.json();
          if (data.text) {
            setInputText(prev => (prev ? `${prev.trim()} ${data.text}` : data.text));
            setTimeout(() => chatInputRef.current?.focus(), 30);
          } else {
            showErr = true;
            setWebSearchProgress(
              pickLang(
                'Nessuna parola riconosciuta: riprova parlando più vicino al microfono.',
                'No speech recognized: try speaking closer to the microphone.',
              ),
            );
          }
        } catch (e: any) {
          showErr = true;
          setWebSearchProgress(
            pickLang(
              `Trascrizione non riuscita (${e?.message || 'errore di rete'}). Riprova a dettare da questa chat.`,
              `Transcription failed (${e?.message || 'network error'}). Please try dictating again.`,
            ),
          );
        } finally {
          window.setTimeout(() => setWebSearchProgress(''), showErr ? 15000 : 0);
        }
      };
      dictationRecRef.current = rec;
      rec.start(150);
      setIsDictating(true);
    } catch (err: any) {
      setIsDictating(false);
      // Resta nella chat: niente apertura Live come ripiego. Messaggio con
      // la causa esatta e cosa controllare, visibile anche dopo l'alert.
      const name = String(err?.name || '');
      const msg =
        name === 'NotFoundError' || name === 'OverconstrainedError'
          ? pickLang(
              'Nessun microfono trovato ("Requested device not found"). Controlla: microfono collegato/integrato, Windows Impostazioni > Privacy e sicurezza > Microfono (accesso app desktop), e browser settings. Poi riprova.',
              'No microphone found ("Requested device not found"). Check microphone connection, OS privacy permissions, and browser default device, then retry.',
            )
          : name === 'NotAllowedError'
            ? pickLang(
                "Permesso microfono negato per questo sito. Consenti il microfono dall'icona a sinistra dell'indirizzo, poi riprova.",
                'Microphone permission denied for this site. Allow microphone access in the address bar icon, then retry.',
              )
            : pickLang(
                `Microfono non avviato${name ? ` (${name})` : ''}. Controlla il dispositivo audio e riprova.`,
                `Microphone could not start${name ? ` (${name})` : ''}. Check your audio device and retry.`,
              );
      setWebSearchProgress(msg);
      alert(msg);
    }
  };

  const handleSpeakText = (
    msgId: string,
    text: string,
    voiceOverride?: string,
    voiceStyleOverride?: VoiceStyleConfig,
  ) => {
    unlockSharedAudioSync();
    if (speakingMsgId === msgId) {
      chatTtsRef.current?.stop();
      setSpeakingMsgId(null);
      return;
    }
    chatTtsRef.current?.stop();
    setSpeakingMsgId(msgId);
    const chosenVoice = (voiceOverride || '').trim();
    const q = createStreamingTtsQueue(
      getApi,
      () => voiceStyleOverride?.speed || 1.05,
      speaking => {
        if (!speaking) {
          setSpeakingMsgId(prev => (prev === msgId ? null : prev));
        }
      },
      () => setSpeakingMsgId(prev => (prev === msgId ? null : prev)),
      errMsg => setWebSearchProgress(errMsg),
      () => chosenVoice || settings.tts_voice || 'edge:it-IT-IsabellaNeural',
      () => settings.voice_language || 'it',
      () => voiceStyleOverride,
    );
    chatTtsRef.current = q;
    const sentences = text.match(/[\s\S]{1,350}?(?:[.!?]+(?:\s+|$)|\n+|$)/g) || [text];
    sentences.forEach(s => {
      if (s.trim()) q.enqueue(s.trim());
    });
  };

  const handleToggleAutoVoice = () => {
    unlockSharedAudioSync();
    const next = !autoVoiceReply;
    setAutoVoiceReply(next);
    try {
      localStorage.setItem('omnilocal_auto_voice', next ? '1' : '0');
    } catch {}
    if (next) {
      fetch(getApi('/api/voice/warmup'), { method: 'POST' }).catch(() => {});
    } else {
      chatTtsRef.current?.stop();
      setSpeakingMsgId(null);
    }
  };

  return {
    voiceLiveOpen,
    setVoiceLiveOpen,
    isDictating,
    autoVoiceReply,
    speakingMsgId,
    setSpeakingMsgId,
    chatTtsRef,
    availableVoices,
    availableLanguages,
    fetchVoicesCatalog,
    handleToggleDictation,
    handleSpeakText,
    handleToggleAutoVoice,
  };
}
