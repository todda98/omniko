import { useState } from 'react';
import {
  Bot,
  Box,
  Bug,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FolderGit2,
  KeyRound,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface FirstRunGuideModalProps {
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}

const STORAGE_KEY = 'omnilocal_onboarding_done';

export function hasCompletedOnboarding(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markOnboardingDone(): void {
  try {
    localStorage.setItem(STORAGE_KEY, '1');
  } catch {
    /* noop */
  }
}

export function FirstRunGuideModal({ open, onClose, onOpenSettings }: FirstRunGuideModalProps) {
  const { L } = useI18n();
  const [step, setStep] = useState(0);

  if (!open) return null;

  const steps = [
    {
      icon: ShieldCheck,
      color: 'text-emerald-600 bg-emerald-50 border-emerald-200',
      title: L('Benvenuto in OmniLocal', 'Welcome to OmniLocal'),
      subtitle: L('100% locale, privato e senza telemetria', '100% local-first, private, zero telemetry'),
      body: L(
        'Tutte le chat, le memorie, i file e le chiavi API restano sul tuo dispositivo. Nessun dato personale viene inviato a server esterni senza la tua scelta esplicita.',
        'All your chats, memories, files, and API keys stay strictly on your machine. Nothing leaves your device unless you explicitly enable a cloud provider or share feedback.',
      ),
      bullets: L(
        '• Privacy Lock integrato sui domini sensibili (@salute, @coach, @casa, @mail)\n• Zero account email obbligatorio\n• Controllo completo con approvazione su comandi sensibili',
        '• Built-in Privacy Lock for sensitive domains (@health, @coach, @home, @mail)\n• No mandatory email account\n• Human-in-the-loop approval gates for sensitive actions',
      ).split('\n'),
    },
    {
      icon: Cpu,
      color: 'text-blue-600 bg-blue-50 border-blue-200',
      title: L('Scegli il tuo Motore AI', 'Choose Your AI Engine'),
      subtitle: L('Funziona con qualsiasi motore OpenAI-compatibile', 'Works with any OpenAI-compatible engine'),
      body: L(
        'Puoi usare modelli locali o esterni e cambiarli in qualsiasi momento da Impostazioni → API e Provider.',
        'Run models locally or connect any external engine, and switch anytime from Settings → API & Providers.',
      ),
      bullets: L(
        '• GPU Locale (llama.cpp): carica file .gguf direttamente sul PC\n• Server Esterni: Ollama, LM Studio, vLLM, SGLang, TabbyAPI, Strata\n• Cloud API (opzionale): OpenRouter, OpenAI, DeepSeek, Groq',
        '• Built-in Local GPU (llama.cpp): load .gguf files directly on your PC\n• External Servers: Ollama, LM Studio, vLLM, SGLang, TabbyAPI, Strata\n• Optional Cloud APIs: OpenRouter, OpenAI, DeepSeek, Groq',
      ).split('\n'),
    },
    {
      icon: Bot,
      color: 'text-violet-600 bg-violet-50 border-violet-200',
      title: L('Agenti & Memorie Isolate', 'Agents & Isolated Memory'),
      subtitle: L('Ogni specialista ricorda solo il proprio dominio', 'Each specialist remembers only its own domain'),
      body: L(
        'Tagga un agente in chat con @ per attivare strumenti, istruzioni e memoria separata.',
        'Mention any specialist with @ in chat to activate dedicated tools, prompts, and isolated memory.',
      ),
      bullets: L(
        '• @salute — referti medici, esami, Health Connect (100% locale)\n• @coach — allenamento, schede e progressi con l’app Personal Trainer\n• @casa / @mail / @coder — domotica, email/calendario e sviluppo',
        '• @health — medical reports, labs, Health Connect (100% local)\n• @coach — workouts, plans & progress with the built-in Personal Trainer app\n• @home / @mail / @coder — smart home, email/calendar & coding',
      ).split('\n'),
    },
    {
      icon: FolderGit2,
      color: 'text-amber-600 bg-amber-50 border-amber-200',
      title: L('Progetti & App Built-in', 'Projects & Built-in Apps'),
      subtitle: L('Organizza il lavoro senza mescolare i contesti', 'Keep work organized without mixing contexts'),
      body: L(
        'Collega le cartelle dei tuoi repository in Progetti e usa il tasto + per aprire nuove chat pulite dentro lo stesso progetto.',
        'Connect local repositories under Projects and click + to open fresh, clean chats inside the same project folder.',
      ),
      bullets: L(
        '• Esplora file, Git status e diff direttamente nel progetto\n• App pronte all’uso: Personal Trainer, Dispensa, Salute, Dashboard\n• Usa App Factory per creare le tue micro-app HTML/JS locali',
        '• Browse files, Git status, and code directly in your project\n• Built-in apps included: Personal Trainer, Pantry, Health, Dashboard\n• Use App Factory to build your own local HTML/JS micro-apps',
      ).split('\n'),
    },
    {
      icon: Box,
      color: 'text-sky-600 bg-sky-50 border-sky-200',
      title: L('Studio, CAD & App Android', 'Studio, CAD & Android App'),
      subtitle: L('Foto, video, 3D, PCB e offline sul telefono', 'Images, video, 3D, PCB & offline phone mode'),
      body: L(
        'Espandi OmniLocal oltre la chat di testo su PC e smartphone.',
        'Go beyond text chat across desktop engineering tools and mobile.',
      ),
      bullets: L(
        '• Studio: immagini, video e 3D (.glb) in locale o su Google Colab GPU\n• CAD & PCB: Build123d, KiCad, SPICE, MCP Fusion 360 & Blender\n• Android APK: Tailscale HTTPS + motore offline LiteRT-LM (.litertlm)',
        '• Studio: images, video & 3D (.glb) locally or on Google Colab GPU\n• CAD & PCB: Build123d, KiCad, SPICE, Fusion 360 & Blender MCP\n• Android APK: Tailscale HTTPS + offline LiteRT-LM (.litertlm) engine',
      ).split('\n'),
    },
    {
      icon: KeyRound,
      color: 'text-zinc-800 bg-zinc-100 border-zinc-300',
      title: L('Licenza Pro & Feedback Beta', 'Pro License & Beta Feedback'),
      subtitle: L('Attivazione offline Ed25519 + segnalazione bug', 'Offline Ed25519 activation + bug reporting'),
      body: L(
        'Hai ricevuto una chiave beta? Attivala in Impostazioni → API e Provider. Puoi inviare bug o idee in qualsiasi momento col pulsante Send Feedback.',
        'Have a beta key? Activate it under Settings → API & Providers. Use Send Feedback anytime to open a pre-filled GitHub Issue (zero private data attached).',
      ),
      bullets: L(
        '• Formato chiave offline: OMNI1.<payload>.<signature>\n• Nessuna chiamata esterna per verificare la licenza\n• Questa guida è sempre riapribile da Impostazioni',
        '• Offline key format: OMNI1.<payload>.<signature>\n• Zero network calls required to verify your license\n• Reopen this guide anytime from Settings',
      ).split('\n'),
    },
  ];

  const cur = steps[step];
  const Icon = cur.icon;
  const isLast = step === steps.length - 1;

  const finish = (openCfg = false) => {
    markOnboardingDone();
    onClose();
    if (openCfg) onOpenSettings();
  };

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white border border-[#ECE9E2] shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#ECE9E2]">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-500">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>
              {L(`Guida rapida • Passo ${step + 1} di ${steps.length}`, `Quick Start • Step ${step + 1} of ${steps.length}`)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => finish(false)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
            aria-label={L('Chiudi guida', 'Close guide')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className={`h-11 w-11 rounded-2xl border flex items-center justify-center shrink-0 ${cur.color}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-zinc-900 leading-tight">{cur.title}</h2>
              <p className="text-xs text-zinc-500 mt-0.5">{cur.subtitle}</p>
            </div>
          </div>

          <p className="text-sm text-zinc-700 leading-relaxed">{cur.body}</p>

          <div className="rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-3.5 space-y-1.5">
            {cur.bullets.map((b, i) => (
              <div key={i} className="text-xs text-zinc-700 leading-relaxed">
                {b}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-center gap-1.5 pt-1">
            {steps.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setStep(i)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  i === step ? 'w-6 bg-zinc-900' : 'w-1.5 bg-zinc-300 hover:bg-zinc-400'
                }`}
                aria-label={`Step ${i + 1}`}
              />
            ))}
          </div>
        </div>

        <div className="px-5 py-3.5 bg-[#FBFAF7] border-t border-[#ECE9E2] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setStep(s => Math.max(0, s - 1))}
            disabled={step === 0}
            className="px-3 py-2 rounded-xl border border-[#ECE9E2] bg-white text-xs font-semibold text-zinc-700 flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            {L('Indietro', 'Back')}
          </button>

          <div className="flex items-center gap-2">
            {isLast && (
              <button
                type="button"
                onClick={() => finish(true)}
                className="px-3.5 py-2 rounded-xl border border-[#ECE9E2] bg-white hover:bg-[#F3F1EA] text-xs font-semibold text-zinc-800 flex items-center gap-1.5 cursor-pointer"
              >
                <Bug className="h-3.5 w-3.5 text-amber-600" />
                {L('Apri Impostazioni', 'Open Settings')}
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? finish(false) : setStep(s => Math.min(steps.length - 1, s + 1)))}
              className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <span>{isLast ? L('Inizia', 'Get Started') : L('Avanti', 'Next')}</span>
              {!isLast && <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
