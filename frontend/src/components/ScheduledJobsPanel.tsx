import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Loader2, Plus, Sparkles } from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface ScheduledBlueprint {
  key: string;
  title_it: string;
  title_en: string;
  description_it: string;
  description_en: string;
  category: string;
  default_schedule: 'daily' | 'weekly';
  default_time: string;
  default_day: number;
  topic_label_it: string;
  topic_label_en: string;
  topic_default: string;
}

interface ScheduledJobsPanelProps {
  getApi: ApiUrlResolver;
  onActivated: () => void;
}

const WEEKDAYS_IT = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
const WEEKDAYS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DELIVER_OPTIONS = [
  { id: 'local', labelIt: 'Solo app (cronologia)', labelEn: 'Local app only' },
  { id: 'telegram', labelIt: 'Telegram', labelEn: 'Telegram' },
  { id: 'discord', labelIt: 'Discord', labelEn: 'Discord' },
  { id: 'whatsapp', labelIt: 'WhatsApp', labelEn: 'WhatsApp' },
  { id: 'homeassistant', labelIt: 'Home Assistant', labelEn: 'Home Assistant' },
  { id: 'webhook', labelIt: 'Webhook', labelEn: 'Webhook' },
];

export function ScheduledJobsPanel({ getApi, onActivated }: ScheduledJobsPanelProps) {
  const { lang, L } = useI18n();
  const [blueprints, setBlueprints] = useState<ScheduledBlueprint[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');
  const [selected, setSelected] = useState<ScheduledBlueprint | null>(null);
  const [schedule, setSchedule] = useState<'daily' | 'weekly'>('daily');
  const [time, setTime] = useState('08:00');
  const [day, setDay] = useState(0);
  const [topic, setTopic] = useState('');
  const [deliver, setDeliver] = useState('local');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(getApi('/api/agents/blueprints'));
      if (r.ok) {
        const d = await r.json();
        setBlueprints(Array.isArray(d?.blueprints) ? d.blueprints : []);
      }
    } finally {
      setLoading(false);
    }
  }, [getApi]);

  useEffect(() => {
    void load();
  }, [load]);

  const openPreset = (bp: ScheduledBlueprint) => {
    setSelected(bp);
    setSchedule(bp.default_schedule);
    setTime(bp.default_time);
    setDay(bp.default_day);
    setTopic(bp.topic_default || '');
    setDeliver('local');
    setFeedback(null);
  };

  const handleActivate = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const r = await fetch(getApi(`/api/agents/blueprints/${encodeURIComponent(selected.key)}/activate`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schedule,
          schedule_time: time,
          schedule_day: day,
          topic,
          deliver_channel: deliver,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.detail || `HTTP ${r.status}`);
      setFeedback({
        ok: true,
        text: L(
          `Job "${selected.title_it}" attivato alle ${time}! Lo trovi nella lista degli Agenti Schedulati.`,
          `Job "${selected.title_en}" activated at ${time}! It is now listed under Scheduled Agents.`,
        ),
      });
      setSelected(null);
      onActivated();
    } catch (e: any) {
      setFeedback({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const visible = filter === 'all' ? blueprints : blueprints.filter(b => b.category === filter);
  const weekdays = lang === 'it' ? WEEKDAYS_IT : WEEKDAYS_EN;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-blue-600" />
            <span>{L('Scheduled Jobs (16 Blueprint)', 'Scheduled Jobs (16 Blueprints)')}</span>
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            {L(
              'Scegli un modello pronto, imposta orario e canale di consegna — senza scrivere cron grezzo.',
              'Pick a ready-made template, set time and delivery channel — no raw cron syntax required.',
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(['all', 'daily', 'weekly', 'email', 'general'] as const).map(cat => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                filter === cat
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              {cat === 'all'
                ? L('Tutti', 'All')
                : cat === 'daily'
                  ? L('Giornalieri', 'Daily')
                  : cat === 'weekly'
                    ? L('Settimanali', 'Weekly')
                    : cat === 'email'
                      ? 'Email'
                      : L('Generali', 'General')}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-2xl text-xs border flex items-center gap-2 ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.ok && <CheckCircle2 className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {selected && (
        <div className="rounded-3xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-blue-900 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                {lang === 'it' ? selected.title_it : selected.title_en}
              </div>
              <p className="text-[11px] text-zinc-600 mt-0.5">
                {lang === 'it' ? selected.description_it : selected.description_en}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-xs text-zinc-500 hover:text-zinc-800 cursor-pointer"
            >
              {L('Annulla', 'Cancel')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="text-[11px] text-zinc-700 space-y-1">
              <span className="font-semibold">{L('Frequenza', 'Frequency')}</span>
              <select
                value={schedule}
                onChange={e => setSchedule(e.target.value as 'daily' | 'weekly')}
                className="w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-800"
              >
                <option value="daily">{L('Ogni giorno', 'Daily')}</option>
                <option value="weekly">{L('Settimanale', 'Weekly')}</option>
              </select>
            </label>

            <label className="text-[11px] text-zinc-700 space-y-1">
              <span className="font-semibold">{L('Orario', 'Time')}</span>
              <input
                type="time"
                value={time}
                onChange={e => setTime(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-800"
              />
            </label>

            {schedule === 'weekly' ? (
              <label className="text-[11px] text-zinc-700 space-y-1">
                <span className="font-semibold">{L('Giorno', 'Weekday')}</span>
                <select
                  value={day}
                  onChange={e => setDay(Number(e.target.value))}
                  className="w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-800"
                >
                  {weekdays.map((lbl, idx) => (
                    <option key={lbl} value={idx}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="text-[11px] text-zinc-700 space-y-1">
                <span className="font-semibold">{L('Consegna su', 'Deliver to')}</span>
                <select
                  value={deliver}
                  onChange={e => setDeliver(e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-800"
                >
                  {DELIVER_OPTIONS.map(o => (
                    <option key={o.id} value={o.id}>
                      {lang === 'it' ? o.labelIt : o.labelEn}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {schedule === 'weekly' && (
            <label className="block text-[11px] text-zinc-700 space-y-1">
              <span className="font-semibold">{L('Consegna su', 'Deliver to')}</span>
              <select
                value={deliver}
                onChange={e => setDeliver(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-800"
              >
                {DELIVER_OPTIONS.map(o => (
                  <option key={o.id} value={o.id}>
                    {lang === 'it' ? o.labelIt : o.labelEn}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block text-[11px] text-zinc-700 space-y-1">
            <span className="font-semibold">
              {lang === 'it' ? selected.topic_label_it : selected.topic_label_en}
            </span>
            <input
              type="text"
              value={topic}
              onChange={e => setTopic(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-800"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleActivate()}
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{L('Attiva job schedulato', 'Activate scheduled job')}</span>
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-zinc-500 py-6 text-center">{L('Carico blueprint…', 'Loading blueprints…')}</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {visible.map(bp => (
            <button
              key={bp.key}
              type="button"
              onClick={() => openPreset(bp)}
              className="text-left rounded-3xl border border-zinc-200 bg-white hover:border-blue-400 p-3.5 shadow-[0_1px_2px_rgba(16,16,16,0.03)] transition-colors cursor-pointer flex flex-col justify-between gap-2"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-900">
                    {lang === 'it' ? bp.title_it : bp.title_en}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 font-medium shrink-0">
                    {bp.default_schedule === 'weekly'
                      ? `${weekdays[bp.default_day]} ${bp.default_time}`
                      : bp.default_time}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 mt-1 leading-relaxed">
                  {lang === 'it' ? bp.description_it : bp.description_en}
                </p>
              </div>
              <div className="flex items-center justify-between pt-1.5 border-t border-zinc-100">
                <span className="text-[10px] uppercase tracking-wide text-zinc-400 font-semibold">
                  {bp.category}
                </span>
                <span className="text-[11px] text-blue-600 font-semibold flex items-center gap-1">
                  <Plus className="h-3 w-3" />
                  {L('Attiva', 'Add')}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
