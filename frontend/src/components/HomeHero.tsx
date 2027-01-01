import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Moon, Palette, RotateCcw, SlidersHorizontal, Sun, Upload, X } from 'lucide-react';
import lightForestHeroImg from '../assets/light_forest_hero.jpg';
import darkForestHeroImg from '../assets/dark_forest_hero.jpg';
import lightOceanHeroImg from '../assets/light_ocean_hero.jpg';
import darkOceanHeroImg from '../assets/dark_ocean_hero.jpg';
import cosmosHeroImg from '../assets/cosmos_hero.jpg';
import cosmosLightHeroImg from '../assets/cosmos_light_hero.jpg';
import auroraHeroImg from '../assets/aurora_hero.jpg';
import auroraLightHeroImg from '../assets/aurora_light_hero.jpg';
import { useI18n } from '../lib/i18n';
import { imageFileToResizedDataUrl } from '../lib/imageResize';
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
  type Theme,
  type ThemeAccentId,
} from '../lib/theme';

interface HomeHeroProps {
  onOpenAppearanceSettings?: () => void;
  onConfigChange?: (cfg: HomeAppearanceConfig) => void;
}

const HERO_PRESETS: Array<{ id: HomeHeroMode; labelIt: string; labelEn: string }> = [
  { id: 'alpine', labelIt: 'Creste alpine', labelEn: 'Alpine ridges' },
  { id: 'sunset_lake', labelIt: 'Tramonto lago', labelEn: 'Lake sunset' },
  { id: 'starry_night', labelIt: 'Notte stellata', labelEn: 'Starry night' },
  { id: 'cosmos', labelIt: 'Cosmos', labelEn: 'Cosmos' },
  { id: 'linear_aurora', labelIt: 'Linear Aurora', labelEn: 'Linear Aurora' },
  { id: 'custom_image', labelIt: 'Foto personale', labelEn: 'Custom photo' },
  { id: 'none', labelIt: 'Solo testo', labelEn: 'Minimal' },
];

