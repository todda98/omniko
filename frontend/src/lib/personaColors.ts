export interface PersonaColorTheme {
  id: string;
  label: string;
  swatch: string;
  pill: string;
  badge: string;
  cardAccent: string;
  /** Sfondo/bordo del messaggio dell'agente in chat (armonizzato chiaro + scuro). */
  bubble: string;
  /** Cerchietto con l'icona/avatar dell'agente. */
  avatar: string;
}

const THEMES: Record<string, PersonaColorTheme> = {
  emerald: {
    id: 'emerald',
    label: 'Verde',
    swatch: 'bg-emerald-500',
    pill: 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border border-emerald-600/35',
    badge: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    cardAccent: 'border-emerald-200/90 dark:border-emerald-500/30 hover:border-emerald-300',
    bubble: 'rounded-2xl border border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50/55 dark:bg-emerald-500/10 px-4 py-3',
    avatar: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30',
  },
  amber: {
    id: 'amber',
    label: 'Ambra',
    swatch: 'bg-amber-500',
    pill: 'bg-amber-500/15 text-amber-900 dark:text-amber-300 border border-amber-500/35',
    badge: 'bg-amber-50 text-amber-900 border border-amber-200',
    cardAccent: 'border-amber-200/90 dark:border-amber-500/30 hover:border-amber-300',
    bubble: 'rounded-2xl border border-amber-200/80 dark:border-amber-500/25 bg-amber-50/55 dark:bg-amber-500/10 px-4 py-3',
    avatar: 'bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30',
  },
  sky: {
    id: 'sky',
    label: 'Azzurro',
    swatch: 'bg-sky-500',
    pill: 'bg-sky-500/15 text-sky-900 dark:text-sky-300 border border-sky-500/35',
    badge: 'bg-sky-50 text-sky-800 border border-sky-200',
    cardAccent: 'border-sky-200/90 dark:border-sky-500/30 hover:border-sky-300',
    bubble: 'rounded-2xl border border-sky-200/80 dark:border-sky-500/25 bg-sky-50/55 dark:bg-sky-500/10 px-4 py-3',
    avatar: 'bg-sky-100 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-500/30',
  },
  violet: {
    id: 'violet',
    label: 'Viola',
    swatch: 'bg-violet-500',
    pill: 'bg-violet-500/15 text-violet-900 dark:text-violet-300 border border-violet-500/35',
    badge: 'bg-violet-50 text-violet-800 border border-violet-200',
    cardAccent: 'border-violet-200/90 dark:border-violet-500/30 hover:border-violet-300',
    bubble: 'rounded-2xl border border-violet-200/80 dark:border-violet-500/25 bg-violet-50/55 dark:bg-violet-500/10 px-4 py-3',
    avatar: 'bg-violet-100 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-500/30',
  },
  blue: {
    id: 'blue',
    label: 'Blu',
    swatch: 'bg-blue-500',
    pill: 'bg-blue-600/15 text-blue-900 dark:text-blue-300 border border-blue-600/35',
    badge: 'bg-blue-50 text-blue-800 border border-blue-200',
    cardAccent: 'border-blue-200/90 dark:border-blue-500/30 hover:border-blue-300',
    bubble: 'rounded-2xl border border-blue-200/80 dark:border-blue-500/25 bg-blue-50/55 dark:bg-blue-500/10 px-4 py-3',
    avatar: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30',
  },
  indigo: {
    id: 'indigo',
    label: 'Indaco',
    swatch: 'bg-indigo-500',
    pill: 'bg-indigo-500/15 text-indigo-900 dark:text-indigo-300 border border-indigo-500/35',
    badge: 'bg-indigo-50 text-indigo-800 border border-indigo-200',
    cardAccent: 'border-indigo-200/90 dark:border-indigo-500/30 hover:border-indigo-300',
    bubble: 'rounded-2xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/55 dark:bg-indigo-500/10 px-4 py-3',
    avatar: 'bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30',
  },
  rose: {
    id: 'rose',
    label: 'Rosa',
    swatch: 'bg-rose-500',
    pill: 'bg-rose-500/15 text-rose-900 dark:text-rose-300 border border-rose-500/35',
    badge: 'bg-rose-50 text-rose-800 border border-rose-200',
    cardAccent: 'border-rose-200/90 dark:border-rose-500/30 hover:border-rose-300',
    bubble: 'rounded-2xl border border-rose-200/80 dark:border-rose-500/25 bg-rose-50/55 dark:bg-rose-500/10 px-4 py-3',
    avatar: 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30',
  },
  teal: {
    id: 'teal',
    label: 'Ottanio',
    swatch: 'bg-teal-500',
    pill: 'bg-teal-500/15 text-teal-900 dark:text-teal-300 border border-teal-500/35',
    badge: 'bg-teal-50 text-teal-800 border border-teal-200',
    cardAccent: 'border-teal-200/90 dark:border-teal-500/30 hover:border-teal-300',
    bubble: 'rounded-2xl border border-teal-200/80 dark:border-teal-500/25 bg-teal-50/55 dark:bg-teal-500/10 px-4 py-3',
    avatar: 'bg-teal-100 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-500/30',
  },
  cyan: {
    id: 'cyan',
    label: 'Ciano',
    swatch: 'bg-cyan-500',
    pill: 'bg-cyan-500/15 text-cyan-900 dark:text-cyan-300 border border-cyan-500/35',
    badge: 'bg-cyan-50 text-cyan-800 border border-cyan-200',
    cardAccent: 'border-cyan-200/90 dark:border-cyan-500/30 hover:border-cyan-300',
    bubble: 'rounded-2xl border border-cyan-200/80 dark:border-cyan-500/25 bg-cyan-50/55 dark:bg-cyan-500/10 px-4 py-3',
    avatar: 'bg-cyan-100 dark:bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-500/30',
  },
  slate: {
    id: 'slate',
    label: 'Ardesia',
    swatch: 'bg-slate-500',
    pill: 'bg-slate-500/15 text-slate-900 dark:text-slate-300 border border-slate-500/30',
    badge: 'bg-slate-100 dark:bg-slate-500/15 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-500/30',
    cardAccent: 'border-slate-200/90 dark:border-slate-500/30 hover:border-slate-300',
    bubble: 'rounded-2xl border border-slate-200/80 dark:border-slate-500/25 bg-slate-50/70 dark:bg-slate-500/10 px-4 py-3',
    avatar: 'bg-slate-100 dark:bg-slate-500/15 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-500/30',
  },
  zinc: {
    id: 'zinc',
    label: 'Neutro',
    swatch: 'bg-zinc-500',
    pill: 'bg-[#F3F1EA] text-zinc-700',
    badge: 'bg-zinc-100 text-zinc-700 border border-zinc-200',
    cardAccent: 'border-zinc-200 hover:border-zinc-300',
    bubble: 'rounded-2xl border border-[#ECE9E2] bg-white px-4 py-3',
    avatar: 'bg-zinc-100 text-zinc-700 border border-zinc-200',
  },
};

export const PERSONA_COLOR_LIST: PersonaColorTheme[] = Object.values(THEMES);

export function getPersonaColorTheme(color?: string | null): PersonaColorTheme {
  const key = (color || 'zinc').trim().toLowerCase();
  return THEMES[key] || THEMES.zinc;
}

export function isValidAvatarUrl(raw?: string | null): boolean {
  const s = (raw || '').trim();
  if (!s) return false;
  if (s.startsWith('data:image/')) {
    return s.length > 80;
  }
  return s.startsWith('/') || s.startsWith('http://') || s.startsWith('https://') || s.startsWith('blob:');
}
