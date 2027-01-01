import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudDownload,
  Download,
  Gift,
  List,
  MapPin,
  Plus,
  RefreshCw,
  Repeat,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { CalendarEventItem, OccasionPersonItem } from '../types';

interface CalendarViewProps {
  getApi: ApiUrlResolver;
  localOnly?: boolean;
  proAvailable?: boolean;
}

type ViewMode = 'month' | 'week' | 'agenda' | 'occasions';

const CARD = 'bg-white border border-[#ECE9E2] rounded-2xl shadow-[0_1px_2px_rgba(16,16,16,0.03)]';
const INPUT = 'rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-sm text-zinc-900 outline-none focus:border-[var(--ol-accent)] w-full';
const BTN = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50';
const BTN_DARK = `${BTN} bg-zinc-900 text-white hover:bg-zinc-800`;
const BTN_SOFT = `${BTN} bg-[#F3F1EA] text-zinc-700 hover:bg-[#ECE9E2] border border-[#ECE9E2]`;

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y || 2027, (m || 1) - 1, d || 1);
}

function startOfWeekMonday(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (copy.getDay() + 6) % 7; // Mon=0 .. Sun=6
  copy.setDate(copy.getDate() - dow);
  return copy;
}

function buildMonthGrid(anchor: Date): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = startOfWeekMonday(first);
  const days: Date[] = [];
  for (let i = 0; i < 42; i++) {
    const cell = new Date(gridStart);
    cell.setDate(gridStart.getDate() + i);
    days.push(cell);
  }
  return days;
}

function categoryChipClass(category?: string): string {
  switch ((category || '').toLowerCase()) {
    case 'work':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'fitness':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'music':
      return 'bg-purple-50 text-purple-800 border-purple-200';
    case 'social':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    case 'formal':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'travel':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    default:
      return 'bg-[#F3F1EA] text-zinc-800 border-[#ECE9E2]';
  }
}

function categoryDotClass(category?: string): string {
  switch ((category || '').toLowerCase()) {
    case 'work':
      return 'bg-sky-500';
    case 'fitness':
      return 'bg-emerald-500';
    case 'music':
      return 'bg-purple-500';
    case 'social':
      return 'bg-amber-500';
    case 'formal':
      return 'bg-indigo-500';
    case 'travel':
      return 'bg-rose-500';
    default:
      return 'bg-emerald-500';
  }
}