function drawProceduralHero(
  cv: HTMLCanvasElement,
  mode: HomeHeroMode,
  night: boolean,
  accent: ThemeAccentId,
) {
  const cssW = Math.max(320, cv.clientWidth || 800);
  const cssH = Math.max(120, cv.clientHeight || 190);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(cssW * dpr);
  cv.height = Math.round(cssH * dpr);
  const W = cv.width;
  const H = cv.height;
  const c = cv.getContext('2d');
  if (!c) return;

  let n = mode === 'sunset_lake' ? 7 : mode === 'starry_night' ? 19 : mode === 'cosmos' ? 42 : mode === 'linear_aurora' ? 73 : 1;
  const rnd = () => ((n = (n * 16807) % 2147483647) / 2147483647);

  if (mode === 'cosmos') {
    const bg = c.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, night ? '#050914' : '#dbeafe');
    bg.addColorStop(0.5, night ? '#0b1631' : '#eff6ff');
    bg.addColorStop(1, night ? '#091228' : '#e0e7ff');
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    // Nebulosa ciano/indaco
    const nebCyan = c.createRadialGradient(W * 0.36, H * 0.42, H * 0.05, W * 0.36, H * 0.42, W * 0.32);
    nebCyan.addColorStop(0, night ? 'rgba(56,189,248,0.28)' : 'rgba(56,189,248,0.24)');
    nebCyan.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = nebCyan;
    c.fillRect(0, 0, W, H);

    const nebIndigo = c.createRadialGradient(W * 0.68, H * 0.46, H * 0.04, W * 0.68, H * 0.46, W * 0.3);
    nebIndigo.addColorStop(0, night ? 'rgba(99,102,241,0.34)' : 'rgba(99,102,241,0.22)');
    nebIndigo.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = nebIndigo;
    c.fillRect(0, 0, W, H);

    // Campo stellare minimal
    for (let i = 0; i < 160; i++) {
      const sx = rnd() * W;
      const sy = rnd() * H * 0.92;
      const big = rnd() > 0.92;
      const r = (big ? 1.8 + rnd() * 0.9 : 0.45 + rnd() * 0.9) * dpr;
      c.fillStyle = big
        ? (night ? `rgba(165,243,252,${(0.6 + rnd() * 0.35).toFixed(2)})` : `rgba(56,189,248,${(0.45 + rnd() * 0.3).toFixed(2)})`)
        : (night ? `rgba(226,232,240,${(0.22 + rnd() * 0.55).toFixed(2)})` : `rgba(79,70,229,${(0.18 + rnd() * 0.25).toFixed(2)})`);
      c.beginPath();
      c.arc(sx, sy, r, 0, Math.PI * 2);
      c.fill();
    }

    // Orbite minimal inclinate
    const cx = W * 0.5;
    const cy = H * 0.52;
    const rxOuter = Math.min(W * 0.36, H * 2.15);
    const ryOuter = Math.min(H * 0.28, rxOuter * 0.28);

    c.save();
    c.translate(cx, cy);
    c.rotate(-0.19);
    c.strokeStyle = night ? 'rgba(103,232,249,0.34)' : 'rgba(2,132,199,0.35)';
    c.lineWidth = 1.25 * dpr;
    c.beginPath();
    c.ellipse(0, 0, rxOuter, ryOuter, 0, 0, Math.PI * 2);
    c.stroke();

    c.strokeStyle = night ? 'rgba(129,140,248,0.28)' : 'rgba(79,70,229,0.28)';
    c.setLineDash([4 * dpr, 6 * dpr]);
    c.beginPath();
    c.ellipse(0, 0, rxOuter * 0.68, ryOuter * 0.72, 0, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);

    // Pianeta/nucleo centrale con alone morbido
    const planetR = Math.max(18 * dpr, Math.min(H * 0.21, 38 * dpr));
    const glow = c.createRadialGradient(0, 0, planetR * 0.3, 0, 0, planetR * 2.6);
    glow.addColorStop(0, night ? 'rgba(56,189,248,0.38)' : 'rgba(56,189,248,0.32)');
    glow.addColorStop(0.55, night ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.12)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = glow;
    c.beginPath();
    c.arc(0, 0, planetR * 2.6, 0, Math.PI * 2);
    c.fill();

    const sphere = c.createRadialGradient(-planetR * 0.35, -planetR * 0.3, planetR * 0.1, 0, 0, planetR);
    sphere.addColorStop(0, night ? '#67e8f9' : '#38bdf8');
    sphere.addColorStop(0.45, night ? '#312e81' : '#4f46e5');
    sphere.addColorStop(1, night ? '#090d1f' : '#1e1b4b');
    c.fillStyle = sphere;
    c.beginPath();
    c.arc(0, 0, planetR, 0, Math.PI * 2);
    c.fill();

    // Satellite luminoso sull'orbita esterna
    const ang = -0.58;
    const sx = Math.cos(ang) * rxOuter;
    const sy = Math.sin(ang) * ryOuter;
    const satGlow = c.createRadialGradient(sx, sy, 0, sx, sy, 12 * dpr);
    satGlow.addColorStop(0, 'rgba(103,232,249,0.95)');
    satGlow.addColorStop(1, 'rgba(56,189,248,0)');
    c.fillStyle = satGlow;
    c.beginPath();
    c.arc(sx, sy, 12 * dpr, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#e0f2fe';
    c.beginPath();
    c.arc(sx, sy, 3.2 * dpr, 0, Math.PI * 2);
    c.fill();
    c.restore();
    return;
  }

  if (mode === 'linear_aurora') {
    c.fillStyle = night ? '#0A0A0C' : '#f8f8fb';
    c.fillRect(0, 0, W, H);

    // Subtle hairline perspective dot grid
    c.fillStyle = night ? 'rgba(255,255,255,0.065)' : 'rgba(24,24,27,0.075)';
    const stepX = Math.max(24, Math.round(W / 28));
    const stepY = Math.max(18, Math.round(H / 9));
    for (let x = stepX * 0.5; x < W; x += stepX) {
      for (let y = stepY * 0.5; y < H * 0.9; y += stepY) {
        c.fillRect(x, y, 1.3 * dpr, 1.3 * dpr);
      }
    }

    // Soft top-center indigo glow
    const topGlow = c.createRadialGradient(W * 0.5, H * 0.42, H * 0.05, W * 0.5, H * 0.48, W * 0.42);
    topGlow.addColorStop(0, night ? 'rgba(99,102,241,0.28)' : 'rgba(99,102,241,0.16)');
    topGlow.addColorStop(0.55, night ? 'rgba(129,140,248,0.10)' : 'rgba(129,140,248,0.06)');
    topGlow.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = topGlow;
    c.fillRect(0, 0, W, H);

    // Linear Aurora flowing ribbon (multi-pass halo + crisp indigo core line)
    const traceWave = (offsetY: number) => {
      c.beginPath();
      for (let x = 0; x <= W; x += 4) {
        const t = x / W;
        const env = Math.sin(t * Math.PI);
        const y = H * 0.54 + offsetY + Math.sin(t * Math.PI * 2.1 - 0.35) * H * 0.14 * env - Math.cos(t * Math.PI * 1.1) * H * 0.04;
        if (x === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
    };

    const haloGrad = c.createLinearGradient(0, 0, W, 0);
    haloGrad.addColorStop(0, 'rgba(99,102,241,0)');
    haloGrad.addColorStop(0.25, night ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.16)');
    haloGrad.addColorStop(0.5, night ? 'rgba(129,140,248,0.42)' : 'rgba(99,102,241,0.28)');
    haloGrad.addColorStop(0.75, night ? 'rgba(99,102,241,0.2)' : 'rgba(99,102,241,0.14)');
    haloGrad.addColorStop(1, 'rgba(99,102,241,0)');

    c.lineCap = 'round';
    c.strokeStyle = haloGrad;
    c.lineWidth = 26 * dpr;
    traceWave(0);
    c.stroke();

    c.strokeStyle = haloGrad;
    c.lineWidth = 9 * dpr;
    traceWave(-2 * dpr);
    c.stroke();

    const coreGrad = c.createLinearGradient(0, 0, W, 0);
    coreGrad.addColorStop(0, 'rgba(165,180,252,0)');
    coreGrad.addColorStop(0.22, night ? 'rgba(129,140,248,0.75)' : 'rgba(79,70,229,0.55)');
    coreGrad.addColorStop(0.5, night ? 'rgba(224,231,255,0.98)' : 'rgba(79,70,229,0.95)');
    coreGrad.addColorStop(0.78, night ? 'rgba(129,140,248,0.72)' : 'rgba(79,70,229,0.5)');
    coreGrad.addColorStop(1, 'rgba(165,180,252,0)');

    c.strokeStyle = coreGrad;
    c.lineWidth = 1.9 * dpr;
    traceWave(0);
    c.stroke();

    // Secondary hairline horizon line
    const lineGrad = c.createLinearGradient(W * 0.08, 0, W * 0.92, 0);
    lineGrad.addColorStop(0, 'rgba(255,255,255,0)');
    lineGrad.addColorStop(0.5, night ? 'rgba(255,255,255,0.14)' : 'rgba(24,24,27,0.12)');
    lineGrad.addColorStop(1, 'rgba(255,255,255,0)');
    c.strokeStyle = lineGrad;
    c.lineWidth = 1 * dpr;
    c.beginPath();
    c.moveTo(W * 0.08, H * 0.8);
    c.lineTo(W * 0.92, H * 0.8);
    c.stroke();
    return;
  }

  if (mode === 'starry_night') {
    const grad = c.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, night ? '#0c1522' : '#1b2c3d');
    grad.addColorStop(0.65, night ? '#17363a' : '#2f5a57');
    grad.addColorStop(1, night ? '#111d1c' : '#5f8b7d');
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);

    const aur = c.createRadialGradient(W * 0.52, H * 0.32, H * 0.1, W * 0.52, H * 0.4, W * 0.42);
    aur.addColorStop(0, accent === 'lavender' ? 'rgba(196,181,253,0.38)' : 'rgba(135,223,196,0.34)');
    aur.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = aur;
    c.fillRect(0, 0, W, H);

    for (let i = 0; i < 140; i++) {
      const sx = rnd() * W;
      const sy = rnd() * H * 0.55;
      const r = (rnd() * 1.5 + 0.5) * dpr;
      c.fillStyle = `rgba(255,255,245,${(0.35 + rnd() * 0.6).toFixed(2)})`;
      c.beginPath();
      c.arc(sx, sy, r, 0, Math.PI * 2);
      c.fill();
    }

    const layers = ['#223845', '#172b33', '#0e1d22'];
    layers.forEach((col, l) => {
      c.fillStyle = col;
      let y = 0;
      for (let x = 0; x < W; x++) {
        y = y * 0.94 + rnd() * 4 - 2;
        const h = H * (0.52 + l * 0.12) + H * 0.09 * Math.sin((x / W) * 10 + l * 2.1) + H * 0.03 * Math.sin((x / W) * 30 + l) + y;
        c.fillRect(x, h, 1.5, H - h);
      }
    });
    return;
  }

  if (mode === 'sunset_lake') {
    const horizon = Math.round(H * 0.7);
    const grad = c.createLinearGradient(0, 0, 0, horizon);
    grad.addColorStop(0, night ? '#121b24' : '#fbfbf8');
    grad.addColorStop(0.55, night ? '#2e3c4e' : '#f4d9be');
    grad.addColorStop(1, night ? '#4c4749' : '#e8b387');
    c.fillStyle = grad;
    c.fillRect(0, 0, W, horizon);

    const sunR = Math.min(W, H) * 0.16;
    c.fillStyle = night ? '#d99866' : '#eead71';
    c.beginPath();
    c.arc(W * 0.5, horizon * 0.78, sunR, 0, Math.PI * 2);
    c.fill();

    const mtns = night ? ['#2d414b', '#1d2f36'] : ['#8ca4a8', '#527074'];
    mtns.forEach((col, l) => {
      c.fillStyle = col;
      let y = 0;
      for (let x = 0; x < W; x++) {
        y = y * 0.95 + rnd() * 3.5 - 1.75;
        const h = horizon * (0.64 + l * 0.13) + horizon * 0.12 * Math.sin((x / W) * 9 + l * 1.9) + y;
        c.fillRect(x, h, 1.5, horizon - h);
      }
    });

    const water = c.createLinearGradient(0, horizon - 4, 0, H);
    water.addColorStop(0, night ? '#263940' : '#c9d7d4');
    water.addColorStop(1, night ? '#111d1c' : '#85a6a1');
    c.fillStyle = water;
    c.fillRect(0, horizon - 4, W, H - horizon + 4);

    c.fillStyle = night ? 'rgba(217,152,102,0.28)' : 'rgba(255,222,179,0.5)';
    for (let r = 0; r < 14; r++) {
      const ry = horizon + (r + 0.5) * ((H - horizon) / 14);
      const rw = Math.max(24, sunR * 2.1 - r * (sunR * 0.11) + rnd() * 18);
      c.fillRect(W * 0.5 - rw / 2, ry, rw, 2 * dpr);
    }
    return;
  }

  // Default 'alpine' — proporzionato a qualunque larghezza (desktop e mobile senza ovalizzazione del sole)
  const gradient = c.createLinearGradient(0, 0, 0, H * 0.92);
  gradient.addColorStop(0, night ? '#111d1c' : '#fbfbf8');
  gradient.addColorStop(1, night ? '#38534a' : '#f3e4ca');
  c.fillStyle = gradient;
  c.fillRect(0, 0, W, H);

  const sunR = Math.min(W, H) * 0.165;
  c.fillStyle = '#e6a56d';
  c.beginPath();
  c.arc(W * 0.58, H * 0.31, sunR, 0, Math.PI * 2);
  c.fill();

  const ridgePalettes: Record<ThemeAccentId, string[]> = {
    forest: ['#b1c8b9', '#87ac9c', '#558b7e', '#31665d', '#17463f'],
    ocean: ['#b5c9dc', '#89a8c8', '#557ea8', '#2e5782', '#173759'],
    cosmos: ['#93c5fd', '#60a5fa', '#3b82f6', '#3730a3', '#1e1b4b'],
    aurora: ['#c7d2fe', '#818cf8', '#6366f1', '#312e81', '#18181b'],
    amber: ['#d6c2ac', '#bc9c7c', '#987250', '#6d4b30', '#472e1b'],
    graphite: ['#c9cbc8', '#9fa3a0', '#737875', '#4b504e', '#282c2b'],
    lavender: ['#cbc1dd', '#a696c4', '#7a68a1', '#51417a', '#312452'],
  };
  const colors = ridgePalettes[accent] || ridgePalettes.forest;

  colors.forEach((color, l) => {
    c.fillStyle = color;
    let y = 0;
    for (let x = 0; x < W; x++) {
      y = y * 0.94 + (rnd() * 6 - 3) * (H / 440);
      const nx = (x / W) * 1600;
      let h = (144 + l * 54 + 54 * Math.sin(nx / 141 + l * 2 + 1) + 18 * Math.sin(nx / 48 + l)) * (H / 440) + y;
      if (l > 1) h += 60 * Math.cos((nx - 800) / 330) * (H / 440);
      c.fillRect(x, h, 1.5, H - h);
      if (l >= 2 && rnd() < 0.18) {
        const a = (rnd() ** 2 * 18 * (l - 1) + 5) * (H / 440);
        c.beginPath();
        c.moveTo(x, h - a);
        c.lineTo(x - a * 0.22, h + 5);
        c.lineTo(x + a * 0.22, h + 5);
        c.fill();
      }
    }
  });

  // Uccelli in volo + grana carta sottile
  c.strokeStyle = night ? '#ebecdd' : '#244f47';
  c.lineWidth = Math.max(1.5, 1.8 * dpr);
  for (const [bxRatio, byRatio] of [
    [0.405, 0.195],
    [0.427, 0.15],
    [0.443, 0.22],
  ]) {
    const bx = W * bxRatio;
    const by = H * byRatio;
    const s = Math.max(0.7, H / 380);
    c.beginPath();
    c.moveTo(bx, by);
    c.quadraticCurveTo(bx + 9 * s, by, bx + 12 * s, by + 7 * s);
    c.quadraticCurveTo(bx + 16 * s, by, bx + 26 * s, by - 3 * s);
    c.stroke();
  }
  const grains = Math.min(20000, Math.round((W * H) / 28));
  for (let j = 0; j < grains; j++) {
    c.fillStyle = rnd() < 0.5 ? '#ffffff1f' : '#16372f12';
    c.fillRect(rnd() * W, rnd() * H, 1.5, 1.5);
  }
}

