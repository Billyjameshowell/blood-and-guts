import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { DAYS, type Exercise } from './program';
import { load, save, setKey, todayISO, type AppState, type SetLog } from './store';
import { archiveAndClearDay, findFocus, getLog, isDone, isTimed, suggestions } from './training';
import { useReloadOnNewBuild, useRestTimer, useWakeLock, vibrate } from './device';
import { ExerciseCard, type Edit } from './components/ExerciseCard';
import type { Field } from './components/SetRow';
import { DayNav, NextButton, RestTimer } from './components/Chrome';

const dayById = (id: number) => DAYS.find(d => d.id === id) ?? DAYS[0];

/** Skipped exercises count as completed. */
function dayProgress(logs: Record<string, SetLog>, skipped: Record<string, boolean>, id: number) {
  const sets = dayById(id).exercises.flatMap(ex => ex.sets.map((_, i) => skipped[ex.id] || !!getLog(logs, ex.id, i).done));
  const done = sets.filter(Boolean).length;
  return { done, total: sets.length, pct: sets.length ? done / sets.length : 0 };
}

/**
 * State ownership:
 * - `state.logs[set]` holds each set's values. For an unlogged set that is the draft being typed
 *   (saved as typed, so it survives reloads); Done marks it logged. Each field change patches only that field.
 * - `state.history[exercise]` is the previous session. Reset day files the current logs there and clears them.
 * - `edit` is the draft for a done set being edited; the logged values are untouched until Save.
 * - Suggestions prefer last-time numbers, and are only ever placeholders / stepper start values.
 */
