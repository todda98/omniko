/**
 * OmniLocal AI — Gestione temi (chiaro/scuro), palette colori e personalizzazione Home.
 * Tutte le preferenze restano in localStorage sul dispositivo corrente.
 */

const THEME_KEY = 'omnilocal_theme';
const ACCENT_KEY = 'omnilocal_accent';
const HOME_APPEARANCE_KEY = 'omnilocal_home_appearance_v1';
const DISPLAY_NAME_KEY = 'omnilocal_display_name';

export type Theme = 'light' | 'dark';
export type ThemeAccentId = 'forest' | 'ocean' | 'cosmos' | 'aurora' | 'amber' | 'graphite' | 'lavender';
export type HomeHeroMode = 'alpine' | 'sunset_lake' | 'starry_night' | 'cosmos' | 'linear_aurora' | 'custom_image' | 'none';
export type AtmosphericPresetId = 'light_forest' | 'dark_forest' | 'dark_ocean' | 'cosmos' | 'linear_aurora';

export interface ThemeAccentSpec {
  id: ThemeAccentId;
  label: string;
  swatch: string;
  mintSwatch: string;
}

export interface AtmosphericPresetSpec {
  id: AtmosphericPresetId;
  label: string;
  theme: Theme;
  accent: ThemeAccentId;
  heroMode: HomeHeroMode;
  swatchBg: string;
  swatchAccent: string;
}

export const THEME_ACCENTS: readonly ThemeAccentSpec[] = [
  { id: 'forest', label: 'Foresta', swatch: '#145e50', mintSwatch: '#dcece3' },
  { id: 'ocean', label: 'Oceano', swatch: '#1e40af', mintSwatch: '#dbeafe' },
  { id: 'cosmos', label: 'Cosmos', swatch: '#38bdf8', mintSwatch: '#0c1733' },
  { id: 'aurora', label: 'Linear Aurora', swatch: '#6366f1', mintSwatch: '#0A0A0C' },
  { id: 'amber', label: 'Ambra', swatch: '#8a3f0e', mintSwatch: '#f6e6cf' },
  { id: 'graphite', label: 'Grafite', swatch: '#27272a', mintSwatch: '#e8e6df' },
  { id: 'lavender', label: 'Lavanda', swatch: '#5b21b6', mintSwatch: '#ebe3fb' },
] as const;

export const ATMOSPHERIC_PRESETS: readonly AtmosphericPresetSpec[] = [
  { id: 'light_forest', label: 'Light Forest', theme: 'light', accent: 'forest', heroMode: 'alpine', swatchBg: '#fbfbf8', swatchAccent: '#145e50' },
  { id: 'dark_forest', label: 'Dark Forest', theme: 'dark', accent: 'forest', heroMode: 'alpine', swatchBg: '#111d1c', swatchAccent: '#87dfc4' },
  { id: 'dark_ocean', label: 'Dark Ocean', theme: 'dark', accent: 'ocean', heroMode: 'sunset_lake', swatchBg: '#0d1624', swatchAccent: '#7fb5ff' },
  { id: 'cosmos', label: 'Cosmos', theme: 'dark', accent: 'cosmos', heroMode: 'cosmos', swatchBg: '#070c1a', swatchAccent: '#38bdf8' },
  { id: 'linear_aurora', label: 'Linear Aurora', theme: 'dark', accent: 'aurora', heroMode: 'linear_aurora', swatchBg: '#0A0A0C', swatchAccent: '#818cf8' },
] as const;

export interface HomeAppearanceConfig {
  heroMode: HomeHeroMode;
  customImageDataUrl: string;
  greetingTitle: string;
  greetingSubtitle: string;
  showSuggestions: boolean;
}

export const DEFAULT_HOME_APPEARANCE: HomeAppearanceConfig = {
  heroMode: 'alpine',
  customImageDataUrl: '',
  greetingTitle: '',
  greetingSubtitle: '',
  showSuggestions: true,
};

function dispatchAppearanceChange(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('omnilocal-appearance-change', {
      detail: {
        theme: getTheme(),
        accent: getThemeAccent(),
        home: getHomeAppearance(),
        displayName: getDisplayName(),
      },
    }),
  );
}

export function getDisplayName(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return (localStorage.getItem(DISPLAY_NAME_KEY) || '').trim().slice(0, 60);
  } catch {
    return '';
  }
}

export function setDisplayName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trimStart().slice(0, 60);
  try {
    if (clean.trim()) {
      localStorage.setItem(DISPLAY_NAME_KEY, clean.trim());
    } else {
      localStorage.removeItem(DISPLAY_NAME_KEY);
    }
  } catch {
    /* ignore */
  }
  dispatchAppearanceChange();
  return clean.trim();
}

export function applyAtmosphericPreset(presetId: AtmosphericPresetId): void {
  const preset = ATMOSPHERIC_PRESETS.find(p => p.id === presetId);
  if (!preset) return;
  setTheme(preset.theme);
  setThemeAccent(preset.accent);
  setHomeAppearance({ heroMode: preset.heroMode });
}

