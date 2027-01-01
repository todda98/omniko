import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, Camera, Check, Loader2, Mic, Package, Plus, RefreshCw, Shirt, ShoppingCart, Sparkles, Square, Trash2, X } from 'lucide-react';
import { imageFileToResizedDataUrl } from '../lib/imageResize';
import { ensureMicPermission, micBlockReason } from '../lib/micPermission';
import { useI18n } from '../lib/i18n';
import type { AppTab } from '../types';

interface Props {
  getApi: (path: string) => string;
  onOpenTab?: (tab: AppTab) => void;
}

const CARD = 'bg-white border border-[#E7E3DA] rounded-2xl';
const INPUT = 'rounded-xl border border-[#E7E3DA] bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 w-full';
const BTN = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer';
const BTN_DARK = `${BTN} bg-zinc-900 text-white hover:bg-zinc-700`;
const BTN_SOFT = `${BTN} bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA]`;

const PANTRY_CATEGORY_EN: Record<string, string> = {
  'Altro': 'Other',
  'Dispensa': 'Pantry',
  'Frigo': 'Fridge',
  'Surgelati': 'Frozen',
  'Latticini': 'Dairy',
  'Frutta': 'Fruit',
  'Verdura': 'Vegetables',
  'Frutta e verdura': 'Produce',
  'Ortofrutta': 'Produce',
  'Carne': 'Meat',
  'Pesce': 'Fish',
  'Carne e pesce': 'Meat & fish',
  'Salumi': 'Deli',
  'Uova': 'Eggs',
  'Pane': 'Bread',
  'Panetteria': 'Bakery',
  'Pasta': 'Pasta',
  'Pasta e cereali': 'Pasta & grains',
  'Cereali': 'Grains',
  'Condimenti': 'Condiments',
  'Spezie': 'Spices',
  'Salse': 'Sauces',
  'Conserve': 'Canned goods',
  'Scatolame': 'Canned goods',
  'Bevande': 'Beverages',
  'Colazione': 'Breakfast',
  'Snack': 'Snacks',
  'Dolci': 'Sweets',
  'Integratori': 'Supplements',
  'Alimentari': 'Groceries',
  'Casa': 'Household',
  'Pulizia': 'Cleaning',
  'Igiene': 'Hygiene',
  'Cura personale': 'Personal care',
  'Farmacia': 'Pharmacy',
  'Animali': 'Pets',
};

