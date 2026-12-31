import type { WhatsNewPayload } from '../components/WhatsNewModal';
import whatsnewThemesImg from '../assets/whatsnew_themes.jpg';
import whatsnewSetupImg from '../assets/whatsnew_setup.jpg';
import whatsnewSettingsImg from '../assets/whatsnew_settings.jpg';

export const APP_VERSION = '3.0.0';
export const WHATS_NEW_SEEN_KEY = 'omnilocal_last_seen_version';

export const WHATS_NEW_DATA: WhatsNewPayload = {
  version: APP_VERSION,
  changesIt: [
    'Nuovo nome e identità: OmniLocal diventa Omniko, il tuo assistente personale 100% locale (omniko.space).',
    'Nuovi temi atmosferici Cosmos (blu notte, orizzonte cosmico e card traslucide) e Linear Aurora (ossidiana #0A0A0C con linea indaco).',
    'Saluto personalizzabile in Home tramite il campo locale display_name ("Buongiorno, [Nome].").',
    'Account Locali & Team: profili isolati con PIN opzionale, canali team condivisi su LAN/Tailscale e blocco privacy su @salute.',
    'Agenti Proattivi locali: controlli automatici Salute, geofencing Android opt-in e regole trigger if/then con cooldown.',
    'Impostazioni Simple/Advanced, Smart Setup Wizard al primo avvio, Confronto Modelli side-by-side e import Apple Health XML/ZIP.',
  ],
  changesEn: [
    'New identity: OmniLocal becomes Omniko, Your Personal Assistant (omniko.space).',
    'New atmospheric themes: Cosmos (midnight blue, cosmic horizon artwork, translucent cards) and Linear Aurora (obsidian #0A0A0C, hairline borders, indigo glass aurora).',
    'Personalized Home greeting powered by the local display_name field ("Good morning, [Name].").',
    'Local Accounts & Teams: isolated local profiles with optional PINs, shared LAN/Tailscale team channels, and strict @health privacy guardrails.',
    'Proactive Local Agents: automatic Health check-ins, opt-in Android geofencing, and local if/then trigger rules with anti-spam cooldowns.',
    'Simple/Advanced Settings, guided Smart Setup Wizard, side-by-side Model Compare, and Apple Health XML/ZIP import.',
  ],
  slides: [
    {
      titleIt: 'Nuovi temi Cosmos e Linear Aurora',
      titleEn: 'New Cosmos & Linear Aurora Themes',
      descIt: 'Scegli tra Light Forest, Dark Forest, Dark Ocean, Cosmos e Linear Aurora con artwork dedicati in Home.',
      descEn: 'Switch between Light Forest, Dark Forest, Dark Ocean, Cosmos, and Linear Aurora, each paired with bespoke editorial Home artwork.',
      image: whatsnewThemesImg,
    },
    {
      titleIt: 'Smart Setup Wizard guidato',
      titleEn: 'Guided Smart Setup Wizard',
      descIt: 'Scegli il tuo profilo (solo testo, immagini, voce o completo) e lascia che Omniko consigli i modelli giusti per la tua GPU.',
      descEn: 'Pick your profile (text, images, voice, or full) and let Omniko recommend models tailored to your GPU.',
      image: whatsnewSetupImg,
    },
    {
      titleIt: 'Impostazioni Simple & Advanced',
      titleEn: 'Simple & Advanced Settings',
      descIt: 'La vista Simple mostra solo le 5 card essenziali; passa ad Advanced quando vuoi accedere a ogni parametro tecnico.',
      descEn: 'Simple view focuses on 5 clean cards; switch to Advanced anytime for every engine, network, and extension control.',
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
