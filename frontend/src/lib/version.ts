import type { WhatsNewPayload } from '../components/WhatsNewModal';
import whatsnewThemesImg from '../assets/whatsnew_themes.jpg';
import whatsnewSetupImg from '../assets/whatsnew_setup.jpg';
import whatsnewSettingsImg from '../assets/whatsnew_settings.jpg';

export const APP_VERSION = '3.1.1';
export const WHATS_NEW_SEEN_KEY = 'omnilocal_last_seen_version';

export const WHATS_NEW_DATA: WhatsNewPayload = {
  version: APP_VERSION,
  changesIt: [
    'Nuovo Spazio Personale (Personal Command Cockpit): plancia operativa a 2 colonne senza tab all’ingresso con barra audio del Morning Briefing, Piano di Oggi + Outfit 1-click ("Indossa Oggi"), Checklist 72h spuntabile e Cattura Rapida nel Diario.',
    'Energia, Abitudini & Ricorrenze ridisegnati in linguaggio naturale: 3 anelli SVG (Fisico, Focus Mentale, Creativo) con spiegazioni "Perché?", registrazione sessioni "+1" persistente su SQLite e "Altre idee regalo" in 1 click.',
    'Pannello laterale "Personalizza Spazio & Privacy": Profilo di Vita, Routine settimanali, slider di priorità chiari e switch Local-Only Strict sempre a portata di mano.',
    'Lettura vocale (TTS) del Morning Briefing migliorata (EN & IT): rimossi simboli markdown, underscore e separatori letti ad alta voce per una voce naturale e scorrevole.',
    'Fix navigazione Indietro dal Diario (Spazio Personale → Diario → Indietro) su desktop, browser e Android senza loop, più feed unificato delle notifiche locali.',
  ],
  changesEn: [
    'Redesigned My Space (Personal Command Cockpit): unified 2-column daily workspace with Morning Briefing audio strip, Today’s Plan + 1-click "Wear Today" outfit, checkable 72-hour Action Checklist, and inline Quick Capture to Journal.',
    'Human-language Energy, Habits & Birthdays: 3 SVG rings (Physical, Mental Focus, Creative) with plain-language "Why?" popovers, persistent 1-tap "+1" habit logging in SQLite, and 1-click "Suggest more ideas" for upcoming birthdays.',
    'Slide-over "Customize Space & Privacy" drawer: Focus Profile presets, weekly habits editor, plain-language priority sliders, and Local-Only Strict toggle without cluttering your daily workspace.',
    'Natural Morning Briefing TTS playback (EN & IT): strips markdown symbols, enum underscores, and separators before synthesis for smooth voice delivery.',
    'Fixed in-app Back navigation from Journal (My Space → Journal → Back) across desktop, browser, and Android with zero loops, plus unified local notification feed.',
  ],
  slides: [
    {
      titleIt: 'Spazio Personale — Personal Command Cockpit',
      titleEn: 'My Space — Personal Command Cockpit',
      descIt: 'Apri Spazio Personale direttamente sulla tua giornata: briefing vocale, agenda e outfit con "Indossa Oggi", checklist delle prossime 72 ore e nota rapida nel Diario senza cambiare schermata.',
      descEn: 'Open My Space straight into your day: voice briefing, timeline paired with 1-click "Wear Today" outfit, checkable 72-hour prep list, and inline Quick Capture to Journal.',
      image: whatsnewThemesImg,
    },
    {
      titleIt: 'Energia, Abitudini +1 & Spiegazioni Chiare',
      titleEn: 'Energy Rings, +1 Habits & Plain-Language "Why?"',
      descIt: 'Zero gergo tecnico: controlla Fisico, Focus Mentale e Creativo a colpo d’occhio, registra una sessione con "+1" e tocca "Perché?" per leggere le motivazioni reali in italiano o inglese.',
      descEn: 'Zero technical jargon: glance at Physical, Mental Focus, and Creative rings, log habit sessions with "+1", and tap "Why?" for clear, human explanations.',
      image: whatsnewSetupImg,
    },
    {
      titleIt: 'Personalizzazione, Privacy Locale & Voce Naturale',
      titleEn: 'Customization, Local Privacy & Natural Voice',
      descIt: 'Gestisci Profilo di Vita, routine, priorità e modalità Local-Only dal nuovo pannello laterale, e ascolta il Morning Briefing con lettura vocale pulita e navigazione Indietro sempre fluida.',
      descEn: 'Tune Focus Profile, routines, priorities, and Local-Only privacy from the slide-over drawer, and listen to your Morning Briefing with clean voice formatting and seamless Back navigation.',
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