export default function App() {
  const [state, setState] = useState<AppState>(load);
  const [edit, setEdit] = useState<Edit | null>(null);
  const day = dayById(state.day);
  // The exercise Billy is actually working on (last one he touched), so "next" follows him, not program order.
  const [activeExId, setActiveExId] = useState(() => state.resumeKey?.split('__')[0] ?? null);
  const timer = useRestTimer();
  useWakeLock();
  useReloadOnNewBuild();

  const focus = useMemo(
    () => findFocus(state.logs, day.exercises, activeExId, state.skipped),
    [state.logs, day, activeExId, state.skipped],
  );
  const focusKey = focus ? setKey(focus.exId, focus.idx) : null;
  const focusEx = focus && day.exercises.find(e => e.id === focus.exId);
  const progress = dayProgress(state.logs, state.skipped, day.id);
  const isCollapsed = (ex: Exercise) => state.collapsed[ex.id] ?? (isDone(state.logs, ex) || !!state.skipped[ex.id]);

  useEffect(() => save({ ...state, resumeKey: focusKey }), [state, focusKey]);

  // Restore the saved scroll position once, on page load; afterwards only Billy (and the Next button) scrolls.
  useLayoutEffect(() => {
    history.scrollRestoration = 'manual';
    window.scrollTo(0, state.scrollY);
    let t = 0;
    const onScroll = () => { clearTimeout(t); t = window.setTimeout(() => setState(s => ({ ...s, scrollY: Math.round(scrollY) })), 300); };
    addEventListener('scroll', onScroll, { passive: true });
    return () => { clearTimeout(t); removeEventListener('scroll', onScroll); };
  }, []);

  const patchLog = (ex: Exercise, idx: number, patch: SetLog, autoCollapse = false) =>
    setState(s => {
      const collapsed = { ...s.collapsed };
      if (autoCollapse) delete collapsed[ex.id];
      return { ...s, collapsed, logs: { ...s.logs, [setKey(ex.id, idx)]: { ...s.logs[setKey(ex.id, idx)], ...patch } } };
    });

  const isEditing = (ex: Exercise, idx: number) => edit?.exId === ex.id && edit.idx === idx;

  const change = (ex: Exercise, idx: number, field: Field, v: string) => {
    if (isEditing(ex, idx)) return setEdit(e => e && { ...e, [field]: v });
    setActiveExId(ex.id);
    patchLog(ex, idx, { [field]: v });
  };

  // Done (or Save while editing): an empty field takes the suggestion shown as its placeholder.
  const done = (ex: Exercise, idx: number) => {
    const set = ex.sets[idx];
    const log = getLog(state.logs, ex.id, idx);
    const draft = isEditing(ex, idx) && edit ? edit : { weight: log.weight ?? '', reps: log.reps ?? '' };
    const hint = suggestions(state.logs, ex, idx, state.history[ex.id]?.sets[idx]);
    const values = isTimed(set)
      ? { weight: '', reps: draft.reps || hint.reps || set.reps }
      : { weight: draft.weight || hint.weight, reps: draft.reps || hint.reps };
    (document.activeElement as HTMLElement | null)?.blur();
    setEdit(null);
    if (log.done) return patchLog(ex, idx, values);
    vibrate([40, 30, 40]);
    setActiveExId(ex.id);
    patchLog(ex, idx, { ...values, done: true, at: todayISO() }, true);
    timer.start(60);
  };

  const startEdit = (ex: Exercise, idx: number) => {
    const log = getLog(state.logs, ex.id, idx);
    setEdit({ exId: ex.id, idx, weight: log.weight ?? '', reps: log.reps ?? '' });
  };

  const undo = (ex: Exercise, idx: number) => {
    vibrate(20);
    setActiveExId(ex.id);
    patchLog(ex, idx, { done: false }, true);
  };

  const toggle = (ex: Exercise) => {
    if (edit?.exId === ex.id) setEdit(null);
    setState(s => ({ ...s, collapsed: { ...s.collapsed, [ex.id]: !isCollapsed(ex) } }));
  };

  // Skip collapses the card; unskip reopens it. No scrolling either way.
  const setSkipped = (ex: Exercise, skip: boolean) => {
    vibrate(10);
    setState(s => {
      const skipped = { ...s.skipped }, collapsed = { ...s.collapsed };
      if (skip) skipped[ex.id] = true; else delete skipped[ex.id];
      delete collapsed[ex.id];
      return { ...s, skipped, collapsed };
    });
  };

  // The only programmatic scroll: expand the next exercise, then bring its set into view.
  const goNext = () => {
    if (!focus) return;
    vibrate(10);
    flushSync(() => {
      setActiveExId(focus.exId);
      setState(s => ({ ...s, collapsed: { ...s.collapsed, [focus.exId]: false } }));
    });
    document.getElementById(`set-${focusKey}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const selectDay = (id: number) => {
    vibrate(10);
    setEdit(null);
    setActiveExId(null);
    setState(s => ({ ...s, day: id, scrollY: 0 }));
    window.scrollTo(0, 0);
  };

  const resetDay = () => {
    if (!confirm(`Reset Day ${day.id}? Sets are saved as last time.`)) return;
    setEdit(null);
    setActiveExId(null);
    timer.stop();
    setState(s => {
      const { logs, history } = archiveAndClearDay(s.logs, s.history, day.exercises, todayISO());
      const collapsed = { ...s.collapsed }, skipped = { ...s.skipped };
      day.exercises.forEach(ex => { delete collapsed[ex.id]; delete skipped[ex.id]; });
      return { ...s, logs, history, collapsed, skipped, scrollY: 0 };
    });
    window.scrollTo(0, 0);
  };

  return (
    <div className="min-h-dvh pb-[50dvh]">
      <header className="sticky top-0 z-20 border-b border-line bg-bg pt-[env(safe-area-inset-top)]">
        <div className="flex min-h-14 items-center gap-3 px-4">
          <span className="font-extrabold">Day {day.id} · {day.title}</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
            <span className="block h-full rounded-full bg-ok transition-[width]" style={{ width: `${progress.pct * 100}%` }} />
          </span>
          <span className="text-sm font-bold text-muted tabular-nums">{progress.done}/{progress.total}</span>
        </div>
      </header>

      <main className="flex flex-col gap-3 p-3">
        {day.exercises.map(ex => (
          <ExerciseCard key={ex.id} ex={ex} logs={state.logs} last={state.history[ex.id]}
            edit={edit} focus={focus} collapsed={isCollapsed(ex)} skipped={!!state.skipped[ex.id]}
            onToggle={() => toggle(ex)}
            onSkip={skip => setSkipped(ex, skip)}
            onChange={(i, f, v) => change(ex, i, f, v)}
            onDone={i => done(ex, i)}
            onEdit={i => startEdit(ex, i)}
            onCancelEdit={() => setEdit(null)}
            onUndo={i => undo(ex, i)} />
        ))}
        <button type="button" onClick={resetDay} className="mt-2 h-12 self-center px-4 text-sm font-bold text-muted active:scale-95">
          Reset day
        </button>
      </main>

      <NextButton
        targetId={focus && focusEx ? (isCollapsed(focusEx) ? `card-${focus.exId}` : `set-${focusKey}`) : null}
        label={focus && focusEx ? `${focusEx.name}${focusEx.sets.length > 1 ? ` · ${focus.idx + 1}` : ''}` : ''}
        raised={timer.rest !== null}
        onGo={goNext} />
      <RestTimer rest={timer.rest} onAdd={() => timer.add(15)} onEnd={timer.stop} />
      <DayNav day={day.id} pctFor={id => dayProgress(state.logs, state.skipped, id).pct} onSelect={selectDay} />
    </div>
  );
}