export function CalendarView({ getApi, localOnly = false, proAvailable = false }: CalendarViewProps) {
  const { L, lang } = useI18n();
  const locale = lang === 'it' ? 'it-IT' : 'en-US';
  const todayIso = useMemo(() => toIsoDate(new Date()), []);

  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [cursorDate, setCursorDate] = useState<Date>(() => new Date());
  const [selectedIso, setSelectedIso] = useState<string>(() => toIsoDate(new Date()));

  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [occasions, setOccasions] = useState<OccasionPersonItem[]>([]);
  const [reminders, setReminders] = useState<CalendarEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Quick / Modal Event Composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [evForm, setEvForm] = useState({
    title: '',
    start_at: `${todayIso}T09:00`,
    end_at: `${todayIso}T10:00`,
    location: '',
    category: 'general',
    recurrence: '',
    reminder_minutes: '30',
    dress_code: '',
    energy_cost: '2',
  });

  // ICS modal
  const [icsOpen, setIcsOpen] = useState(false);
  const [icsText, setIcsText] = useState('');

  // Occasion form
  const [occForm, setOccForm] = useState({
    person_name: '',
    relationship: 'friend',
    occasion_type: 'birthday',
    month_day: '',
    lead_days: '14',
    interests: '',
    budget_hint: '',
  });
  const [giftEvidence, setGiftEvidence] = useState<
    Record<string, { ideas: Array<{ title: string; rationale?: string; source?: string }>; snippets: Array<{ snippet: string; date?: string; source?: string }> }>
  >({});

  const monthCells = useMemo(() => buildMonthGrid(cursorDate), [cursorDate]);
  const weekCells = useMemo(() => {
    const start = startOfWeekMonday(cursorDate);
    return Array.from({ length: 7 }, (_, idx) => {
      const d = new Date(start);
      d.setDate(start.getDate() + idx);
      return d;
    });
  }, [cursorDate]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const gridFirst = monthCells[0] || new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
      const gridLast = monthCells[monthCells.length - 1] || new Date(cursorDate.getFullYear(), cursorDate.getMonth() + 1, 7);
      const startIso = toIsoDate(gridFirst);
      const endDate = new Date(gridLast);
      endDate.setDate(endDate.getDate() + 14);
      const endIso = toIsoDate(endDate);

      const qs = `start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`;
      const [ovRes, occRes] = await Promise.all([
        fetch(getApi(`/api/calendar/overview?${qs}`)),
        fetch(getApi('/api/calendar/occasions')).catch(() => null),
      ]);
      if (!ovRes.ok) throw new Error(`HTTP ${ovRes.status}`);
      const ov = await ovRes.json();
      setEvents(Array.isArray(ov?.events) ? ov.events : []);
      setReminders(Array.isArray(ov?.reminders) ? ov.reminders : []);
      if (occRes && occRes.ok) {
        const occData = await occRes.json();
        setOccasions(Array.isArray(occData?.occasions) ? occData.occasions : Array.isArray(ov?.occasions) ? ov.occasions : []);
      } else if (Array.isArray(ov?.occasions)) {
        setOccasions(ov.occasions);
      }
      setError('');
    } catch (e: any) {
      setError(e?.message || L('Impossibile caricare il calendario', 'Unable to load calendar'));
    } finally {
      setLoading(false);
    }
  }, [getApi, L, monthCells, cursorDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEventItem[]> = {};
    for (const ev of events) {
      const dayKey = (ev.start_at || '').slice(0, 10);
      if (!dayKey) continue;
      if (!map[dayKey]) map[dayKey] = [];
      map[dayKey].push(ev);
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => (a.start_at || '').localeCompare(b.start_at || ''));
    }
    return map;
  }, [events]);

  const occasionsByMonthDay = useMemo(() => {
    const map: Record<string, OccasionPersonItem[]> = {};
    for (const occ of occasions) {
      const md = (occ.month_day || '').trim();
      if (!md) continue;
      if (!map[md]) map[md] = [];
      map[md].push(occ);
    }
    return map;
  }, [occasions]);

  const openComposerForDate = (isoDate: string, hour = '09:00') => {
    const endHour = `${String(Math.min(23, Number(hour.slice(0, 2)) + 1)).padStart(2, '0')}:00`;
    setSelectedIso(isoDate);
    setEvForm(prev => ({
      ...prev,
      start_at: `${isoDate}T${hour}`,
      end_at: `${isoDate}T${endHour}`,
    }));
    setComposerOpen(true);
  };

  const navigatePeriod = (delta: number) => {
    if (viewMode === 'week') {
      const next = new Date(cursorDate);
      next.setDate(next.getDate() + delta * 7);
      setCursorDate(next);
      setSelectedIso(toIsoDate(next));
    } else {
      const next = new Date(cursorDate.getFullYear(), cursorDate.getMonth() + delta, 1);
      setCursorDate(next);
      setSelectedIso(toIsoDate(next));
    }
  };

  const goToday = () => {
    const now = new Date();
    setCursorDate(now);
    setSelectedIso(toIsoDate(now));
  };

  const handleCreateEvent = async () => {
    if (!evForm.title.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi('/api/calendar/events'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: evForm.title.trim(),
          start_at: evForm.start_at,
          end_at: evForm.end_at,
          location: evForm.location.trim(),
          category: evForm.category,
          recurrence: evForm.recurrence,
          reminder_minutes: Number(evForm.reminder_minutes) || 30,
          dress_code: evForm.dress_code,
          energy_cost: Number(evForm.energy_cost) || 2,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      const createdDay = evForm.start_at.slice(0, 10) || selectedIso;
      setSelectedIso(createdDay);
      setEvForm(prev => ({ ...prev, title: '', location: '' }));
      setComposerOpen(false);
      setNotice(L('Evento aggiunto al calendario.', 'Event added to calendar.'));
      await load();
    } catch (e: any) {
      setError(e?.message || L('Errore creazione evento', 'Failed to create event'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(getApi(`/api/calendar/events/${encodeURIComponent(id)}`), { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await load();
    } catch (e: any) {
      setError(e?.message || L('Errore eliminazione evento', 'Failed to delete event'));
    } finally {
      setBusy(false);
    }
  };

  const handleImportIcs = async (rawContent: string) => {
    if (!rawContent.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi('/api/calendar/ics/import'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ics_text: rawContent }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      setNotice(L(`Importati ${data?.imported ?? 0} eventi (.ics).`, `Imported ${data?.imported ?? 0} events (.ics).`));
      setIcsText('');
      setIcsOpen(false);
      await load();
    } catch (e: any) {
      setError(e?.message || L('Importazione .ics non riuscita', '.ics import failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleExportIcs = async () => {
    try {
      const res = await fetch(getApi('/api/calendar/ics/export'));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'omniko-calendar.ics';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e?.message || L('Export .ics non riuscito', '.ics export failed'));
    }
  };

  const handleGoogleSync = async () => {
    if (localOnly) {
      setError(L('Sync Google bloccato in modalità Local-Only.', 'Google sync is blocked in Local-Only mode.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi('/api/calendar/google/sync'), { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      setNotice(L(`Sincronizzati ${data?.imported ?? 0} eventi da Google.`, `Synced ${data?.imported ?? 0} Google events.`));
      await load();
    } catch (e: any) {
      setError(e?.message || L('Google Calendar non disponibile', 'Google Calendar unavailable'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOccasion = async () => {
    if (!occForm.person_name.trim() || !occForm.month_day.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi('/api/calendar/occasions'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          person_name: occForm.person_name.trim(),
          relationship: occForm.relationship,
          occasion_type: occForm.occasion_type,
          month_day: occForm.month_day.trim(),
          lead_days: Number(occForm.lead_days) || 14,
          interests: occForm.interests.split(',').map(s => s.trim()).filter(Boolean),
          budget_hint: occForm.budget_hint.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      setOccForm(prev => ({ ...prev, person_name: '', month_day: '', interests: '', budget_hint: '' }));
      await load();
    } catch (e: any) {
      setError(e?.message || L('Errore salvataggio ricorrenza', 'Failed to save occasion'));
    } finally {
      setBusy(false);
    }
  };

  const handleSuggestGifts = async (occId: string) => {
    setBusy(true);
    try {
      const res = await fetch(getApi(`/api/calendar/occasions/${encodeURIComponent(occId)}/suggest-gifts`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      const rawIdeas = Array.isArray(data?.ideas) ? data.ideas : Array.isArray(data?.gift_ideas) ? data.gift_ideas : [];
      const normIdeas = rawIdeas
        .map((it: any) =>
          typeof it === 'string'
            ? { title: it }
            : { title: String(it?.title || ''), rationale: String(it?.rationale || ''), source: String(it?.source || '') },
        )
        .filter((it: any) => it.title);

      const rawEvidence = Array.isArray(data?.evidence)
        ? data.evidence
        : Array.isArray(data?.evidence_snippets)
          ? data.evidence_snippets
          : [];
      const normSnippets = rawEvidence
        .map((ev: any) =>
          typeof ev === 'string'
            ? { snippet: ev }
            : { snippet: String(ev?.snippet || ''), date: String(ev?.date || ''), source: String(ev?.source || '') },
        )
        .filter((ev: any) => ev.snippet);

      setGiftEvidence(prev => ({
        ...prev,
        [occId]: { ideas: normIdeas, snippets: normSnippets },
      }));
      await load();
    } catch (e: any) {
      setError(e?.message || L('Impossibile generare idee regalo', 'Unable to suggest gift ideas'));
    } finally {
      setBusy(false);
    }
  };

  const weekdayHeaders = useMemo(
    () =>
      lang === 'it'
        ? ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']
        : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    [lang],
  );

  const periodTitle = useMemo(() => {
    if (viewMode === 'week') {
      const first = weekCells[0];
      const last = weekCells[6];
      return `${first.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} – ${last.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    const raw = cursorDate.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [cursorDate, locale, viewMode, weekCells]);

  const selectedDayEvents = eventsByDate[selectedIso] || [];
  const selectedDayOccasions = occasionsByMonthDay[selectedIso.slice(5)] || [];
  const selectedDateLabel = useMemo(() => {
    const d = parseIsoDate(selectedIso);
    const str = d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
    return str.charAt(0).toUpperCase() + str.slice(1);
  }, [selectedIso, locale]);

  return (
    <div className="flex-1 overflow-y-auto min-h-0 px-3 sm:px-6 md:px-8 py-5 pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* Top Google-Calendar-Style Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2">
              <span
                className="h-9 w-9 rounded-xl border border-[#ECE9E2] flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
              >
                <Calendar className="h-4 w-4" />
              </span>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-zinc-900">
                {periodTitle}
              </h1>
            </div>

            {viewMode !== 'occasions' && (
              <div className="inline-flex items-center gap-1 ml-1">
                <button
                  type="button"
                  onClick={goToday}
                  className="px-3 py-1.5 rounded-full text-xs font-semibold border border-[#ECE9E2] bg-white hover:bg-[#F3F1EA] text-zinc-800 cursor-pointer"
                >
                  {L('Oggi', 'Today')}
                </button>
                <button
                  type="button"
                  onClick={() => navigatePeriod(-1)}
                  className="h-8 w-8 rounded-full inline-flex items-center justify-center hover:bg-[#F3F1EA] text-zinc-700 cursor-pointer"
                  aria-label={L('Periodo precedente', 'Previous period')}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigatePeriod(1)}
                  className="h-8 w-8 rounded-full inline-flex items-center justify-center hover:bg-[#F3F1EA] text-zinc-700 cursor-pointer"
                  aria-label={L('Periodo successivo', 'Next period')}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Segmented Control */}
            <div className="inline-flex rounded-full bg-[#F3F1EA] p-0.5 border border-[#ECE9E2]">
              {(
                [
                  { id: 'month', label: L('Mese', 'Month') },
                  { id: 'week', label: L('Settimana', 'Week') },
                  { id: 'agenda', label: L('Agenda', 'Schedule') },
                  { id: 'occasions', label: L('Ricorrenze', 'Occasions') },
                ] as const
              ).map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === m.id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => openComposerForDate(selectedIso)}
              className={BTN_DARK}
            >
              <Plus className="h-3.5 w-3.5" />
              {L('Nuovo evento', 'New event')}
            </button>

            <button type="button" className={BTN_SOFT} onClick={() => setIcsOpen(v => !v)} title="Import .ics">
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">.ics</span>
            </button>
            <button type="button" className={BTN_SOFT} onClick={() => void handleExportIcs()} title="Export .ics">
              <Download className="h-3.5 w-3.5" />
            </button>
            {proAvailable && !localOnly && (
              <button type="button" className={BTN_SOFT} onClick={() => void handleGoogleSync()} disabled={busy} title="Google Calendar Sync">
                <CloudDownload className="h-3.5 w-3.5" />
              </button>
            )}
            <button type="button" className={BTN_SOFT} onClick={() => void load()} disabled={loading || busy} title={L('Aggiorna', 'Refresh')}>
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

        {reminders.length > 0 && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-900">
            <Bell className="h-4 w-4 text-amber-700 shrink-0" />
            <span className="truncate">
              <strong>{L('In arrivo:', 'Coming up:')}</strong>{' '}
              {reminders.slice(0, 3).map(r => `${r.title} (${r.start_at.slice(11, 16)})`).join(' · ')}
            </span>
          </div>
        )}

        {/* ICS Import Drawer */}
        {icsOpen && (
          <div className={`${CARD} p-4 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-900">{L('Importa calendario .ics (Apple / Google / Outlook)', 'Import .ics calendar (Apple / Google / Outlook)')}</h2>
              <button type="button" onClick={() => setIcsOpen(false)} className="text-zinc-500 cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="flex items-center gap-2">
              <label className={`${BTN_SOFT} cursor-pointer`}>
                <Upload className="h-3.5 w-3.5" /> {L('Scegli file .ics', 'Choose .ics file')}
                <input
                  type="file"
                  accept=".ics,text/calendar"
                  className="hidden"
                  onChange={async e => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const txt = await f.text();
                      await handleImportIcs(txt);
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            <textarea
              rows={3}
              value={icsText}
              onChange={e => setIcsText(e.target.value)}
              placeholder="BEGIN:VCALENDAR..."
              className={`${INPUT} font-mono text-xs`}
            />
            <div className="flex justify-end">
              <button type="button" className={BTN_DARK} disabled={busy || !icsText.trim()} onClick={() => void handleImportIcs(icsText)}>
                {L('Importa eventi', 'Import events')}
              </button>
            </div>
          </div>
        )}

        {/* Event Composer Modal / Card */}
        {composerOpen && (
          <div className={`${CARD} p-4 space-y-3 border-2`} style={{ borderColor: 'var(--ol-accent)' }}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                <Plus className="h-4 w-4" style={{ color: 'var(--ol-accent)' }} />
                {L('Nuovo impegno', 'New event')}
              </h2>
              <button type="button" onClick={() => setComposerOpen(false)} className="p-1 rounded-lg text-zinc-500 hover:bg-[#F3F1EA] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <input
                autoFocus
                className={`${INPUT} sm:col-span-2`}
                placeholder={L('Aggiungi titolo (es. Palestra, Call cliente, Cena)...', 'Add title (e.g. Gym, Client call, Dinner)...')}
                value={evForm.title}
                onChange={e => setEvForm({ ...evForm, title: e.target.value })}
                onKeyDown={e => {
                  if (e.key === 'Enter' && evForm.title.trim()) void handleCreateEvent();
                }}
              />
              <input
                className={INPUT}
                type="datetime-local"
                value={evForm.start_at}
                onChange={e => setEvForm({ ...evForm, start_at: e.target.value })}
              />
              <input
                className={INPUT}
                type="datetime-local"
                value={evForm.end_at}
                onChange={e => setEvForm({ ...evForm, end_at: e.target.value })}
              />
              <input
                className={INPUT}
                placeholder={L('Luogo (opzionale)', 'Location (optional)')}
                value={evForm.location}
                onChange={e => setEvForm({ ...evForm, location: e.target.value })}
              />
              <select className={INPUT} value={evForm.category} onChange={e => setEvForm({ ...evForm, category: e.target.value })}>
                <option value="general">{L('Generale', 'General')}</option>
                <option value="work">{L('Lavoro', 'Work')}</option>
                <option value="fitness">{L('Sport / Palestra', 'Fitness / Gym')}</option>
                <option value="music">{L('Musica / Prove', 'Music / Rehearsal')}</option>
                <option value="social">{L('Sociale / Uscita', 'Social')}</option>
                <option value="formal">{L('Formale', 'Formal')}</option>
                <option value="travel">{L('Viaggio', 'Travel')}</option>
              </select>
              <select className={INPUT} value={evForm.recurrence} onChange={e => setEvForm({ ...evForm, recurrence: e.target.value })}>
                <option value="">{L('Non si ripete', 'Does not repeat')}</option>
                <option value="daily">{L('Ogni giorno', 'Daily')}</option>
                <option value="weekly">{L('Ogni settimana', 'Weekly')}</option>
                <option value="monthly">{L('Ogni mese', 'Monthly')}</option>
                <option value="yearly">{L('Ogni anno', 'Yearly')}</option>
              </select>
              <select className={INPUT} value={evForm.dress_code} onChange={e => setEvForm({ ...evForm, dress_code: e.target.value })}>
                <option value="">{L('Outfit: Automatico', 'Outfit: Auto')}</option>
                <option value="casual">Casual</option>
                <option value="smart_casual">Smart Casual</option>
                <option value="formal">{L('Formale', 'Formal')}</option>
                <option value="sport">Sport</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-3 text-xs text-zinc-600">
                <label className="flex items-center gap-1.5">
                  <span>{L('Promemoria (min):', 'Reminder (min):')}</span>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={evForm.reminder_minutes}
                    onChange={e => setEvForm({ ...evForm, reminder_minutes: e.target.value })}
                    className="w-16 rounded-lg border border-[#ECE9E2] bg-[#FBFAF7] px-2 py-1 text-xs text-zinc-900"
                  />
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className={BTN_SOFT} onClick={() => setComposerOpen(false)}>
                  {L('Annulla', 'Cancel')}
                </button>
                <button type="button" className={BTN_DARK} disabled={busy || !evForm.title.trim()} onClick={() => void handleCreateEvent()}>
                  <Plus className="h-3.5 w-3.5" /> {L('Salva evento', 'Save event')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 1: MONTH GRID (Google Calendar 7x6 Grid + Day Side Panel) */}
        {viewMode === 'month' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className={`${CARD} lg:col-span-8 xl:col-span-9 overflow-hidden`}>
              {/* Weekday Header Row */}
              <div className="grid grid-cols-7 border-b border-[#ECE9E2] bg-[#FBFAF7]">
                {weekdayHeaders.map(day => (
                  <div key={day} className="py-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {day}
                  </div>
                ))}
              </div>

              {/* 42 Day Cells (6 rows x 7 cols) */}
              <div className="grid grid-cols-7 divide-x divide-y divide-[#ECE9E2]">
                {monthCells.map(cell => {
                  const iso = toIsoDate(cell);
                  const isCurrentMonth = cell.getMonth() === cursorDate.getMonth();
                  const isToday = iso === todayIso;
                  const isSelected = iso === selectedIso;
                  const dayEvents = eventsByDate[iso] || [];
                  const dayOccs = occasionsByMonthDay[iso.slice(5)] || [];
                  const totalItems = dayEvents.length + dayOccs.length;

                  return (
                    <div
                      key={iso}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedIso(iso)}
                      onDoubleClick={() => openComposerForDate(iso)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedIso(iso);
                        }
                      }}
                      className={`group min-h-[88px] sm:min-h-[108px] p-1.5 sm:p-2 flex flex-col gap-1 transition-colors cursor-pointer select-none ${
                        isSelected
                          ? 'bg-[#F3F1EA]'
                          : isCurrentMonth
                            ? 'bg-white hover:bg-[#FBFAF7]'
                            : 'bg-[#FBFAF7] opacity-60 hover:opacity-90'
                      }`}
                      style={isSelected ? { boxShadow: 'inset 0 0 0 1.5px var(--ol-accent)' } : undefined}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                            isToday
                              ? 'ol-btn-primary shadow-xs'
                              : isCurrentMonth
                                ? 'text-zinc-900'
                                : 'text-zinc-400'
                          }`}
                        >
                          {cell.getDate()}
                        </span>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            openComposerForDate(iso);
                          }}
                          title={L('Aggiungi evento qui', 'Add event on this day')}
                          className="opacity-0 group-hover:opacity-100 h-5 w-5 rounded-md inline-flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-[#ECE9E2] transition-opacity cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      <div className="space-y-1 overflow-hidden">
                        {dayOccs.slice(0, 1).map(occ => (
                          <div
                            key={`occ-${occ.id}`}
                            className="truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium border bg-rose-50 text-rose-800 border-rose-200"
                            title={`${occ.person_name} (${occ.occasion_type})`}
                          >
                            🎂 {occ.person_name}
                          </div>
                        ))}
                        {dayEvents.slice(0, dayOccs.length > 0 ? 2 : 3).map(ev => {
                          const timeLabel = (ev.start_at || '').slice(11, 16);
                          return (
                            <div
                              key={`${ev.id}-${ev.start_at}`}
                              className={`truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium border flex items-center gap-1 ${categoryChipClass(ev.category)}`}
                              title={`${timeLabel ? `${timeLabel} ` : ''}${ev.title}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${categoryDotClass(ev.category)}`} />
                              {timeLabel && <span className="font-mono opacity-75 shrink-0 hidden sm:inline">{timeLabel}</span>}
                              <span className="truncate">{ev.title}</span>
                            </div>
                          );
                        })}
                        {totalItems > 3 && (
                          <div className="text-[10px] font-semibold text-zinc-500 px-1">
                            +{totalItems - 3} {L('altri', 'more')}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Inspector Side Card */}
            <div className={`${CARD} lg:col-span-4 xl:col-span-3 p-4 space-y-3`}>
              <div className="flex items-center justify-between gap-2 border-b border-[#ECE9E2] pb-2.5">
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-semibold text-zinc-500">
                    {selectedIso === todayIso ? L('Oggi', 'Today') : selectedIso}
                  </div>
                  <h2 className="text-sm font-semibold text-zinc-900">{selectedDateLabel}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => openComposerForDate(selectedIso)}
                  className={BTN_DARK}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {L('Aggiungi', 'Add')}
                </button>
              </div>

              {selectedDayOccasions.length > 0 && (
                <div className="space-y-1.5">
                  {selectedDayOccasions.map(occ => (
                    <div
                      key={occ.id}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 flex items-center justify-between gap-2"
                    >
                      <span>🎂 <strong>{occ.person_name}</strong> · {occ.occasion_type}</span>
                      <button
                        type="button"
                        onClick={() => setViewMode('occasions')}
                        className="text-[11px] font-semibold underline cursor-pointer shrink-0"
                      >
                        {L('Regali', 'Gifts')}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {selectedDayEvents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#ECE9E2] bg-[#FBFAF7] px-3.5 py-6 text-center space-y-2">
                  <p className="text-xs text-zinc-500">
                    {L('Nessun impegno in questo giorno.', 'No events scheduled on this day.')}
                  </p>
                  <button
                    type="button"
                    onClick={() => openComposerForDate(selectedIso)}
                    className={BTN_SOFT}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {L('Pianifica impegno', 'Schedule event')}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedDayEvents.map(ev => (
                    <div
                      key={`${ev.id}-${ev.start_at}`}
                      className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] p-3 space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`h-2 w-2 rounded-full shrink-0 ${categoryDotClass(ev.category)}`} />
                          <span className="text-xs font-semibold text-zinc-900 truncate">{ev.title}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEvent(ev.id)}
                          className="p-1 rounded-md text-zinc-400 hover:text-red-600 cursor-pointer shrink-0"
                          title={L('Elimina', 'Delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="h-3 w-3" />
                          {(ev.start_at || '').slice(11, 16)}
                          {ev.end_at ? `–${ev.end_at.slice(11, 16)}` : ''}
                        </span>
                        {ev.location && (
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="h-3 w-3" />
                            {ev.location}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] border ${categoryChipClass(ev.category)}`}>
                          {ev.category}
                        </span>
                        {ev.dress_code && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200">
                            {ev.dress_code}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* VIEW 2: WEEK GRID (7 Day Columns) */}
        {viewMode === 'week' && (
          <div className={`${CARD} overflow-x-auto`}>
            <div className="grid grid-cols-7 min-w-[780px] divide-x divide-[#ECE9E2]">
              {weekCells.map((cell, idx) => {
                const iso = toIsoDate(cell);
                const isToday = iso === todayIso;
                const dayEvents = eventsByDate[iso] || [];
                const dayOccs = occasionsByMonthDay[iso.slice(5)] || [];
                return (
                  <div key={iso} className="min-h-[380px] flex flex-col">
                    <div className="p-3 border-b border-[#ECE9E2] bg-[#FBFAF7] flex items-center justify-between">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider font-semibold text-zinc-500">
                          {weekdayHeaders[idx]}
                        </div>
                        <div
                          className={`mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
                            isToday ? 'ol-btn-primary' : 'text-zinc-900'
                          }`}
                        >
                          {cell.getDate()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openComposerForDate(iso)}
                        className="h-7 w-7 rounded-full hover:bg-[#ECE9E2] inline-flex items-center justify-center text-zinc-600 cursor-pointer"
                        title={L('Aggiungi evento', 'Add event')}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="p-2 space-y-2 flex-1">
                      {dayOccs.map(occ => (
                        <div
                          key={occ.id}
                          className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-[11px] font-medium text-rose-800"
                        >
                          🎂 {occ.person_name}
                        </div>
                      ))}
                      {dayEvents.length === 0 && dayOccs.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => openComposerForDate(iso)}
                          className="w-full h-full min-h-[120px] rounded-xl border border-dashed border-transparent hover:border-[#ECE9E2] text-[11px] text-zinc-400 hover:text-zinc-600 transition-colors cursor-pointer"
                        >
                          + {L('Aggiungi', 'Add')}
                        </button>
                      ) : (
                        dayEvents.map(ev => (
                          <div
                            key={`${ev.id}-${ev.start_at}`}
                            className={`rounded-xl border p-2 text-xs space-y-1 ${categoryChipClass(ev.category)}`}
                          >
                            <div className="flex items-start justify-between gap-1">
                              <span className="font-semibold leading-snug">{ev.title}</span>
                              <button
                                type="button"
                                onClick={() => void handleDeleteEvent(ev.id)}
                                className="opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="text-[10px] font-mono opacity-80">
                              {(ev.start_at || '').slice(11, 16)}
                              {ev.end_at ? `–${ev.end_at.slice(11, 16)}` : ''}
                            </div>
                            {ev.location && <div className="text-[10px] truncate opacity-80">📍 {ev.location}</div>}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* VIEW 3: AGENDA LIST */}
        {viewMode === 'agenda' && (
          <div className={`${CARD} divide-y divide-[#ECE9E2]`}>
            {events.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">
                <List className="h-6 w-6 mx-auto mb-2 text-zinc-400" />
                {L('Nessun evento in questo periodo. Usa "+ Nuovo evento" o importa un file .ics.', 'No events in this period. Click "+ New event" or import an .ics file.')}
              </div>
            ) : (
              events.map(ev => (
                <div key={`${ev.id}-${ev.start_at}`} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`h-2.5 w-2.5 rounded-full ${categoryDotClass(ev.category)}`} />
                      <span className="font-semibold text-sm text-zinc-900">{ev.title}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${categoryChipClass(ev.category)}`}>
                        {ev.category}
                      </span>
                      {ev.recurrence && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
                          <Repeat className="h-3 w-3" /> {ev.recurrence}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-500">
                      {ev.start_at.replace('T', ' ').slice(0, 16)}
                      {ev.end_at ? ` → ${ev.end_at.replace('T', ' ').slice(0, 16)}` : ''}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteEvent(ev.id)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-[#F3F1EA] cursor-pointer"
                    title={L('Elimina', 'Delete')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* VIEW 4: OCCASIONS & GIFT IDEAS */}
        {viewMode === 'occasions' && (
          <div className="space-y-4">
            <div className={`${CARD} p-4 space-y-3`}>
              <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                <Gift className="h-4 w-4 text-rose-500" />
                {L('Nuova ricorrenza o compleanno', 'New occasion or birthday')}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <input
                  className={INPUT}
                  placeholder={L('Nome persona', 'Person name')}
                  value={occForm.person_name}
                  onChange={e => setOccForm({ ...occForm, person_name: e.target.value })}
                />
                <input
                  className={INPUT}
                  placeholder={L('Data MM-DD (es. 05-14)', 'Date MM-DD (e.g. 05-14)')}
                  value={occForm.month_day}
                  onChange={e => setOccForm({ ...occForm, month_day: e.target.value })}
                />
                <select className={INPUT} value={occForm.occasion_type} onChange={e => setOccForm({ ...occForm, occasion_type: e.target.value })}>
                  <option value="birthday">{L('Compleanno', 'Birthday')}</option>
                  <option value="anniversary">{L('Anniversario', 'Anniversary')}</option>
                  <option value="milestone">{L('Traguardo', 'Milestone')}</option>
                  <option value="custom">{L('Altro', 'Custom')}</option>
                </select>
                <select className={INPUT} value={occForm.relationship} onChange={e => setOccForm({ ...occForm, relationship: e.target.value })}>
                  <option value="friend">{L('Amico/a', 'Friend')}</option>
                  <option value="family">{L('Famiglia', 'Family')}</option>
                  <option value="partner">{L('Partner', 'Partner')}</option>
                  <option value="colleague">{L('Collega', 'Colleague')}</option>
                  <option value="client">{L('Cliente', 'Client')}</option>
                </select>
                <input
                  className={INPUT}
                  placeholder={L('Interessi (separati da virgola)', 'Interests (comma-separated)')}
                  value={occForm.interests}
                  onChange={e => setOccForm({ ...occForm, interests: e.target.value })}
                />
                <input
                  className={INPUT}
                  placeholder={L('Budget indicativo (es. €40)', 'Budget hint (e.g. $40)')}
                  value={occForm.budget_hint}
                  onChange={e => setOccForm({ ...occForm, budget_hint: e.target.value })}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  className={BTN_DARK}
                  disabled={busy || !occForm.person_name.trim() || !occForm.month_day.trim()}
                  onClick={() => void handleCreateOccasion()}
                >
                  <Plus className="h-3.5 w-3.5" /> {L('Salva ricorrenza', 'Save occasion')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {occasions.map(o => {
                const extra = giftEvidence[o.id];
                const ideas = extra?.ideas?.length
                  ? extra.ideas
                  : (o.gift_ideas || []).map(title => ({ title, rationale: '', source: '' }));
                const snippets = extra?.snippets || [];
                return (
                  <div key={o.id} className={`${CARD} p-4 space-y-2.5`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-zinc-900">🎂 {o.person_name}</div>
                        <div className="text-xs text-zinc-500">
                          {o.occasion_type} · {o.month_day} · {o.relationship}
                          {o.days_until !== undefined ? ` · ${L('tra', 'in')} ${o.days_until}d` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleSuggestGifts(o.id)}
                        disabled={busy}
                        className={BTN_SOFT}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-rose-500" /> {L('Idee regalo', 'Gift ideas')}
                      </button>
                    </div>
                    {o.interests?.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {o.interests.map(tag => (
                          <span key={tag} className="px-2 py-0.5 rounded-full text-[10px] bg-[#F3F1EA] text-zinc-700">
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                    {ideas.length > 0 && (
                      <ul className="space-y-1.5 text-xs text-zinc-700 bg-[#FBFAF7] border border-[#ECE9E2] rounded-xl p-2.5">
                        {ideas.map((idea, idx) => (
                          <li key={idx}>
                            <div className="font-medium text-zinc-900">• {idea.title}</div>
                            {idea.rationale && (
                              <div className="text-[11px] text-zinc-500 pl-2.5">{idea.rationale}</div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {snippets.length > 0 && (
                      <div className="text-[11px] text-zinc-500 italic">
                        {L('Dalla memoria locale:', 'From local memory:')}{' '}
                        {snippets[0].date ? `[${snippets[0].date}] ` : ''}
                        {snippets[0].snippet}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