export function getActiveAtmosphericPreset(theme: Theme, accent: ThemeAccentId): AtmosphericPresetId | null {
  const match = ATMOSPHERIC_PRESETS.find(p => p.theme === theme && p.accent === accent);
  return match ? match.id : null;
}

export function getTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    /* storage non disponibile */
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function syncDesktopTitlebar(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const api = (window as any).pywebview?.api;
  if (!api?.set_titlebar_theme) return;
  try {
    const cs = getComputedStyle(document.documentElement);
    const bg = (cs.getPropertyValue('--ol-bg') || '').trim() || (document.documentElement.classList.contains('dark') ? '#111d1c' : '#fbfbf8');
    const fg = (cs.getPropertyValue('--ol-text') || '').trim() || (document.documentElement.classList.contains('dark') ? '#eff7f1' : '#172f2d');
    const isDark = document.documentElement.classList.contains('dark');
    void api.set_titlebar_theme(bg, fg, isDark);
  } catch {
    /* ignore outside desktop wrapper */
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pywebviewready', () => {
    window.setTimeout(syncDesktopTitlebar, 60);
  });
}

export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  syncDesktopTitlebar();
}

export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore */
  }
  applyTheme(theme);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('omnilocal-theme-change', { detail: theme }));
  }
  dispatchAppearanceChange();
}

export function toggleTheme(): Theme {
  const next: Theme = getTheme() === 'dark' ? 'light' : 'dark';
  setTheme(next);
  return next;
}

export function isValidThemeAccent(val: unknown): val is ThemeAccentId {
  return THEME_ACCENTS.some(a => a.id === val);
}

export function getThemeAccent(): ThemeAccentId {
  if (typeof localStorage === 'undefined') return 'forest';
  try {
    const stored = localStorage.getItem(ACCENT_KEY);
    if (isValidThemeAccent(stored)) return stored;
  } catch {
    /* ignore */
  }
  return 'forest';
}

export function applyThemeAccent(accent: ThemeAccentId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-accent', accent);
  syncDesktopTitlebar();
}

export function setThemeAccent(accent: ThemeAccentId): void {
  const valid = isValidThemeAccent(accent) ? accent : 'forest';
  try {
    localStorage.setItem(ACCENT_KEY, valid);
  } catch {
    /* ignore */
  }
  applyThemeAccent(valid);
  dispatchAppearanceChange();
}

export function normalizeHomeAppearance(raw: unknown): HomeAppearanceConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_HOME_APPEARANCE };
  const obj = raw as Record<string, unknown>;
  const mode = obj.heroMode;
  const heroMode: HomeHeroMode =
    mode === 'alpine' ||
    mode === 'sunset_lake' ||
    mode === 'starry_night' ||
    mode === 'cosmos' ||
    mode === 'linear_aurora' ||
    mode === 'custom_image' ||
    mode === 'none'
      ? mode
      : 'alpine';
  const customImageDataUrl =
    typeof obj.customImageDataUrl === 'string' && obj.customImageDataUrl.startsWith('data:image/')
      ? obj.customImageDataUrl
      : '';
  return {
    heroMode: heroMode === 'custom_image' && !customImageDataUrl ? 'alpine' : heroMode,
    customImageDataUrl,
    greetingTitle: typeof obj.greetingTitle === 'string' ? obj.greetingTitle.slice(0, 80) : '',
    greetingSubtitle: typeof obj.greetingSubtitle === 'string' ? obj.greetingSubtitle.slice(0, 120) : '',
    showSuggestions: typeof obj.showSuggestions === 'boolean' ? obj.showSuggestions : true,
  };
}

export function getHomeAppearance(): HomeAppearanceConfig {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_HOME_APPEARANCE };
  try {
    const raw = localStorage.getItem(HOME_APPEARANCE_KEY);
    if (!raw) return { ...DEFAULT_HOME_APPEARANCE };
    return normalizeHomeAppearance(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_HOME_APPEARANCE };
  }
}

export function setHomeAppearance(patch: Partial<HomeAppearanceConfig>): HomeAppearanceConfig {
  const current = getHomeAppearance();
  const merged = normalizeHomeAppearance({ ...current, ...patch });
  try {
    localStorage.setItem(HOME_APPEARANCE_KEY, JSON.stringify(merged));
  } catch {
    /* quota superata: mantieni configurazione senza foto pesante */
  }
  dispatchAppearanceChange();
  return merged;
}

export function resetHomeAppearance(): HomeAppearanceConfig {
  try {
    localStorage.removeItem(HOME_APPEARANCE_KEY);
  } catch {
    /* ignore */
  }
  dispatchAppearanceChange();
  return { ...DEFAULT_HOME_APPEARANCE };
}

export function initTheme(): void {
  applyTheme(getTheme());
  applyThemeAccent(getThemeAccent());
}
