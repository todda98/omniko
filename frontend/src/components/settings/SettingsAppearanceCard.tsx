import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Moon, Palette, RotateCcw, Sparkles, Sun, Trash2, Upload, User } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import { imageFileToResizedDataUrl } from '../../lib/imageResize';
import lightForestThumb from '../../assets/light_forest_hero.jpg';
import darkForestThumb from '../../assets/dark_forest_hero.jpg';
import lightOceanThumb from '../../assets/light_ocean_hero.jpg';
import darkOceanThumb from '../../assets/dark_ocean_hero.jpg';
import cosmosThumb from '../../assets/cosmos_hero.jpg';
import cosmosLightThumb from '../../assets/cosmos_light_hero.jpg';
import auroraThumb from '../../assets/aurora_hero.jpg';
import auroraLightThumb from '../../assets/aurora_light_hero.jpg';

const PRESET_THUMBS: Record<string, { dark: string; light: string }> = {
  light_forest: { dark: lightForestThumb, light: lightForestThumb },
  dark_forest: { dark: darkForestThumb, light: darkForestThumb },
  dark_ocean: { dark: darkOceanThumb, light: lightOceanThumb },
  cosmos: { dark: cosmosThumb, light: cosmosLightThumb },
  linear_aurora: { dark: auroraThumb, light: auroraLightThumb },
};
import {
  applyAtmosphericPreset,
  ATMOSPHERIC_PRESETS,
  getActiveAtmosphericPreset,
  getDisplayName,
  getHomeAppearance,
  getTheme,
  getThemeAccent,
  resetHomeAppearance,
  setDisplayName,
  setHomeAppearance,
  setTheme,
  setThemeAccent,
  THEME_ACCENTS,
  type HomeAppearanceConfig,
  type HomeHeroMode,
  type ThemeAccentId,
} from '../../lib/theme';

const HERO_OPTIONS: Array<{ id: HomeHeroMode; labelIt: string; labelEn: string; descIt: string; descEn: string }> = [
  { id: 'alpine', labelIt: 'Creste alpine', labelEn: 'Alpine ridges', descIt: 'Illustrazione procedurale stile OmniLocal', descEn: 'Procedural OmniLocal ridge landscape' },
  { id: 'sunset_lake', labelIt: 'Tramonto sul lago', labelEn: 'Lake sunset', descIt: 'Orizzonte caldo riflesso sull’acqua', descEn: 'Warm horizon reflected on water' },
  { id: 'starry_night', labelIt: 'Notte stellata', labelEn: 'Starry night', descIt: 'Cielo notturno con aurora morbida', descEn: 'Night sky with soft aurora' },
  { id: 'cosmos', labelIt: 'Cosmos', labelEn: 'Cosmos', descIt: 'Blu notte, orbite minimal e glow ciano/indaco', descEn: 'Midnight blue, minimal orbits & cyan/indigo glow' },
  { id: 'linear_aurora', labelIt: 'Linear Aurora', labelEn: 'Linear Aurora', descIt: 'Nero ossidiana con linea aurora indaco', descEn: 'Obsidian #0A0A0C with indigo aurora line' },
  { id: 'custom_image', labelIt: 'Foto personale', labelEn: 'Custom photo', descIt: 'Immagine scelta dal tuo dispositivo', descEn: 'Image chosen from your device' },
  { id: 'none', labelIt: 'Solo testo', labelEn: 'Minimal', descIt: 'Home essenziale senza illustrazione', descEn: 'Clean text-only home' },
];