function fmtQty(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

interface DraftItem {
  name: string;
  quantity: string;
  unit: string;
  category: string;
  expires_on: string;
  existing?: boolean;
  existing_quantity?: number;
  existing_unit?: string;
}

function toDraftItem(raw: any): DraftItem {
  return {
    name: String(raw?.name || ''),
    quantity: fmtQty(Number(raw?.quantity) || 1),
    unit: String(raw?.unit || 'pz'),
    category: String(raw?.category || 'Altro'),
    expires_on: String(raw?.expires_on || ''),
    existing: Boolean(raw?.existing),
    existing_quantity: Number(raw?.existing_quantity) || 0,
    existing_unit: String(raw?.existing_unit || ''),
  };
}

export function PantryView({ getApi, onOpenTab }: Props) {
  const { lang, L } = useI18n();
  const catLabel = (c?: string) => (c ? (lang === 'en' ? PANTRY_CATEGORY_EN[c] || c : c) : '');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', quantity: '1', unit: 'pz', min_threshold: '0', expires_on: '', category: 'Altro' });
  const [shoppingName, setShoppingName] = useState('');
  const [shoppingQty, setShoppingQty] = useState('1');
  const [filter, setFilter] = useState<'all' | 'alerts' | 'ok'>('all');
  // Caricamento da foto / comando vocale: prima bozza, poi conferma esplicita.
  const [drafts, setDrafts] = useState<DraftItem[] | null>(null);
  const [draftSource, setDraftSource] = useState<'photo' | 'voice'>('photo');
  const [draftText, setDraftText] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [scanning, setScanning] = useState(false);
  const [micRecording, setMicRecording] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const micRecRef = useRef<{ stop: () => void } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(getApi('/api/pantry/overview'));
      if (!res.ok) throw new Error(lang === 'en' ? `Error ${res.status}` : `Errore ${res.status}`);
      setData(await res.json());
      setError('');
    } catch (e: any) {
      setError(e?.message || (lang === 'en' ? 'Unable to load pantry' : 'Impossibile caricare la dispensa'));
    } finally {
      setLoading(false);
    }
  }, [getApi, lang]);

  useEffect(() => { void load(); }, [load]);

  const mutate = async (path: string, method: string, body?: any) => {
    setBusy(true);
    try {
      const res = await fetch(getApi(`/api/pantry${path}`), {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.detail || (lang === 'en' ? `Error ${res.status}` : `Errore ${res.status}`));
      await load();
      return json;
    } catch (e: any) {
      setError(e?.message || L('Operazione non riuscita', 'Operation failed'));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const addItem = async () => {
    if (!form.name.trim()) return;
    const rawQty = form.quantity.trim().replace(',', '.');
    const parsedQty = rawQty === '' ? 1 : Number(rawQty);
    const qty = Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : 1;
    const rawMin = form.min_threshold.trim().replace(',', '.');
    const parsedMin = rawMin === '' ? 0 : Number(rawMin);
    const minThreshold = Number.isFinite(parsedMin) && parsedMin >= 0 ? parsedMin : 0;
    const ok = await mutate('/items', 'POST', {
      name: form.name.trim(),
      quantity: qty,
      unit: form.unit.trim() || 'pz',
      min_threshold: minThreshold,
      expires_on: form.expires_on,
      category: form.category || 'Altro',
    });
    if (ok) setForm({ ...form, name: '', quantity: '1', min_threshold: '0', expires_on: '' });
  };

  const consume = async (item: any, qty: number) => {
    const label = fmtQty(qty);
    if (!window.confirm(L(`Confermi di consumare ${label} ${item.unit} di "${item.name}"?`, `Consume ${label} ${item.unit} of "${item.name}"?`))) return;
    await mutate(`/items/${item.id}/consume`, 'POST', { quantity: qty, confirmed: true });
  };

  const removeItem = async (item: any) => {
    if (!window.confirm(L(`Eliminare "${item.name}" dalla dispensa?`, `Delete "${item.name}" from pantry?`))) return;
    await mutate(`/items/${item.id}`, 'DELETE');
  };

  const addShopping = async () => {
    if (!shoppingName.trim()) return;
    const rawQty = shoppingQty.trim().replace(',', '.');
    const parsedQty = rawQty === '' ? 1 : Number(rawQty);
    const qty = Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : 1;
    const ok = await mutate('/shopping', 'POST', {
      name: shoppingName.trim(),
      quantity: qty,
    });
    if (ok) { setShoppingName(''); setShoppingQty('1'); }
  };

  const postImport = async (path: 'photo' | 'text', body: any, source: 'photo' | 'voice') => {
    setScanning(true);
    setError('');
    setDraftNote('');
    setDrafts(null);
    try {
      const res = await fetch(getApi(`/api/pantry/import/${path}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.detail || (lang === 'en' ? `Error ${res.status}` : `Errore ${res.status}`));
      const list: DraftItem[] = (json?.items || []).map(toDraftItem).filter((d: DraftItem) => d.name.trim());
      if (list.length === 0) {
        setDraftNote(
          source === 'photo'
            ? L(
              'Nessun prodotto riconosciuto nella foto. Prova con una foto più nitida o aggiungi a mano.',
              'No products recognized in the photo. Try a clearer photo or add items manually.',
            )
            : L(
              'Nessun articolo da aggiungere riconosciuto nel comando. Prova a dire ad esempio: "aggiungi 2 confezioni di pasta e 1 litro di latte".',
              'No items to add were recognized in the command. Try saying e.g.: "add 2 packs of pasta and 1 liter of milk".',
            ),
        );
        setDrafts(list);
      } else {
        setDrafts(list);
      }
      setDraftSource(source);
    } catch (e: any) {
      setError(e?.message || L('Analisi non riuscita', 'Analysis failed'));
    } finally {
      setScanning(false);
    }
  };

  const handlePhotoChosen = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\//i.test(file.type || '') && !/\.(png|jpe?g|webp|gif|heic|heif)$/i.test(file.name)) {
      setError(L("Il file selezionato non è un'immagine.", 'The selected file is not an image.'));
      return;
    }
    setScanning(true);
    setError('');
    try {
      const resized = await imageFileToResizedDataUrl(file, 1280, 0.85);
      await postImport('photo', { image_data_url: resized.dataUrl }, 'photo');
    } catch (e: any) {
      setScanning(false);
      setError(e?.message || L("Impossibile leggere l'immagine selezionata.", 'Unable to read the selected image.'));
    }
  };

  const handleMicToggle = async () => {
    if (micRecording && micRecRef.current) {
      micRecRef.current.stop();
      micRecRef.current = null;
      setMicRecording(false);
      return;
    }
    if (scanning) return;
    const insecureHint = await micBlockReason();
    if (insecureHint) { alert(insecureHint); return; }
    const micOk = await ensureMicPermission();
    if (!micOk) { alert(L('Permesso microfono negato. Consenti il microfono al sito e riprova.', 'Microphone permission denied. Allow microphone access for this site and try again.')); return; }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      alert(L('Microfono non disponibile in questo browser.', 'Microphone not available in this browser.'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const chosenMime = mimeCandidates.find(m => MediaRecorder.isTypeSupported(m)) || '';
      const rec = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        setMicRecording(false);
        const blob = new Blob(chunks, { type: rec.mimeType || chosenMime || 'audio/webm' });
        if (blob.size < 800) {
          setError(L('Registrazione troppo corta: parla più a lungo e vicino al microfono.', 'Recording too short: speak longer and closer to the microphone.'));
          return;
        }
        setScanning(true);
        try {
          const buf = await blob.arrayBuffer();
          const sttLang = lang === 'en' ? 'en' : 'it';
          const res = await fetch(getApi(`/api/voice/stt?language=${sttLang}&mime=${encodeURIComponent(blob.type)}`), {
            method: 'POST',
            headers: { 'Content-Type': blob.type || 'audio/webm' },
            body: buf,
          });
          const data = await res.json().catch(() => null);
          if (!res.ok) throw new Error(data?.detail || L(`Trascrizione fallita (HTTP ${res.status})`, `Transcription failed (HTTP ${res.status})`));
          const text = String(data?.text || '').trim();
          if (!text) {
            setScanning(false);
            setError(L('Nessuna parola riconosciuta: riprova parlando più vicino al microfono.', 'No speech recognized: try again speaking closer to the microphone.'));
            return;
          }
          setDraftText(text);
          await postImport('text', { text }, 'voice');
        } catch (e: any) {
          setScanning(false);
          setError(e?.message || L('Trascrizione non riuscita', 'Transcription failed'));
        }
      };
      micRecRef.current = rec;
      rec.start(150);
      setMicRecording(true);
      setDrafts(null);
      setDraftNote('');
      setDraftText('');
      setError('');
    } catch (err: any) {
      setMicRecording(false);
      const name = String(err?.name || '');
      alert(
        name === 'NotFoundError' || name === 'OverconstrainedError'
          ? L('Nessun microfono trovato.', 'No microphone found.')
          : name === 'NotAllowedError'
            ? L('Permesso microfono negato per questo sito.', 'Microphone permission denied for this site.')
            : L(`Microfono non avviato${name ? ` (${name})` : ''}.`, `Microphone failed to start${name ? ` (${name})` : ''}.`),
      );
    }
  };

  const updateDraft = (idx: number, field: keyof DraftItem, value: string) => {
    setDrafts(prev => (prev ? prev.map((d, i) => (i === idx ? { ...d, [field]: value } : d)) : prev));
  };

  const removeDraft = (idx: number) => {
    setDrafts(prev => (prev ? prev.filter((_, i) => i !== idx) : prev));
  };

  const cancelDrafts = () => {
    setDrafts(null);
    setDraftText('');
    setDraftNote('');
  };

  const confirmDrafts = async () => {
    if (!drafts || drafts.length === 0) return;
    const items = drafts
      .filter(d => d.name.trim() && Number(d.quantity.replace(',', '.')) > 0)
      .map(d => ({
        name: d.name.trim(),
        quantity: Number(d.quantity.replace(',', '.')) || 1,
        unit: d.unit.trim() || 'pz',
        category: d.category || 'Altro',
        expires_on: d.expires_on,
      }));
    if (items.length === 0) { setError(L('Nessun articolo valido da aggiungere.', 'No valid items to add.')); return; }
    const ok = await mutate('/import/confirm', 'POST', { items, source: draftSource, confirmed: true });
    if (ok) cancelDrafts();
  };

  const items: any[] = data?.items || [];
  const shown = useMemo(() => {
    if (filter === 'alerts') return items.filter(i => i.low || i.out_of_stock || i.expired || i.expiring);
    if (filter === 'ok') return items.filter(i => !i.low && !i.out_of_stock && !i.expired && !i.expiring);
    return items;
  }, [items, filter]);
  const alerts: any[] = data?.alerts || [];
  const shopping: any[] = data?.shopping_list || [];
  const summary = data?.summary || { total_items: 0, out_of_stock: 0, low_stock: 0, expiring: 0, expired: 0 };
  const totalItems = summary.total_items ?? summary.total ?? 0;
  const lowStock = summary.low_stock ?? summary.low ?? 0;
  const categories: string[] = data?.categories || [];
  const movements: any[] = data?.movements || [];

  return (
    <div className="flex-1 overflow-y-auto min-h-0 px-4 md:px-8 py-6 pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">{L('Dispensa', 'Pantry')}</h2>
            <p className="text-sm text-zinc-500">{L('Scorte di casa, scadenze e lista della spesa. Le quantità cambiano solo dopo la tua conferma.', 'Home inventory, expiration dates, and shopping list. Quantities change only after your confirmation.')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                e.target.value = '';
                void handlePhotoChosen(f);
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                e.target.value = '';
                void handlePhotoChosen(f);
              }}
            />
            <button type="button" className={BTN_DARK} onClick={() => cameraInputRef.current?.click()} disabled={scanning || busy} title={L('Apri la fotocamera e scatta direttamente uno scontrino o dispensa (fino a 100 pz)', 'Open camera and take a photo of a receipt or pantry (up to 100 items)')}>
              {scanning && draftSource === 'photo' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />} {L('Scatta', 'Camera')}
            </button>
            <button type="button" className={BTN_SOFT} onClick={() => photoInputRef.current?.click()} disabled={scanning || busy} title={L('Scegli una foto già salvata di dispensa, frigo o scontrino (fino a 100 pz)', 'Upload a saved photo of your pantry, fridge, or receipt (up to 100 items)')}>
              {L('Galleria', 'Upload')}
            </button>
            <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-[#F3F1EA] text-zinc-600 border border-[#E7E3DA]">
              {L('Carica fino a 100 pz', 'Up to 100 items')}
            </span>
            <button
              type="button"
              className={micRecording ? `${BTN} bg-red-600 text-white hover:bg-red-700` : BTN_DARK}
              onClick={() => void handleMicToggle()}
              disabled={scanning && !micRecording}
              title={micRecording ? L('Ferma e analizza il comando', 'Stop and analyze command') : L('Dì cosa aggiungere in dispensa (es. "aggiungi 2 confezioni di pasta")', 'Say what to add to your pantry (e.g. "add 2 packs of pasta")')}
            >
              {micRecording ? <Square className="h-3.5 w-3.5" /> : scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
              {micRecording ? L('Ferma', 'Stop') : L('Voce', 'Voice')}
            </button>
            <button type="button" className={BTN_SOFT} onClick={() => void load()} disabled={busy}>
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> {L('Aggiorna', 'Refresh')}
            </button>
            {onOpenTab && (
              <>
                <button type="button" className={BTN_SOFT} onClick={() => onOpenTab('wardrobe')}>
                  <Shirt className="h-3.5 w-3.5" /> {L('Guardaroba', 'Wardrobe')}
                </button>
                <button type="button" className={BTN_SOFT} onClick={() => onOpenTab('dashboard')}>
                  <Sparkles className="h-3.5 w-3.5" /> {L('Cascate 72h', 'Prep Cascades')}
                </button>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}

        {draftNote && !drafts && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex items-center justify-between gap-3">
            <span>{draftNote}</span>
            <button type="button" onClick={() => setDraftNote('')} className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}

        {drafts && (
          <div className={`${CARD} p-4 space-y-3 border-emerald-200`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-zinc-900">
                  {draftSource === 'photo' ? L('Prodotti trovati nella foto', 'Products found in photo') : L('Articoli dal comando vocale', 'Items from voice command')}
                  <span className="ml-2 text-xs font-normal text-zinc-500">
                    ({drafts.length} / 100)
                  </span>
                </h3>
                <p className="text-xs text-zinc-500">
                  {L('Controlla e correggi le bozze, poi conferma: la dispensa viene aggiornata solo dopo la conferma.', 'Review and edit the drafts, then confirm: the pantry is only updated after confirmation.')}
                </p>
              </div>
              <button type="button" onClick={cancelDrafts} className={BTN_SOFT}><X className="h-3.5 w-3.5" /> {L('Annulla', 'Cancel')}</button>
            </div>
            {draftSource === 'voice' && draftText && (
              <div className="rounded-xl bg-[#F3F1EA] px-3 py-2 text-xs text-zinc-600">
                <span className="text-zinc-400">{L('Ha sentito:', 'Heard:')}</span> “{draftText}”
              </div>
            )}
            {drafts.length === 0 ? (
              <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                {draftNote || L('Nessun articolo riconosciuto.', 'No items recognized.')}
              </div>
            ) : (
              <div className="space-y-2">
                {drafts.map((d, idx) => {
                  const qty = Number(d.quantity.replace(',', '.')) || 1;
                  const resulting = (d.existing ? Number(d.existing_quantity) || 0 : 0) + qty;
                  return (
                    <div key={idx} className="grid grid-cols-2 md:grid-cols-12 gap-2 items-center rounded-xl border border-[#ECE9E2] p-2">
                      <input className={`${INPUT} col-span-2 md:col-span-4`} placeholder={L('Nome', 'Name')} value={d.name}
                        onChange={e => updateDraft(idx, 'name', e.target.value)} />
                      <input className={`${INPUT} md:col-span-1`} placeholder={L('Qtà', 'Qty')} inputMode="decimal" value={d.quantity}
                        onChange={e => updateDraft(idx, 'quantity', e.target.value)} />
                      <input className={`${INPUT} md:col-span-1`} placeholder={L('Unità', 'Unit')} value={d.unit}
                        onChange={e => updateDraft(idx, 'unit', e.target.value)} />
                      <select className={`${INPUT} md:col-span-2`} value={d.category} onChange={e => updateDraft(idx, 'category', e.target.value)}>
                        {(categories.length ? categories : ['Altro']).map(c => <option key={c} value={c}>{catLabel(c)}</option>)}
                      </select>
                      <input className={`${INPUT} md:col-span-2`} type="date" value={d.expires_on}
                        onChange={e => updateDraft(idx, 'expires_on', e.target.value)} />
                      <div className="flex items-center justify-between gap-1 md:col-span-2">
                        <span className="text-[11px] text-zinc-500 leading-tight">
                          {d.existing ? L(`già ${fmtQty(Number(d.existing_quantity))} ${d.existing_unit || d.unit} → ${fmtQty(resulting)}`, `has ${fmtQty(Number(d.existing_quantity))} ${d.existing_unit || d.unit} → ${fmtQty(resulting)}`) : L('nuovo', 'new')}
                        </span>
                        <button type="button" onClick={() => removeDraft(idx)} className="text-zinc-400 hover:text-red-600 cursor-pointer shrink-0" title={L('Togli dalla bozza', 'Remove from draft')}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button type="button" className={BTN_SOFT} onClick={cancelDrafts} disabled={busy}>{L('Annulla', 'Cancel')}</button>
                  <button type="button" className={BTN_DARK} onClick={() => void confirmDrafts()} disabled={busy}>
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    {L('Conferma e aggiungi in dispensa', 'Confirm and add to pantry')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className={`${CARD} p-8 text-sm text-zinc-500`}>{L('Caricamento dispensa…', 'Loading pantry…')}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              {[
                { label: L('Articoli', 'Items'), value: totalItems, Icon: Package },
                { label: L('Esauriti', 'Out of stock'), value: summary.out_of_stock ?? 0, Icon: AlertTriangle, red: (summary.out_of_stock ?? 0) > 0 },
                { label: L('Sotto soglia', 'Low stock'), value: lowStock, Icon: AlertTriangle, red: lowStock > 0 },
                { label: L('In scadenza', 'Expiring soon'), value: summary.expiring ?? 0, Icon: CalendarClock, amber: (summary.expiring ?? 0) > 0 },
                { label: L('Scaduti', 'Expired'), value: summary.expired ?? 0, Icon: CalendarClock, red: (summary.expired ?? 0) > 0 },
              ].map(({ label, value, Icon, red, amber }) => (
                <div key={label} className={`${CARD} p-4`}>
                  <div className={`flex items-center gap-1.5 text-xs ${red ? 'text-red-600' : amber ? 'text-amber-600' : 'text-zinc-500'}`}>
                    <Icon className="h-3.5 w-3.5" /> {label}
                  </div>
                  <div className="mt-1 text-2xl font-semibold text-zinc-900">{value}</div>
                </div>
              ))}
            </div>

            {alerts.length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <div className="text-sm font-medium text-amber-900 mb-2">{L(`Avvisi (${alerts.length})`, `Alerts (${alerts.length})`)}</div>
                <ul className="space-y-1 text-sm text-amber-900">
                  {alerts.slice(0, 6).map((a, idx) => <li key={idx}>• {a.message}</li>)}
                  {alerts.length > 6 && <li className="text-amber-700">{L(`…e altri ${alerts.length - 6} avvisi`, `…and ${alerts.length - 6} more alerts`)}</li>}
                </ul>
              </div>
            )}

            <div className="grid lg:grid-cols-3 gap-5">
              <div className={`${CARD} p-4 lg:col-span-2 space-y-4`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-zinc-900">{L('Articoli', 'Items')}</h3>
                  <div className="flex gap-1">
                    {(['all', 'alerts', 'ok'] as const).map(f => (
                      <button key={f} type="button" onClick={() => setFilter(f)}
                        className={`${BTN} ${filter === f ? 'bg-zinc-900 text-white' : 'bg-[#F3F1EA] text-zinc-600'}`}>
                        {f === 'all' ? L('Tutti', 'All') : f === 'alerts' ? L('Da controllare', 'Needs attention') : L('In ordine', 'In stock')}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid md:grid-cols-6 gap-2">
                  <input className={`${INPUT} md:col-span-2`} placeholder={L('Nuovo articolo', 'New item')} value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') void addItem(); }} />
                  <input className={INPUT} placeholder={L('Qtà', 'Qty')} inputMode="decimal" value={form.quantity}
                    onChange={e => setForm({ ...form, quantity: e.target.value })} />
                  <input className={INPUT} placeholder={L('Unità', 'Unit')} value={form.unit}
                    onChange={e => setForm({ ...form, unit: e.target.value })} />
                  <input className={INPUT} placeholder={L('Soglia min', 'Min threshold')} inputMode="decimal" value={form.min_threshold}
                    onChange={e => setForm({ ...form, min_threshold: e.target.value })} />
                  <input className={INPUT} type="date" value={form.expires_on}
                    onChange={e => setForm({ ...form, expires_on: e.target.value })} />
                  <select className={`${INPUT} md:col-span-2`} value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                    {(categories.length ? categories : ['Altro']).map(c => <option key={c} value={c}>{catLabel(c)}</option>)}
                  </select>
                  <button type="button" className={`${BTN_DARK} md:col-span-1 justify-center`} onClick={() => void addItem()} disabled={busy || !form.name.trim()}>
                    <Plus className="h-3.5 w-3.5" /> {L('Aggiungi', 'Add')}
                  </button>
                </div>

                {shown.length === 0 ? (
                  <div className="text-sm text-zinc-500 py-6 text-center">{L('Nessun articolo da mostrare.', 'No items to show.')}</div>
                ) : (
                  <div className="divide-y divide-[#ECE9E2]">
                    {shown.map((it: any) => (
                      <div key={it.id} className="py-2.5 flex flex-wrap items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-sm text-zinc-900 flex items-center gap-2">
                            <span className="truncate">{it.name}</span>
                            {it.out_of_stock && <span className="rounded-full bg-red-100 text-red-700 px-2 py-0.5 text-[10px]">{L('Esaurito', 'Out of stock')}</span>}
                            {!it.out_of_stock && it.low && <span className="rounded-full bg-amber-100 text-amber-700 px-2 py-0.5 text-[10px]">{L('Sotto soglia', 'Low stock')}</span>}
                            {it.expired && <span className="rounded-full bg-red-100 text-red-700 px-2 py-0.5 text-[10px]">{L('Scaduto', 'Expired')}</span>}
                            {!it.expired && it.expiring && <span className="rounded-full bg-amber-100 text-amber-700 px-2 py-0.5 text-[10px]">{L(`Scade in ${it.days_left}g`, `Expires in ${it.days_left}d`)}</span>}
                          </div>
                          <div className="text-xs text-zinc-500">
                            {catLabel(it.category)}{it.expires_on ? L(` · scade ${it.expires_on}`, ` · expires ${it.expires_on}`) : ''}{it.min_threshold > 0 ? L(` · soglia ${fmtQty(it.min_threshold)}`, ` · min ${fmtQty(it.min_threshold)}`) : ''}
                          </div>
                        </div>
                        <div className="text-sm font-semibold text-zinc-800 tabular-nums">{fmtQty(Number(it.quantity))} {it.unit}</div>
                        <div className="flex items-center gap-1">
                          <button type="button" className={BTN_SOFT} disabled={busy || Number(it.quantity) <= 0} onClick={() => void consume(it, 1)} title={L('Consuma 1 e conferma', 'Consume 1 and confirm')}>−1</button>
                          <button type="button" className={BTN_SOFT} disabled={busy} onClick={() => void removeItem(it)} title={L('Elimina', 'Delete')}><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-5">
                <div className={`${CARD} p-4 space-y-3`}>
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5"><ShoppingCart className="h-4 w-4" /> {L('Lista della spesa', 'Shopping list')}</h3>
                    <button type="button" className={BTN_SOFT} disabled={busy} onClick={() => void mutate('/shopping/from-low', 'POST')}>
                      {L('Da scorte basse', 'From low stock')}
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input className={INPUT} placeholder={L('Aggiungi alla lista', 'Add to list')} value={shoppingName}
                      onChange={e => setShoppingName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void addShopping(); }} />
                    <input className={`${INPUT} w-16`} value={shoppingQty} inputMode="decimal" onChange={e => setShoppingQty(e.target.value)} />
                    <button type="button" className={BTN_DARK} onClick={() => void addShopping()} disabled={busy || !shoppingName.trim()}><Plus className="h-3.5 w-3.5" /></button>
                  </div>
                  {shopping.length === 0 ? (
                    <div className="text-sm text-zinc-500 py-2">{L('Lista vuota.', 'List is empty.')}</div>
                  ) : (
                    <div className="space-y-1">
                      {shopping.map((s: any) => (
                        <div key={s.id} className="flex items-center gap-2 py-1.5 border-b border-[#ECE9E2] last:border-0">
                          <button type="button" disabled={busy} onClick={() => void mutate(`/shopping/${s.id}`, 'PATCH', { checked: !s.checked })}
                            className={`h-5 w-5 rounded-md border flex items-center justify-center cursor-pointer ${s.checked ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-[#D8D4CA] bg-white'}`}
                            aria-label={s.checked ? L('Segna da comprare', 'Mark as to buy') : L('Segna comprato', 'Mark as bought')}>
                            {s.checked && <Check className="h-3 w-3" />}
                          </button>
                          <span className={`flex-1 text-sm truncate ${s.checked ? 'line-through text-zinc-400' : 'text-zinc-800'}`}>
                            {s.name} <span className="text-xs text-zinc-500">· {fmtQty(Number(s.quantity))} {s.unit}</span>
                          </span>
                          <button type="button" disabled={busy} onClick={() => void mutate(`/shopping/${s.id}`, 'DELETE')} className="text-zinc-400 hover:text-red-600 cursor-pointer" title={L('Rimuovi', 'Remove')}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      <button type="button" className={`${BTN_SOFT} mt-2`} disabled={busy || !shopping.some((s: any) => s.checked)}
                        onClick={() => void mutate('/shopping/clear-checked', 'POST')}>
                        {L('Rimuovi spuntati', 'Clear checked')}
                      </button>
                    </div>
                  )}
                </div>

                <div className={`${CARD} p-4`}>
                  <h3 className="font-semibold text-zinc-900 mb-2">{L('Ultimi movimenti', 'Recent activity')}</h3>
                  {movements.length === 0 ? (
                    <div className="text-sm text-zinc-500">{L('Nessun movimento.', 'No activity yet.')}</div>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {movements.map((m: any) => {
                        const rawDelta = m.delta ?? m.quantity ?? 0;
                        const numDelta = Number(rawDelta);
                        const signed = Number.isFinite(numDelta)
                          ? `${numDelta > 0 ? '+' : ''}${fmtQty(numDelta)}`
                          : '0';
                        const kindLabel =
                          m.kind === 'add' ? L('Carico', 'Added') : m.kind === 'consume' ? L('Consumo', 'Consumed') : m.kind === 'update' ? L('Modifica', 'Updated') : m.kind;
                        return (
                          <div key={m.id} className="text-xs text-zinc-600 flex items-center justify-between gap-2">
                            <span className="truncate">{m.item_name || m.name} · {kindLabel} {signed} {m.unit}</span>
                            <span className="text-zinc-400 shrink-0">{(m.created_at || '').slice(5, 16).replace('T', ' ')}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