export function HomeHero({ onOpenAppearanceSettings, onConfigChange }: HomeHeroProps) {
  const { lang } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [theme, setThemeState] = useState<Theme>(() => getTheme());
  const [accent, setAccentState] = useState<ThemeAccentId>(() => getThemeAccent());
  const [home, setHomeState] = useState<HomeAppearanceConfig>(() => getHomeAppearance());
  const [displayName, setDisplayNameState] = useState<string>(() => getDisplayName());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      setThemeState(getTheme());
      setAccentState(getThemeAccent());
      setDisplayNameState(getDisplayName());
      const next = getHomeAppearance();
      setHomeState(next);
      onConfigChange?.(next);
    };
    window.addEventListener('omnilocal-appearance-change', sync);
    window.addEventListener('omnilocal-theme-change', sync);
    return () => {
      window.removeEventListener('omnilocal-appearance-change', sync);
      window.removeEventListener('omnilocal-theme-change', sync);
    };
  }, [onConfigChange]);

  useEffect(() => {
    // All built-in presets now render bespoke high-resolution Light & Dark artwork.
    return;
  }, [home.heroMode, theme, accent]);

  void drawProceduralHero;
  void canvasRef;

  const resolveHeroArtwork = (): { src: string; alt: string; pos: string; filterClass: string } | null => {
    const isDark = theme === 'dark';
    if (home.heroMode === 'alpine') {
      return isDark
        ? { src: darkForestHeroImg, alt: lang === 'en' ? 'Dark Forest misty mountain ridges' : 'Creste alpine nella nebbia notturna', pos: 'object-[50%_74%]', filterClass: 'brightness-[1.06] contrast-[1.04]' }
        : { src: lightForestHeroImg, alt: lang === 'en' ? 'Light Forest misty alpine ridges' : 'Creste alpine ad acquerello chiaro', pos: 'object-[50%_68%]', filterClass: '' };
    }
    if (home.heroMode === 'sunset_lake') {
      return isDark
        ? { src: darkOceanHeroImg, alt: lang === 'en' ? 'Dark Ocean nocturnal horizon' : 'Orizzonte marino notturno', pos: 'object-[50%_58%]', filterClass: 'brightness-[1.1] contrast-[1.05]' }
        : { src: lightOceanHeroImg, alt: lang === 'en' ? 'Light Ocean calm horizon' : 'Orizzonte marino chiaro', pos: 'object-[50%_54%]', filterClass: '' };
    }
    if (home.heroMode === 'cosmos' || home.heroMode === 'starry_night') {
      return isDark
        ? { src: cosmosHeroImg, alt: lang === 'en' ? 'Cosmos atmospheric horizon artwork' : 'Artwork orizzonte cosmico', pos: 'object-[50%_72%]', filterClass: 'brightness-[1.14] contrast-[1.06]' }
        : { src: cosmosLightHeroImg, alt: lang === 'en' ? 'Light Cosmos atmospheric horizon artwork' : 'Artwork orizzonte cosmico chiaro', pos: 'object-[50%_56%]', filterClass: 'contrast-[1.06]' };
    }
    if (home.heroMode === 'linear_aurora') {
      return isDark
        ? { src: auroraHeroImg, alt: lang === 'en' ? 'Linear Aurora obsidian glass ribbon artwork' : 'Artwork nastro aurora ossidiana', pos: 'object-center', filterClass: 'brightness-[1.1] saturate-[1.16]' }
        : { src: auroraLightHeroImg, alt: lang === 'en' ? 'Linear Aurora porcelain crystal ribbon artwork' : 'Artwork nastro aurora porcellana', pos: 'object-center', filterClass: '' };
    }
    return null;
  };
  const activeArt = resolveHeroArtwork();

  const handleUploadPhoto = async (file: File) => {
    setUploadError(null);
    try {
      const resized = await imageFileToResizedDataUrl(file, 1280, 0.84);
      const updated = setHomeAppearance({
        heroMode: 'custom_image',
        customImageDataUrl: resized.dataUrl,
      });
      setHomeState(updated);
    } catch {
      setUploadError(lang === 'en' ? 'Could not read image.' : 'Impossibile leggere questa immagine.');
    }
  };

  const trimmedName = displayName.trim();
  const defaultGreeting = trimmedName
    ? lang === 'en'
      ? `Good morning, ${trimmedName}.`
      : `Buongiorno, ${trimmedName}.`
    : lang === 'en'
      ? 'Good morning.'
      : 'Buongiorno.';
  const defaultSub = lang === 'en' ? 'Where shall we start today?' : 'Da dove iniziamo oggi?';
  const activePreset = getActiveAtmosphericPreset(theme, accent);

  return (
    <div className="w-full space-y-2 relative">
      {/* Barra discreta per personalizzare tema, colori e foto direttamente dalla Home */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setDrawerOpen(v => !v)}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#ECE9E2] bg-white hover:bg-[#F3F1EA] px-3 py-1.5 text-[11px] font-medium text-zinc-700 hover:text-zinc-900 transition-colors cursor-pointer"
          aria-expanded={drawerOpen}
          title={lang === 'en' ? 'Customize home theme & photo' : 'Personalizza sfondo, colori e tema'}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{lang === 'en' ? 'Customize' : 'Personalizza'}</span>
        </button>
      </div>

      {/* Pannello rapido personalizzazione Home */}
      {drawerOpen && (
        <div className="rounded-2xl border border-[#ECE9E2] bg-white p-4 shadow-lg space-y-3.5 text-left">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
              <Palette className="h-4 w-4 text-[var(--ol-accent)]" aria-hidden="true" />
              <span>{lang === 'en' ? 'Home & Theme' : 'Personalizza Home e Tema'}</span>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="p-1 rounded-full text-zinc-500 hover:bg-[#F3F1EA] cursor-pointer"
              aria-label={lang === 'en' ? 'Close customization' : 'Chiudi personalizzazione'}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Temi atmosferici rapidi + nome visualizzato */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-500">
                {lang === 'en' ? 'Display name' : 'Nome visualizzato'}
              </span>
              <input
                type="text"
                value={displayName}
                onChange={e => setDisplayNameState(setDisplayName(e.target.value))}
                placeholder={lang === 'en' ? 'e.g. Matteo' : 'es. Matteo'}
                className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
              />
            </div>
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-500">
                {lang === 'en' ? 'Atmospheric themes' : 'Temi atmosferici'}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ATMOSPHERIC_PRESETS.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyAtmosphericPreset(p.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[11px] font-medium cursor-pointer transition-colors ${
                      activePreset === p.id
                        ? 'ol-nav-active border-[var(--ol-accent)]'
                        : 'bg-[#FBFAF7] border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full shrink-0 border border-black/15"
                      style={{ background: `linear-gradient(135deg, ${p.swatchBg} 52%, ${p.swatchAccent} 52%)` }}
                      aria-hidden="true"
                    />
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Tema Chiaro / Scuro */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-500">
                {lang === 'en' ? 'Appearance' : 'Tema'}
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                    theme === 'light' ? 'ol-btn-primary border-transparent' : 'bg-[#FBFAF7] text-zinc-700 border-[#ECE9E2]'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" /> {lang === 'en' ? 'Light' : 'Chiaro'}
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                    theme === 'dark' ? 'ol-btn-primary border-transparent' : 'bg-[#FBFAF7] text-zinc-700 border-[#ECE9E2]'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" /> {lang === 'en' ? 'Dark' : 'Scuro'}
                </button>
              </div>
            </div>

            {/* Palette colori */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-500">
                {lang === 'en' ? 'Color palette' : 'Palette colori'}
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {THEME_ACCENTS.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setThemeAccent(item.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[11px] font-medium cursor-pointer transition-all ${
                      accent === item.id
                        ? 'ol-nav-active border-[var(--ol-accent)]'
                        : 'bg-[#FBFAF7] border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full shrink-0 border border-black/15"
                      style={{ backgroundColor: item.swatch }}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Sfondo / Foto alpina */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-zinc-500">
              {lang === 'en' ? 'Hero illustration / photo' : 'Illustrazione o foto principale'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {HERO_PRESETS.filter(p => p.id !== 'custom_image' || Boolean(home.customImageDataUrl)).map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setHomeAppearance({ heroMode: preset.id })}
                  className={`px-2.5 py-1.5 rounded-full border text-[11px] font-medium cursor-pointer transition-colors ${
                    home.heroMode === preset.id
                      ? 'ol-nav-active border-[var(--ol-accent)]'
                      : 'bg-[#FBFAF7] border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
                  }`}
                >
                  {lang === 'en' ? preset.labelEn : preset.labelIt}
                </button>
              ))}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] text-[11px] font-medium text-zinc-800 cursor-pointer"
              >
                <Upload className="h-3 w-3" />
                <span>{lang === 'en' ? 'Choose photo' : 'Carica foto...'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleUploadPhoto(file);
                }}
              />
            </div>
            {uploadError && <p className="text-[11px] text-red-600">{uploadError}</p>}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#ECE9E2]">
            <button
              type="button"
              onClick={() => {
                setThemeAccent('forest');
                resetHomeAppearance();
              }}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" /> {lang === 'en' ? 'Reset default' : 'Ripristina predefiniti'}
            </button>
            {onOpenAppearanceSettings && (
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenAppearanceSettings();
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ol-accent)] hover:underline cursor-pointer"
              >
                <ImageIcon className="h-3 w-3" />
                <span>{lang === 'en' ? 'All appearance settings' : 'Tutte le opzioni Aspetto'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Visuale Hero: Artwork editoriali ad alta risoluzione per ogni tema (Chiaro e Scuro) */}
      {home.heroMode !== 'none' && (
        <div className="hidden [@media(min-height:540px)]:block w-full overflow-hidden">
          {home.heroMode === 'custom_image' && home.customImageDataUrl ? (
            <img
              src={home.customImageDataUrl}
              alt={lang === 'en' ? 'Custom home backdrop' : 'Sfondo personalizzato della pagina principale'}
              className="w-full h-[clamp(145px,22vh,245px)] object-cover rounded-2xl ol-hero-mask"
            />
          ) : activeArt ? (
            <img
              src={activeArt.src}
              alt={activeArt.alt}
              className={`w-full h-[clamp(170px,26vh,280px)] object-cover ${activeArt.pos} ${activeArt.filterClass} ol-hero-art-mask select-none pointer-events-none transition-all duration-300`}
              draggable={false}
            />
          ) : null}
        </div>
      )}

      {/* Titolo editoriale Georgia serif + sottotitolo */}
      <div className="space-y-1 sm:text-center w-full pt-1">
        <h2 className="ol-display-serif text-[clamp(32px,3.8vw,50px)] leading-[1.12] font-normal text-zinc-900">
          {home.greetingTitle.trim() || defaultGreeting}
        </h2>
        <p className="text-base sm:text-lg text-zinc-500 font-normal">
          {home.greetingSubtitle.trim() || defaultSub}
        </p>
      </div>
    </div>
  );
}
