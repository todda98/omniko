import type { WhatsNewPayload } from '../components/WhatsNewModal';
import whatsnewThemesImg from '../assets/whatsnew_themes.jpg';
import whatsnewSetupImg from '../assets/whatsnew_setup.jpg';
import whatsnewSettingsImg from '../assets/whatsnew_settings.jpg';

export const APP_VERSION = '3.1.0';
export const WHATS_NEW_SEEN_KEY = 'omnilocal_last_seen_version';

export const WHATS_NEW_DATA: WhatsNewPayload = {
  version: APP_VERSION,
  changesIt: [
    'Motore Ibrido (Algoritmo vs AI) & Profilo Adattivo Polimorfico: 6 preset (Sportivo, Musicista, Imprenditore, Studente, Creativo, Bilanciato) + ruoli personalizzati con pipeline deterministica < 50 ms e DecisionTrace spiegabile.',
    'Morning Voice & Text Briefing: saluto mattutino personalizzato con meteo, outfit dal Guardaroba, allenamento, impegni, riproduzione vocale TTS locale e notifiche native Desktop + Android.',
    'Nuove App Personali: Calendario & Occasioni (import/export .ics e Gift-Memory Linker), Guardaroba Intelligente (capi da foto + abbinamento outfit) e Daily Journal da segnali indiretti.',
    '4 nuove capacità proattive: Energy & Cognitive Budgeter, 72h Preparation Cascades, Passive-Signal Craft Cadence Tracker e Serendipity Gift-Memory Linker.',
    'Redesign Media Studio: apertura diretta sul composer immagini in stile "New Chat", tendina unica per il modello e Quick Gallery delle ultime 4–5 immagini subito sotto il prompt.',
    'Scheduled Jobs (16 Blueprint stile Hermes) & Messaging Gateway (Telegram, Discord, WhatsApp Cloud API, Home Assistant, Webhook) con guide passo-passo e notifiche di sistema unificate.',
  ],
  changesEn: [
    'Hybrid Decision Engine (Algorithm vs AI) & Polymorphic Adaptive Profile: 6 presets (Athlete, Musician, Entrepreneur, Student, Creative, Balanced) + arbitrary custom roles with a < 50 ms deterministic core and explainable DecisionTrace.',
    'Morning Voice & Text Briefing: personalized wake-up brief with weather, Wardrobe outfit suggestion, workout, agenda, local TTS voice playback, and native Windows + Android notifications.',
    'New Personal Apps: Calendar & Occasions (.ics import/export + Gift-Memory Linker), Smart Wardrobe (photo item capture + contextual outfits), and indirect-signal Daily Journal.',
    '4 distinctive adaptive engines: Energy & Cognitive Budgeter, 72h Preparation Cascades, Passive-Signal Craft Cadence Tracker, and Serendipity Gift-Memory Linker.',
    'Media Studio Redesign: opens directly into a "New Chat"-style image composer with a single model dropdown, 4–5 image Quick Gallery right below, and collapsible advanced controls.',
    'Scheduled Jobs (16 Hermes-style Blueprints) & Messaging Gateway (Telegram, Discord, WhatsApp Cloud API, Home Assistant, Webhook) with built-in setup guides and unified OS notifications.',
  ],
  slides: [
    {
      titleIt: 'Motore Ibrido & Profilo Polimorfico',
      titleEn: 'Hybrid Engine & Polymorphic Profile',
      descIt: 'Apri Profile Studio per adattare Omniko a chi sei (Sportivo, Musicista, Imprenditore o un ruolo su misura): il core algoritmico (< 50 ms, zero token) adatta dashboard, insight e priorità, mentre l’AI locale interviene solo per la sintesi naturale.',
      descEn: 'Open Profile Studio to mold Omniko around who you are (Athlete, Musician, Entrepreneur, or any custom role): a < 50 ms zero-token algorithmic core reshapes cards and priorities while local AI polishes natural prose.',
      image: whatsnewThemesImg,
    },
    {
      titleIt: 'Morning Voice Briefing, Calendario, Guardaroba e Diario',
      titleEn: 'Morning Voice Briefing, Calendar, Wardrobe & Journal',
      descIt: 'Collega agenda (.ics), ricorrenze con idee regalo, capi del tuo armadio e segnali giornalieri (sonno, passi, workout) per ricevere ogni mattina un briefing testuale e vocale pronto all’ascolto.',
      descEn: 'Connect your calendar (.ics), birthdays with gift ideas, wardrobe items, and daily indirect signals (sleep, steps, workouts) for a morning text and voice briefing ready on wake-up.',
      image: whatsnewSetupImg,
    },
    {
      titleIt: 'Nuovo Media Studio, Scheduled Jobs & Messaging',
      titleEn: 'New Media Studio, Scheduled Jobs & Messaging',
      descIt: 'Studio si apre subito sul composer immagini con tendina modello unica e Quick Gallery sotto il prompt. In Agenti trovi i 16 Scheduled Jobs, Messaging (Telegram, Discord, WhatsApp, Home Assistant) e le nuove Notifiche di sistema.',
      descEn: 'Media Studio opens straight to a clean image composer with a single model picker and Quick Gallery. In Agents you now get 16 Scheduled Job blueprints, Messaging connectors, and unified OS notifications.',
      image: whatsnewSettingsImg,
    },
  ],
};

export function hasSeenVersion(version: string = APP_VERSION): boolean {
  try {
    return localStorage.getItem(WHATS_NEW_SEEN_KEY) === version;
  } catch {
    return true;
  }
}

export function markVersionSeen(version: string = APP_VERSION): void {
  try {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, version);
  } catch {
    /* ignore */
  }
}