export function SettingsAppearanceCard() {
  const { lang, setLang, L } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dark, setDark] = useState(() => getTheme() === 'dark');
  const [accent, setAccent] = useState<ThemeAccentId>(() => getThemeAccent());
  const [home, setHome] = useState<HomeAppearanceConfig>(() => getHomeAppearance());
  const [displayName, setDisplayNameState] = useState<string>(() => getDisplayName());
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      setDark(getTheme() === 'dark');
      setAccent(getThemeAccent());
      setHome(getHomeAppearance());
      setDisplayNameState(getDisplayName());
    };
    window.addEventListener('omnilocal-theme-change', sync);
    window.addEventListener('omnilocal-appearance-change', sync);
    return () => {
      window.removeEventListener('omnilocal-theme-change', sync);
      window.removeEventListener('omnilocal-appearance-change', sync);
    };
  }, []);

  const handlePhotoUpload = async (file: File) => {
    setUploadErr(null);
    try {
      const resized = await imageFileToResizedDataUrl(file, 1280, 0.84);
      setHome(setHomeAppearance({ heroMode: 'custom_image', customImageDataUrl: resized.dataUrl }));
    } catch {
      setUploadErr(L('Impossibile elaborare l’immagine selezionata.', 'Could not process the selected image.'));
    }
  };

  const activePreset = getActiveAtmosphericPreset(dark ? 'dark' : 'light', accent);

  return (
    <div id="sec-aspetto" className="rounded-3xl border border-[#ECE9E2] bg-white p-5 space-y-5 shadow-[0_1px_2px_rgba(16,16,16,0.04)] scroll-mt-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE9E2] pb-3">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-[var(--ol-accent)]" />
          <h3 className="text-sm font-semibold text-zinc-900">
            {L('Aspetto, temi e pagina principale', 'Appearance, Themes & Home')}
          </h3>
        </div>
        <span className="text-[10px] font-mono text-zinc-500">
          {L('Salvato in locale su questo dispositivo', 'Saved locally on this device')}
        </span>
      </div>

      {/* Atmospheric Theme Presets */}
      <div className="rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-900 inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[var(--ol-accent)]" />
            {L('Temi atmosferici', 'Atmospheric themes')}
          </span>
          <span className="text-[11px] text-zinc-500">
            {L('Applica palette + banner Home insieme', 'Applies palette + Home banner together')}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {ATMOSPHERIC_PRESETS.map(p => {
            const active = activePreset === p.id;
            const thumb = PRESET_THUMBS[p.id]?.[p.theme] || PRESET_THUMBS[p.id]?.dark;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applyAtmosphericPreset(p.id)}
                className={`p-2 rounded-xl border text-left cursor-pointer transition-all ${
                  active
                    ? 'ol-nav-active border-[var(--ol-accent)] shadow-2xs'
                    : 'bg-white border-[#ECE9E2] text-zinc-800 hover:bg-[#F3F1EA]'
                }`}
              >
                <div
                  className="h-9 w-full rounded-lg border border-black/15 mb-1.5 overflow-hidden"
                  style={{ backgroundColor: p.swatchBg }}
                >
                  {thumb && (
                    <img
                      src={thumb}
                      alt={p.label}
                      className="h-full w-full object-cover"
                      draggable={false}
                    />
                  )}
                </div>
                <div className="text-xs font-semibold truncate">{p.label}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 1: Light/Dark + Language */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-3.5 space-y-2">
          <div className="text-xs font-semibold text-zinc-900">{L('Modalità tema', 'Theme mode')}</div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setTheme('light');
                setDark(false);
              }}
              className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                !dark ? 'ol-btn-primary border-transparent' : 'bg-white text-zinc-700 border-[#ECE9E2]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" /> {L('Chiaro', 'Light')}
            </button>
            <button
              type="button"
              onClick={() => {
                setTheme('dark');
                setDark(true);
              }}
              className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                dark ? 'ol-btn-primary border-transparent' : 'bg-white text-zinc-700 border-[#ECE9E2]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" /> {L('Scuro', 'Dark')}
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-3.5 space-y-2">
          <div className="text-xs font-semibold text-zinc-900">{L('Lingua interfaccia', 'Interface language')}</div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`flex-1 min-h-[44px] inline-flex items-center justify-center rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                lang === 'en' ? 'ol-btn-primary border-transparent' : 'bg-white text-zinc-700 border-[#ECE9E2]'
              }`}
            >
              English (EN)
            </button>
            <button
              type="button"
              onClick={() => setLang('it')}
              className={`flex-1 min-h-[44px] inline-flex items-center justify-center rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                lang === 'it' ? 'ol-btn-primary border-transparent' : 'bg-white text-zinc-700 border-[#ECE9E2]'
              }`}
            >
              Italiano (IT)
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Color Palette */}
      <div className="rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-900">{L('Palette colori', 'Color palette')}</span>
          <span className="text-[11px] text-zinc-500">
            {L('Si adatta sia al tema chiaro sia allo scuro', 'Adapts to both light and dark modes')}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {THEME_ACCENTS.map(item => {
            const active = accent === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setThemeAccent(item.id);
                  setAccent(item.id);
                }}
                className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-all ${
                  active
                    ? 'ol-nav-active border-[var(--ol-accent)] shadow-2xs'
                    : 'bg-white border-[#ECE9E2] text-zinc-800 hover:bg-[#F3F1EA]'
                }`}
              >
                <span
                  className="h-3.5 w-3.5 rounded-full shrink-0 border border-black/15"
                  style={{ background: `linear-gradient(135deg, ${item.swatch} 55%, ${item.mintSwatch} 55%)` }}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 3: Display name & Home banner */}
      <div className="rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-[var(--ol-accent)]" />
            <span className="text-xs font-semibold text-zinc-900">
              {L('Sfondo pagina principale (Home)', 'Home banner & greeting')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#F3F1EA] border border-[#ECE9E2] text-xs font-medium text-zinc-800 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{L('Carica foto personale', 'Upload photo')}</span>
            </button>
            {home.customImageDataUrl && (
              <button
                type="button"
                onClick={() => setHome(setHomeAppearance({ customImageDataUrl: '', heroMode: 'alpine' }))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-red-50 border border-[#ECE9E2] text-xs font-medium text-red-700 cursor-pointer"
                title={L('Rimuovi foto personalizzata', 'Remove custom photo')}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{L('Rimuovi', 'Remove')}</span>
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handlePhotoUpload(f);
              }}
            />
          </div>
        </div>

        {uploadErr && <p className="text-xs text-red-600">{uploadErr}</p>}

        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {HERO_OPTIONS.map(opt => {
            const disabled = opt.id === 'custom_image' && !home.customImageDataUrl;
            const active = home.heroMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                onClick={() => setHome(setHomeAppearance({ heroMode: opt.id }))}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  active
                    ? 'ol-nav-active border-[var(--ol-accent)]'
                    : 'bg-white border-[#ECE9E2] text-zinc-800 hover:bg-[#F3F1EA]'
                }`}
              >
                <div className="text-xs font-semibold truncate">{L(opt.labelIt, opt.labelEn)}</div>
                <div className="text-[10.5px] opacity-80 leading-snug mt-0.5">{L(opt.descIt, opt.descEn)}</div>
              </button>
            );
          })}
        </div>

        {home.customImageDataUrl && (
          <div className="rounded-xl overflow-hidden border border-[#ECE9E2] bg-white p-2 flex items-center gap-3">
            <img
              src={home.customImageDataUrl}
              alt={L('Anteprima foto home', 'Home photo preview')}
              className="h-14 w-28 object-cover rounded-lg shrink-0"
            />
            <div className="text-xs text-zinc-600">
              {L(
                'Foto caricata solo in locale (ridimensionata automaticamente nel browser, nessun invio a server esterni).',
                'Stored locally only (resized in browser, never uploaded to any server).',
              )}
            </div>
          </div>
        )}

        {/* Display name, greeting title & subtitle */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[#ECE9E2]">
          <label className="space-y-1 text-xs">
            <span className="font-medium text-zinc-700 inline-flex items-center gap-1">
              <User className="h-3 w-3" /> {L('Nome visualizzato (display_name)', 'Display name (display_name)')}
            </span>
            <input
              type="text"
              value={displayName}
              onChange={e => setDisplayNameState(setDisplayName(e.target.value))}
              placeholder={L('es. Matteo', 'e.g. Matteo')}
              className="w-full rounded-xl bg-white border border-[#ECE9E2] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-zinc-700">{L('Titolo personalizzato (opzionale)', 'Custom title override (optional)')}</span>
            <input
              type="text"
              value={home.greetingTitle}
              onChange={e => setHome(setHomeAppearance({ greetingTitle: e.target.value }))}
              placeholder={L('es. Buon lavoro.', 'e.g. Good morning.')}
              className="w-full rounded-xl bg-white border border-[#ECE9E2] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-zinc-700">{L('Sottotitolo (opzionale)', 'Subtitle (optional)')}</span>
            <input
              type="text"
              value={home.greetingSubtitle}
              onChange={e => setHome(setHomeAppearance({ greetingSubtitle: e.target.value }))}
              placeholder={L('es. Da dove iniziamo oggi?', 'e.g. Where shall we start today?')}
              className="w-full rounded-xl bg-white border border-[#ECE9E2] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
            <input
              type="checkbox"
              checked={home.showSuggestions}
              onChange={e => setHome(setHomeAppearance({ showSuggestions: e.target.checked }))}
              className="h-4 w-4 accent-[var(--ol-primary)] rounded cursor-pointer"
            />
            <span>{L('Mostra suggerimenti rapidi nella chat vuota', 'Show quick suggestions on empty Home')}</span>
          </label>
          <button
            type="button"
            onClick={() => {
              setThemeAccent('forest');
              setAccent('forest');
              setHome(resetHomeAppearance());
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{L('Ripristina aspetto predefinito', 'Reset default appearance')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
