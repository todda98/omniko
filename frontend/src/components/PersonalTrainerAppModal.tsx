import { useEffect, useState } from 'react';
import { Bot, CheckCircle2, Dumbbell, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface ExerciseItem {
  id: string;
  name: string;
  sets: string;
  reps: string;
  weight: string;
  done: boolean;
}

interface WorkoutDay {
  id: string;
  label: string;
  focus: string;
  exercises: ExerciseItem[];
}

const STORAGE_KEY = 'omnilocal_personal_trainer_v1';

const DEFAULT_PLAN: WorkoutDay[] = [
  {
    id: 'push',
    label: 'Day A — Push',
    focus: 'Chest, Shoulders, Triceps',
    exercises: [
      { id: 'p1', name: 'Barbell Bench Press', sets: '4', reps: '6-8', weight: '60 kg', done: false },
      { id: 'p2', name: 'Incline Dumbbell Press', sets: '3', reps: '8-10', weight: '22 kg', done: false },
      { id: 'p3', name: 'Overhead Shoulder Press', sets: '3', reps: '8-10', weight: '35 kg', done: false },
      { id: 'p4', name: 'Cable Lateral Raises', sets: '3', reps: '12-15', weight: '7.5 kg', done: false },
    ],
  },
  {
    id: 'pull',
    label: 'Day B — Pull',
    focus: 'Back, Rear Delts, Biceps',
    exercises: [
      { id: 'l1', name: 'Pull-Ups / Lat Pulldown', sets: '4', reps: '8-10', weight: 'BW', done: false },
      { id: 'l2', name: 'Seated Cable Row', sets: '3', reps: '10-12', weight: '50 kg', done: false },
      { id: 'l3', name: 'Face Pulls', sets: '3', reps: '15', weight: '15 kg', done: false },
      { id: 'l4', name: 'Dumbbell Hammer Curl', sets: '3', reps: '10-12', weight: '14 kg', done: false },
    ],
  },
  {
    id: 'legs',
    label: 'Day C — Legs & Core',
    focus: 'Quads, Hamstrings, Glutes, Core',
    exercises: [
      { id: 'g1', name: 'Back Squat / Leg Press', sets: '4', reps: '8-10', weight: '80 kg', done: false },
      { id: 'g2', name: 'Romanian Deadlift', sets: '3', reps: '8-10', weight: '65 kg', done: false },
      { id: 'g3', name: 'Walking Lunges', sets: '3', reps: '12 / leg', weight: '12 kg', done: false },
      { id: 'g4', name: 'Plank', sets: '3', reps: '60s', weight: 'BW', done: false },
    ],
  },
];

interface PersonalTrainerAppModalProps {
  open: boolean;
  onClose: () => void;
  onAskCoach?: (prompt: string) => void;
}

export function PersonalTrainerAppModal({ open, onClose, onAskCoach }: PersonalTrainerAppModalProps) {
  const { L } = useI18n();
  const [plan, setPlan] = useState<WorkoutDay[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      /* fallback */
    }
    return DEFAULT_PLAN;
  });
  const [activeDayId, setActiveDayId] = useState<string>(plan[0]?.id || 'push');
  const [newName, setNewName] = useState('');
  const [newSets, setNewSets] = useState('3');
  const [newReps, setNewReps] = useState('10');
  const [newWeight, setNewWeight] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(plan));
    } catch {
      /* noop */
    }
  }, [plan]);

  if (!open) return null;

  const day = plan.find(d => d.id === activeDayId) || plan[0];
  const doneCount = day.exercises.filter(e => e.done).length;
  const pct = day.exercises.length ? Math.round((doneCount / day.exercises.length) * 100) : 0;

  const toggleDone = (exId: string) => {
    setPlan(prev =>
      prev.map(d =>
        d.id !== day.id
          ? d
          : { ...d, exercises: d.exercises.map(e => (e.id === exId ? { ...e, done: !e.done } : e)) },
      ),
    );
  };

  const addExercise = () => {
    const clean = newName.trim();
    if (!clean) return;
    setPlan(prev =>
      prev.map(d =>
        d.id !== day.id
          ? d
          : {
              ...d,
              exercises: [
                ...d.exercises,
                {
                  id: `ex-${Date.now()}`,
                  name: clean,
                  sets: newSets.trim() || '3',
                  reps: newReps.trim() || '10',
                  weight: newWeight.trim() || 'BW',
                  done: false,
                },
              ],
            },
      ),
    );
    setNewName('');
    setNewWeight('');
  };

  const deleteExercise = (exId: string) => {
    setPlan(prev =>
      prev.map(d => (d.id !== day.id ? d : { ...d, exercises: d.exercises.filter(e => e.id !== exId) })),
    );
  };

  const resetDay = () => {
    setPlan(prev =>
      prev.map(d => (d.id !== day.id ? d : { ...d, exercises: d.exercises.map(e => ({ ...e, done: false })) })),
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] rounded-3xl bg-white border border-[#ECE9E2] shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#ECE9E2]">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center">
              <Dumbbell className="h-5 w-5 text-amber-600" />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-900">Personal Trainer</h2>
              <p className="text-[11px] text-zinc-500">
                {L('App di esempio locale — salvata sul tuo dispositivo', 'Built-in local example app — stored on your device')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pt-3 flex items-center gap-2 overflow-x-auto border-b border-[#ECE9E2]">
          {plan.map(d => (
            <button
              key={d.id}
              type="button"
              onClick={() => setActiveDayId(d.id)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                d.id === day.id
                  ? 'border-amber-500 text-zinc-900'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-zinc-900">{day.focus}</div>
              <div className="text-[11px] text-zinc-500">
                {doneCount}/{day.exercises.length} {L('esercizi completati', 'exercises completed')} ({pct}%)
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetDay}
                className="px-2.5 py-1.5 rounded-xl bg-white border border-[#ECE9E2] hover:bg-[#F3F1EA] text-[11px] font-semibold text-zinc-700 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
              {onAskCoach && (
                <button
                  type="button"
                  onClick={() => {
                    const summary = day.exercises.map(e => `- ${e.name}: ${e.sets}x${e.reps} @ ${e.weight}`).join('\n');
                    onAskCoach(
                      `@coach Review my workout plan for ${day.label} (${day.focus}) and suggest progressive overload or swaps:\n${summary}`,
                    );
                    onClose();
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Bot className="h-3 w-3" />
                  {L('Chiedi a @coach', 'Ask @coach')}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {day.exercises.map(ex => (
              <div
                key={ex.id}
                onClick={() => toggleDone(ex.id)}
                className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                  ex.done
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : 'bg-white border-[#ECE9E2] hover:border-zinc-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${ex.done ? 'text-emerald-600' : 'text-zinc-300'}`}
                  />
                  <div className="min-w-0">
                    <div className={`text-sm font-medium truncate ${ex.done ? 'line-through text-zinc-500' : 'text-zinc-900'}`}>
                      {ex.name}
                    </div>
                    <div className="text-[11px] text-zinc-500 font-mono">
                      {ex.sets} × {ex.reps} • {ex.weight}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    deleteExercise(ex.id);
                  }}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                  title={L('Rimuovi', 'Remove')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-3 grid grid-cols-12 gap-2 items-center">
            <input
              type="text"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addExercise()}
              placeholder={L('Nuovo esercizio...', 'New exercise...')}
              className="col-span-5 bg-white border border-[#ECE9E2] rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-amber-500"
            />
            <input
              type="text"
              value={newSets}
              onChange={e => setNewSets(e.target.value)}
              placeholder="Sets"
              className="col-span-2 bg-white border border-[#ECE9E2] rounded-xl px-2 py-1.5 text-xs text-center"
            />
            <input
              type="text"
              value={newReps}
              onChange={e => setNewReps(e.target.value)}
              placeholder="Reps"
              className="col-span-2 bg-white border border-[#ECE9E2] rounded-xl px-2 py-1.5 text-xs text-center"
            />
            <input
              type="text"
              value={newWeight}
              onChange={e => setNewWeight(e.target.value)}
              placeholder="Load"
              className="col-span-2 bg-white border border-[#ECE9E2] rounded-xl px-2 py-1.5 text-xs text-center"
            />
            <button
              type="button"
              onClick={addExercise}
              className="col-span-1 h-8 rounded-xl bg-amber-500 hover:bg-amber-600 text-white flex items-center justify-center cursor-pointer"
              title={L('Aggiungi esercizio', 'Add exercise')}
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
