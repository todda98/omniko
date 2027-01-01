import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CloudSun,
  Loader2,
  Plus,
  RefreshCw,
  Shirt,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { imageFileToResizedDataUrl } from '../lib/imageResize';
import type { OutfitSuggestion, WardrobeDraft, WardrobeItem } from '../types';

interface WardrobeViewProps {
  getApi: ApiUrlResolver;
  defaultCity?: string;
}

const CARD = 'bg-white border border-[#E7E3DA] rounded-2xl';
const INPUT = 'rounded-xl border border-[#E7E3DA] bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 w-full';
const BTN = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50';
const BTN_DARK = `${BTN} bg-zinc-900 text-white hover:bg-zinc-700`;
const BTN_SOFT = `${BTN} bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA]`;

export function WardrobeView({ getApi, defaultCity = '' }: WardrobeViewProps) {
  const { L, lang } = useI18n();
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [suggestions, setSuggestions] = useState<OutfitSuggestion[]>([]);
  const [weather, setWeather] = useState<Record<string, any> | null>(null);
  const [city, setCity] = useState(defaultCity);
  const [occasion, setOccasion] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Manual add form
  const [form, setForm] = useState({
    name: '',
    category: 'top',
    colors: '',
    styles: 'casual',
    warmth: '2',
    waterproof: false,
  });

  // Draft confirmation state (photo/tag import)
  const [draft, setDraft] = useState<WardrobeDraft | null>(null);
  const [scanning, setScanning] = useState(false);
  const photoRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ lang });
      if (city.trim()) params.set('city', city.trim());
      const res = await fetch(getApi(`/api/wardrobe/overview?${params.toString()}`));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setItems(Array.isArray(data?.items) ? data.items : []);
      const rawOutfits = data?.outfits ?? data?.suggestions ?? [];
      setSuggestions(Array.isArray(rawOutfits) ? rawOutfits : []);
      setWeather(data?.weather || null);
      setError('');
    } catch (e: any) {
      setError(e?.message || L('Impossibile caricare il guardaroba', 'Unable to load wardrobe'));
    } finally {
      setLoading(false);
    }
  }, [getApi, city, lang, L]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSuggestOutfits = async () => {
    setBusy(true);
    setError('');
    try {
      const params = new URLSearchParams({ lang });
      if (city.trim()) params.set('city', city.trim());
      if (occasion.trim()) params.set('occasion', occasion.trim());
      const res = await fetch(getApi(`/api/wardrobe/suggest-outfit?${params.toString()}`));
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      setSuggestions(Array.isArray(data?.outfits) ? data.outfits : Array.isArray(data?.suggestions) ? data.suggestions : []);
      if (data?.weather) setWeather(data.weather);
    } catch (e: any) {
      setError(e?.message || L('Errore suggerimento outfit', 'Failed to suggest outfit'));
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptOutfit = async (s: OutfitSuggestion) => {
    setBusy(true);
    try {
      const itemIds = s.item_ids || s.items.map(i => i.id);
      const res = await fetch(getApi('/api/wardrobe/outfits/accept'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: new Date().toISOString().slice(0, 10),
          occasion_label: s.occasion_label || occasion || 'daily',
          item_ids: itemIds,
          weather_summary: s.weather_summary || weather?.summary_text || '',
          score: s.score,
          reason: s.reason,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setNotice(L('Outfit accettato e registrato per oggi.', 'Outfit accepted and logged for today.'));
      await load();
    } catch (e: any) {
      setError(e?.message || L('Impossibile salvare outfit', 'Unable to save outfit'));
    } finally {
      setBusy(false);
    }
  };

  const handleAddItem = async () => {
    if (!form.name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi('/api/wardrobe/items'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          category: form.category,
          colors: form.colors.split(',').map(s => s.trim()).filter(Boolean),
          styles: form.styles.split(',').map(s => s.trim()).filter(Boolean),
          seasons: ['all'],
          warmth: Number(form.warmth) || 2,
          waterproof: form.waterproof,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      setForm({ name: '', category: 'top', colors: '', styles: 'casual', warmth: '2', waterproof: false });
      await load();
    } catch (e: any) {
      setError(e?.message || L('Errore aggiunta capo', 'Failed to add item'));
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoSelected = async (file: File | undefined) => {
    if (!file) return;
    setScanning(true);
    setError('');
    setDraft(null);
    try {
      // Resize to 768px @ 0.8 JPEG quality so data URL stays well below the 750,000-char limit
      const resized = await imageFileToResizedDataUrl(file, 768, 0.8);
      if (resized.dataUrl.length > 740_000) {
        throw new Error(L('Immagine troppo grande anche dopo la compressione.', 'Image still too large after compression.'));
      }
      const res = await fetch(getApi('/api/wardrobe/import/photo'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_data_url: resized.dataUrl, filename: file.name }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      const d = data?.draft || data;
      setDraft({
        name: String(d?.name || file.name.replace(/\.[^.]+$/, '')),
        category: String(d?.category || 'top'),
        colors: Array.isArray(d?.colors) ? d.colors : [],
        seasons: Array.isArray(d?.seasons) ? d.seasons : ['all'],
        styles: Array.isArray(d?.styles) ? d.styles : ['casual'],
        warmth: Number(d?.warmth) || 2,
        waterproof: Boolean(d?.waterproof),
        tags: Array.isArray(d?.tags) ? d.tags : [],
        image_data_url: resized.dataUrl,
        needs_confirmation: true,
      });
    } catch (e: any) {
      setError(e?.message || L('Analisi foto non riuscita', 'Photo analysis failed'));
    } finally {
      setScanning(false);
    }
  };

  const handleConfirmDraft = async () => {
    if (!draft || !draft.name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi('/api/wardrobe/import/confirm'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, confirmed: true }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      setDraft(null);
      setNotice(L('Capo confermato e aggiunto al guardaroba.', 'Item confirmed and added to wardrobe.'));
      await load();
    } catch (e: any) {
      setError(e?.message || L('Conferma fallita', 'Confirmation failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleWearItem = async (id: string) => {
    setBusy(true);
    try {
      await fetch(getApi(`/api/wardrobe/items/${encodeURIComponent(id)}/wear`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clean_status: 'worn' }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleCycleStatus = async (it: WardrobeItem) => {
    const next = it.clean_status === 'clean' ? 'worn' : it.clean_status === 'worn' ? 'laundry' : 'clean';
    setBusy(true);
    try {
      await fetch(getApi(`/api/wardrobe/items/${encodeURIComponent(it.id)}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clean_status: next }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteItem = async (id: string) => {
    setBusy(true);
    try {
      await fetch(getApi(`/api/wardrobe/items/${encodeURIComponent(id)}`), { method: 'DELETE' });
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto min-h-0 px-4 md:px-8 py-6 pb-24 md:pb-8">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 flex items-center gap-2">
              <Shirt className="h-5 w-5 text-indigo-600" />
              {L('Guardaroba Intelligente', 'Smart Wardrobe')}
            </h1>
            <p className="text-sm text-zinc-500 mt-0.5">
              {L(
                'Inventario capi da foto/tag (con conferma) e outfit giornalieri su meteo, agenda e profilo.',
                'Clothing inventory via photo/tags (with draft confirmation) & daily outfit recommendations.',
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                e.target.value = '';
                void handlePhotoSelected(f);
              }}
            />
            <button type="button" className={BTN_DARK} disabled={scanning || busy} onClick={() => photoRef.current?.click()}>
              {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
              {L('Importa da Foto', 'Import Photo')}
            </button>
            <button type="button" className={BTN_SOFT} onClick={() => void load()} disabled={loading || busy}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}
        {notice && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}

        {/* Draft confirmation card */}
        {draft && (
          <div className={`${CARD} p-4 space-y-3 border-emerald-300`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-900">
                {L('Bozza capo da confermare', 'Draft item awaiting confirmation')}
              </h2>
              <button type="button" onClick={() => setDraft(null)} className={BTN_SOFT}>
                <X className="h-3.5 w-3.5" /> {L('Annulla', 'Cancel')}
              </button>
            </div>
            <div className="flex flex-wrap gap-3 items-start">
              {draft.image_data_url && (
                <img src={draft.image_data_url} alt={draft.name} className="h-20 w-20 object-cover rounded-xl border border-[#ECE9E2]" />
              )}
              <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-[220px]">
                <input
                  className={INPUT}
                  value={draft.name}
                  onChange={e => setDraft({ ...draft, name: e.target.value })}
                  placeholder={L('Nome capo', 'Item name')}
                />
                <select
                  className={INPUT}
                  value={draft.category}
                  onChange={e => setDraft({ ...draft, category: e.target.value })}
                >
                  <option value="top">Top</option>
                  <option value="bottom">Bottom</option>
                  <option value="outerwear">Outerwear</option>
                  <option value="footwear">Footwear</option>
                  <option value="dress">Dress</option>
                  <option value="activewear">Activewear</option>
                  <option value="accessory">Accessory</option>
                  <option value="stage_gear">Stage Gear</option>
                </select>
                <input
                  className={INPUT}
                  value={draft.colors.join(', ')}
                  onChange={e => setDraft({ ...draft, colors: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
                  placeholder={L('Colori', 'Colors')}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className={BTN_DARK} disabled={busy || !draft.name.trim()} onClick={() => void handleConfirmDraft()}>
                <Check className="h-3.5 w-3.5" /> {L('Conferma e salva', 'Confirm & save')}
              </button>
            </div>
          </div>
        )}

        {/* Outfit Recommendation */}
        <div className={`${CARD} p-4 space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-semibold text-zinc-900">{L('Suggerimenti Outfit di Oggi', "Today's Outfit Suggestions")}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                className="rounded-xl border border-[#E7E3DA] px-2.5 py-1 text-xs w-32"
                placeholder={L('Città meteo', 'Weather city')}
                value={city}
                onChange={e => setCity(e.target.value)}
              />
              <input
                className="rounded-xl border border-[#E7E3DA] px-2.5 py-1 text-xs w-36"
                placeholder={L('Occasione (es. lavoro)', 'Occasion (e.g. work)')}
                value={occasion}
                onChange={e => setOccasion(e.target.value)}
              />
              <button type="button" className={BTN_SOFT} disabled={busy} onClick={() => void handleSuggestOutfits()}>
                <CloudSun className="h-3.5 w-3.5" /> {L('Calcola Outfit', 'Suggest Outfit')}
              </button>
            </div>
          </div>

          {weather && (
            <div className="text-xs text-zinc-600 bg-[#FBFAF7] border border-[#ECE9E2] rounded-xl px-3 py-2 flex items-center gap-2">
              <CloudSun className="h-4 w-4 text-sky-600 shrink-0" />
              <span>
                {weather.available
                  ? `${weather.city || city}: ${weather.temp_c}°C · ${weather.summary_text || ''}`
                  : L('Meteo offline / nessuna città impostata — uso pesi stagionali locali.', 'Weather offline / no city set — using local seasonal heuristics.')}
              </span>
            </div>
          )}

          {suggestions.length === 0 ? (
            <p className="text-xs text-zinc-500">
              {L(
                'Aggiungi almeno qualche capo pulito (top, bottom, scarpe) per ricevere abbinamenti automatici.',
                'Add a few clean wardrobe items (tops, bottoms, footwear) to receive ranked outfit matches.',
              )}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {suggestions.slice(0, 3).map((s, idx) => (
                <div key={s.id || idx} className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] p-3 space-y-2 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-900">
                        {L('Opzione', 'Option')} #{idx + 1}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-indigo-50 text-indigo-700">
                        {Math.round(s.score)} pts
                      </span>
                    </div>
                    <ul className="text-xs text-zinc-800 space-y-0.5">
                      {(s.items || []).map(it => (
                        <li key={it.id} className="truncate">• {it.name} <span className="text-zinc-400">({it.category})</span></li>
                      ))}
                    </ul>
                    {s.reason && <p className="text-[11px] text-zinc-500">{s.reason}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleAcceptOutfit(s)}
                    disabled={busy}
                    className={`${BTN_DARK} justify-center w-full`}
                  >
                    <Check className="h-3.5 w-3.5" /> {L('Indossa oggi', 'Wear today')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Manual Add + Inventory */}
        <div className={`${CARD} p-4 space-y-4`}>
          <h2 className="text-sm font-semibold text-zinc-900">{L('Aggiungi capo manualmente', 'Add item manually')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
            <input
              className={`${INPUT} sm:col-span-2`}
              placeholder={L('Nome capo (es. Giacca blu)', 'Item name (e.g. Navy Jacket)')}
              value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })}
            />
            <select className={INPUT} value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
              <option value="top">Top</option>
              <option value="bottom">Bottom</option>
              <option value="outerwear">Outerwear</option>
              <option value="footwear">Footwear</option>
              <option value="dress">Dress</option>
              <option value="activewear">Activewear</option>
              <option value="accessory">Accessory</option>
              <option value="stage_gear">Stage Gear</option>
            </select>
            <input
              className={INPUT}
              placeholder={L('Colori', 'Colors')}
              value={form.colors}
              onChange={e => setForm({ ...form, colors: e.target.value })}
            />
            <select className={INPUT} value={form.warmth} onChange={e => setForm({ ...form, warmth: e.target.value })}>
              <option value="1">{L('Calore 1 (Leggero)', 'Warmth 1 (Light)')}</option>
              <option value="2">{L('Calore 2 (Medio)', 'Warmth 2 (Mild)')}</option>
              <option value="3">{L('Calore 3 (Autunno)', 'Warmth 3 (Cool)')}</option>
              <option value="4">{L('Calore 4 (Caldo)', 'Warmth 4 (Warm)')}</option>
              <option value="5">{L('Calore 5 (Inverno)', 'Warmth 5 (Heavy)')}</option>
            </select>
            <button type="button" className={`${BTN_DARK} justify-center`} disabled={busy || !form.name.trim()} onClick={() => void handleAddItem()}>
              <Plus className="h-3.5 w-3.5" /> {L('Aggiungi', 'Add')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
            {items.length === 0 ? (
              <div className="sm:col-span-full text-center py-6 text-sm text-zinc-500">
                {L('Guardaroba vuoto. Aggiungi un capo o scatta una foto.', 'Wardrobe is empty. Add an item or import a photo.')}
              </div>
            ) : (
              items.map(it => (
                <div key={it.id} className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] p-3 flex gap-3 items-start">
                  {it.image_data_url ? (
                    <img src={it.image_data_url} alt={it.name} className="h-14 w-14 rounded-lg object-cover border border-[#ECE9E2] shrink-0" />
                  ) : (
                    <div className="h-14 w-14 rounded-lg bg-white border border-[#ECE9E2] flex items-center justify-center text-zinc-400 shrink-0">
                      <Upload className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="font-semibold text-xs text-zinc-900 truncate">{it.name}</div>
                    <div className="text-[11px] text-zinc-500">
                      {it.category} · W{it.warmth} · {it.wear_count}×
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleCycleStatus(it)}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                          it.clean_status === 'clean'
                            ? 'bg-emerald-100 text-emerald-800'
                            : it.clean_status === 'laundry'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-zinc-200 text-zinc-800'
                        }`}
                      >
                        {it.clean_status}
                      </button>
                      <button type="button" onClick={() => void handleWearItem(it.id)} className="text-[10px] text-indigo-700 hover:underline cursor-pointer">
                        {L('+1 uso', '+1 wear')}
                      </button>
                      <button type="button" onClick={() => void handleDeleteItem(it.id)} className="ml-auto text-zinc-400 hover:text-red-600 cursor-pointer">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
