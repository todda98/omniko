import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Edit3,
  FileText,
  Lightbulb,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { DailyJournalEntry, IndirectSignalSnapshot } from '../types';

interface JournalViewProps {
  getApi: ApiUrlResolver;
}

interface JournalNoteItem {
  id: string;
  kind: 'idea' | 'note' | 'reflection';
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  created_at: string;
  updated_at: string;
}

type FilterMode = 'all' | 'idea' | 'note' | 'daily';

const CARD = 'bg-white border border-[#ECE9E2] rounded-2xl shadow-[0_1px_2px_rgba(16,16,16,0.03)]';
const INPUT = 'rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-sm text-zinc-900 outline-none focus:border-[var(--ol-accent)] w-full';
const BTN = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50';
const BTN_DARK = `${BTN} bg-zinc-900 text-white hover:bg-zinc-800`;
const BTN_SOFT = `${BTN} bg-[#F3F1EA] text-zinc-700 hover:bg-[#ECE9E2] border border-[#ECE9E2]`;

const QUICK_TAGS = ['idea', 'progetto', 'lavoro', 'personale', 'obiettivo'];

export function JournalView({ getApi }: JournalViewProps) {
  const { L, lang } = useI18n();
  const [entries, setEntries] = useState<DailyJournalEntry[]>([]);
  const [notes, setNotes] = useState<JournalNoteItem[]>([]);
  const [todaySignals, setTodaySignals] = useState<IndirectSignalSnapshot | null>(null);
  const [indices, setIndices] = useState<{ readiness_index?: number; rhythm_index?: number; load_index?: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Quick Idea / Note Composer
  const [noteKind, setNoteKind] = useState<'idea' | 'note' | 'reflection'>('idea');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteTags, setNoteTags] = useState<string[]>(['idea']);

  // Search & Filter
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Editing existing note or daily entry
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteForm, setEditNoteForm] = useState({ title: '', content: '', tags: '' });

  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editEntryForm, setEditEntryForm] = useState({
    title: '',
    user_notes: '',
    summary_md: '',
    mood_score: '4',
    energy_score: '4',
    tags: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(getApi('/api/journal/overview?days=30'));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setEntries(Array.isArray(data?.entries) ? data.entries : []);
      setNotes(Array.isArray(data?.notes) ? data.notes : []);
      setTodaySignals(data?.today_signals || data?.signals || null);
      setIndices(data?.indices || null);
      setError('');
    } catch (e: any) {
      setError(e?.message || L('Impossibile caricare il diario', 'Unable to load journal'));
    } finally {
      setLoading(false);
    }
  }, [getApi, L]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleQuickTag = (tag: string) => {
    setNoteTags(prev => (prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]));
  };

  const handleCreateNote = async () => {
    if (!noteContent.trim() && !noteTitle.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi('/api/journal/notes'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: noteKind,
          title: noteTitle.trim(),
          content: (noteContent.trim() || noteTitle.trim()),
          tags: noteTags,
          pinned: false,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      setNoteTitle('');
      setNoteContent('');
      setNotice(
        noteKind === 'idea'
          ? L('Idea salvata nel tuo taccuino locale.', 'Idea saved to your local notebook.')
          : L('Nota salvata.', 'Note saved.'),
      );
      await load();
    } catch (e: any) {
      setError(e?.message || L('Errore salvataggio nota', 'Failed to save note'));
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePin = async (note: JournalNoteItem) => {
    setBusy(true);
    try {
      await fetch(getApi(`/api/journal/notes/${encodeURIComponent(note.id)}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pinned: !note.pinned }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNoteEdit = async (noteId: string) => {
    setBusy(true);
    try {
      const res = await fetch(getApi(`/api/journal/notes/${encodeURIComponent(noteId)}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editNoteForm.title.trim(),
          content: editNoteForm.content.trim(),
          tags: editNoteForm.tags.split(',').map(s => s.trim()).filter(Boolean),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setEditingNoteId(null);
      await load();
    } catch (e: any) {
      setError(e?.message || L('Salvataggio fallito', 'Failed to save note'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    setBusy(true);
    try {
      const res = await fetch(getApi(`/api/journal/notes/${encodeURIComponent(noteId)}`), { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await load();
    } catch (e: any) {
      setError(e?.message || L('Eliminazione fallita', 'Delete failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateToday = async (overwrite = false) => {
    setBusy(true);
    setError('');
    try {
      const today = new Date().toISOString().slice(0, 10);
      const res = await fetch(
        getApi(`/api/journal/generate?date=${encodeURIComponent(today)}&lang=${encodeURIComponent(lang)}&overwrite=${overwrite ? 'true' : 'false'}`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ date: today, lang, overwrite }),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      setNotice(L('Sintesi della giornata aggiunta al diario.', 'Daily reflection added to your journal.'));
      await load();
    } catch (e: any) {
      setError(e?.message || L('Generazione diario fallita', 'Journal generation failed'));
    } finally {
      setBusy(false);
    }
  };

  const startEditEntry = (entry: DailyJournalEntry) => {
    setEditingEntryId(entry.id);
    setEditEntryForm({
      title: entry.title || '',
      user_notes: entry.user_notes || '',
      summary_md: entry.summary_md || '',
      mood_score: String(entry.mood_score ?? 4),
      energy_score: String(entry.energy_score ?? 4),
      tags: (entry.tags || []).join(', '),
    });
  };

  const handleSaveEntryEdit = async (entryId: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi(`/api/journal/entries/${encodeURIComponent(entryId)}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editEntryForm.title.trim(),
          user_notes: editEntryForm.user_notes,
          summary_md: editEntryForm.summary_md,
          mood_score: Number(editEntryForm.mood_score) || null,
          energy_score: Number(editEntryForm.energy_score) || null,
          tags: editEntryForm.tags.split(',').map(s => s.trim()).filter(Boolean),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
      setEditingEntryId(null);
      setNotice(L('Pagina del diario aggiornata.', 'Journal entry updated.'));
      await load();
    } catch (e: any) {
      setError(e?.message || L('Salvataggio fallito', 'Failed to save entry'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    setBusy(true);
    try {
      const res = await fetch(getApi(`/api/journal/entries/${encodeURIComponent(entryId)}`), {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await load();
    } catch (e: any) {
      setError(e?.message || L('Eliminazione fallita', 'Delete failed'));
    } finally {
      setBusy(false);
    }
  };

  const rhythmScore =
    typeof indices?.rhythm_index === 'number'
      ? Math.round(indices.rhythm_index)
      : typeof todaySignals?.rhythm_index === 'number'
        ? Math.round(todaySignals.rhythm_index)
        : null;

  const q = searchQuery.trim().toLowerCase();
  const filteredNotes = useMemo(() => {
    if (filterMode === 'daily') return [];
    return notes.filter(n => {
      if (filterMode === 'idea' && n.kind !== 'idea') return false;
      if (filterMode === 'note' && n.kind === 'idea') return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.tags.some(t => t.toLowerCase().includes(q))
      );
    });
  }, [notes, filterMode, q]);

  const filteredEntries = useMemo(() => {
    if (filterMode === 'idea' || filterMode === 'note') return [];
    return entries.filter(e => {
      if (!q) return true;
      return (
        (e.title || '').toLowerCase().includes(q) ||
        (e.user_notes || '').toLowerCase().includes(q) ||
        (e.summary_md || '').toLowerCase().includes(q) ||
        (e.tags || []).some(t => t.toLowerCase().includes(q))
      );
    });
  }, [entries, filterMode, q]);

  return (
    <div className="flex-1 overflow-y-auto min-h-0 px-3 sm:px-6 md:px-8 py-5 pb-24 md:pb-8">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 flex items-center gap-2">
              <span
                className="h-8 w-8 rounded-xl border border-[#ECE9E2] inline-flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--ol-mint)', color: 'var(--ol-accent)' }}
              >
                <BookOpen className="h-4 w-4" />
              </span>
              {L('Diario & Idee', 'Journal & Ideas')}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 mt-1">
              {L(
                'Taccuino personale 100% locale per catturare idee al volo, appunti, progetti e riflessioni della giornata.',
                '100% local personal notebook to capture quick ideas, notes, project sparks, and daily reflections.',
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {rhythmScore !== null && (
              <span className="px-3 py-1 rounded-full text-xs font-medium bg-[#F3F1EA] text-zinc-700 border border-[#ECE9E2]">
                {L('Ritmo giornata', 'Daily rhythm')}: <strong>{rhythmScore}/100</strong>
              </span>
            )}
            <button type="button" className={BTN_SOFT} disabled={busy} onClick={() => void handleGenerateToday(false)}>
              <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--ol-accent)' }} />
              {L('Sintesi giornata', 'Daily recap')}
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

        {/* QUICK CAPTURE COMPOSER (Ideas, Notes, Reflections) */}
        <div className={`${CARD} p-4 sm:p-5 space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-full bg-[#F3F1EA] p-0.5 border border-[#ECE9E2]">
              {(
                [
                  { id: 'idea', label: L('💡 Idea', '💡 Idea') },
                  { id: 'note', label: L('📝 Appunto', '📝 Note') },
                  { id: 'reflection', label: L('🌙 Riflessione', '🌙 Reflection') },
                ] as const
              ).map(k => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => {
                    setNoteKind(k.id);
                    if (k.id === 'idea' && !noteTags.includes('idea')) setNoteTags(['idea']);
                    if (k.id !== 'idea' && noteTags.length === 1 && noteTags[0] === 'idea') setNoteTags([]);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    noteKind === k.id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-zinc-500">
              {L('Salvato privatamente sul tuo dispositivo', 'Stored privately on your device')}
            </span>
          </div>

          <input
            className={INPUT}
            placeholder={
              noteKind === 'idea'
                ? L('Titolo idea (opzionale, es. Nuova funzione app, Brano chitarra...)', 'Idea title (optional, e.g. New app concept, Guitar riff...)')
                : L('Titolo (opzionale)', 'Title (optional)')
            }
            value={noteTitle}
            onChange={e => setNoteTitle(e.target.value)}
          />

          <textarea
            rows={3}
            className={INPUT}
            placeholder={
              noteKind === 'idea'
                ? L('Scrivi qui la tua idea prima che scappi...', 'Write down your idea while it is fresh...')
                : noteKind === 'reflection'
                  ? L('Come è andata oggi? Cosa vuoi ricordare?', 'How did today go? What stood out?')
                  : L('Scrivi un appunto veloce...', 'Jot down a quick note...')
            }
            value={noteContent}
            onChange={e => setNoteContent(e.target.value)}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_TAGS.map(tag => {
                const active = noteTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleQuickTag(tag)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--ol-accent)] text-zinc-900 bg-[#F3F1EA]'
                        : 'border-[#ECE9E2] bg-[#FBFAF7] text-zinc-500 hover:text-zinc-800'
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className={BTN_DARK}
              disabled={busy || (!noteContent.trim() && !noteTitle.trim())}
              onClick={() => void handleCreateNote()}
            >
              <Plus className="h-3.5 w-3.5" />
              {noteKind === 'idea' ? L('Salva idea', 'Save idea') : L('Salva nel diario', 'Save entry')}
            </button>
          </div>
        </div>

        {/* Filter Tabs + Search */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-[#F3F1EA] p-0.5 border border-[#ECE9E2]">
            {(
              [
                { id: 'all', label: L('Tutto', 'All') },
                { id: 'idea', label: L('Idee', 'Ideas') },
                { id: 'note', label: L('Appunti', 'Notes') },
                { id: 'daily', label: L('Sintesi giorni', 'Daily recaps') },
              ] as const
            ).map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  filterMode === f.id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={L('Cerca idee o note...', 'Search ideas or notes...')}
              className="w-full rounded-full border border-[#ECE9E2] bg-white pl-8 pr-3 py-1.5 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
            />
          </div>
        </div>

        {/* Feed of Ideas, Notes & Daily Summaries */}
        <div className="space-y-3">
          {filteredNotes.map(note => {
            const isEditing = editingNoteId === note.id;
            return (
              <article key={note.id} className={`${CARD} p-4 space-y-2.5`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        note.kind === 'idea'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : note.kind === 'reflection'
                            ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                            : 'bg-[#F3F1EA] text-zinc-700 border-[#ECE9E2]'
                      }`}
                    >
                      {note.kind === 'idea' ? <Lightbulb className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
                      {note.kind === 'idea'
                        ? L('Idea', 'Idea')
                        : note.kind === 'reflection'
                          ? L('Riflessione', 'Reflection')
                          : L('Appunto', 'Note')}
                    </span>
                    {note.title && <h2 className="text-sm font-semibold text-zinc-900">{note.title}</h2>}
                    <span className="text-[11px] text-zinc-500 font-mono">
                      {note.created_at.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(note)}
                      className={`p-1.5 rounded-lg cursor-pointer ${
                        note.pinned ? 'text-amber-600 bg-amber-50' : 'text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA]'
                      }`}
                      title={note.pinned ? L('Rimuovi fissato', 'Unpin') : L('Fissa in alto', 'Pin to top')}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(note.id);
                        setEditNoteForm({
                          title: note.title,
                          content: note.content,
                          tags: (note.tags || []).join(', '),
                        });
                      }}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
                      title={L('Modifica', 'Edit')}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteNote(note.id)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-[#F3F1EA] cursor-pointer"
                      title={L('Elimina', 'Delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-2 pt-1">
                    <input
                      className={INPUT}
                      value={editNoteForm.title}
                      onChange={e => setEditNoteForm({ ...editNoteForm, title: e.target.value })}
                      placeholder={L('Titolo', 'Title')}
                    />
                    <textarea
                      rows={3}
                      className={INPUT}
                      value={editNoteForm.content}
                      onChange={e => setEditNoteForm({ ...editNoteForm, content: e.target.value })}
                    />
                    <input
                      className={INPUT}
                      value={editNoteForm.tags}
                      onChange={e => setEditNoteForm({ ...editNoteForm, tags: e.target.value })}
                      placeholder={L('Tag separati da virgola', 'Comma-separated tags')}
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" className={BTN_SOFT} onClick={() => setEditingNoteId(null)}>
                        {L('Annulla', 'Cancel')}
                      </button>
                      <button type="button" className={BTN_DARK} onClick={() => void handleSaveNoteEdit(note.id)}>
                        <Check className="h-3.5 w-3.5" /> {L('Salva', 'Save')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">{note.content}</div>
                    {note.tags?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {note.tags.map(t => (
                          <span key={t} className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F3F1EA] text-zinc-600">
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </article>
            );
          })}

          {filteredEntries.map(entry => {
            const isEditing = editingEntryId === entry.id;
            return (
              <article key={entry.id} className={`${CARD} p-4 space-y-3`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {L('Sintesi Giorno', 'Daily Recap')} · {entry.date}
                      </span>
                      <h2 className="text-sm font-semibold text-zinc-900">{entry.title || entry.date}</h2>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEditEntry(entry)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
                      title={L('Modifica', 'Edit')}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteEntry(entry.id)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-[#F3F1EA] cursor-pointer"
                      title={L('Elimina', 'Delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-2.5">
                    <input
                      className={INPUT}
                      value={editEntryForm.title}
                      onChange={e => setEditEntryForm({ ...editEntryForm, title: e.target.value })}
                    />
                    <textarea
                      rows={3}
                      className={INPUT}
                      placeholder={L('Note personali...', 'Personal notes...')}
                      value={editEntryForm.user_notes}
                      onChange={e => setEditEntryForm({ ...editEntryForm, user_notes: e.target.value })}
                    />
                    <textarea
                      rows={4}
                      className={INPUT}
                      value={editEntryForm.summary_md}
                      onChange={e => setEditEntryForm({ ...editEntryForm, summary_md: e.target.value })}
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" className={BTN_SOFT} onClick={() => setEditingEntryId(null)}>
                        {L('Annulla', 'Cancel')}
                      </button>
                      <button type="button" className={BTN_DARK} onClick={() => void handleSaveEntryEdit(entry.id)}>
                        <Check className="h-3.5 w-3.5" /> {L('Salva', 'Save')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {entry.user_notes && (
                      <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-3 text-xs text-zinc-800 whitespace-pre-wrap">
                        {entry.user_notes}
                      </div>
                    )}
                    <div className="text-xs text-zinc-700 whitespace-pre-wrap leading-relaxed">
                      {entry.summary_md}
                    </div>
                  </>
                )}
              </article>
            );
          })}

          {!loading && filteredNotes.length === 0 && filteredEntries.length === 0 && (
            <div className={`${CARD} p-8 text-center space-y-2`}>
              <Lightbulb className="h-7 w-7 mx-auto text-amber-500" />
              <p className="text-sm font-medium text-zinc-800">
                {L('Il tuo taccuino idee e diario è pronto', 'Your personal ideas & journal notebook is ready')}
              </p>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                {L(
                  'Scrivi un’idea qui sopra per non dimenticarla, oppure premi "Sintesi giornata" per creare un riepilogo automatico.',
                  'Capture an idea above before it slips away, or click "Daily recap" to generate an automatic reflection.',
                )}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
