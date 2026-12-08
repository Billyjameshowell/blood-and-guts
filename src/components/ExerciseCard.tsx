import { AnimatePresence, motion } from 'motion/react';
import { gifUrl, type Exercise } from '../program';
import {
  getLog, isBarbell, isDone, isDumbbell, isTimed, lastSummary, priorLabel, suggestions, summary, weightStep,
  type Focus, type Logs,
} from '../training';
import type { LastTime } from '../store';
import { SetRow, type Draft, type Field } from './SetRow';

/** A done set being edited: its draft lives here until Save or Cancel, so the logged values stay intact. */
export type Edit = { exId: string; idx: number } & Draft;

type Props = {
  ex: Exercise;
  logs: Logs;
  last: LastTime | undefined;
  edit: Edit | null;
  focus: Focus;
  collapsed: boolean;
  skipped: boolean;
  onSkip: (skip: boolean) => void;
  onToggle: () => void;
  onChange: (idx: number, field: Field, v: string) => void;
  onDone: (idx: number) => void;
  onEdit: (idx: number) => void;
  onCancelEdit: () => void;
  onUndo: (idx: number) => void;
};

export function Thumb({ ex, className }: { ex: Exercise; className: string }) {
  if (ex.exerciseId) return <img src={gifUrl(ex.exerciseId)} alt="" loading="lazy" className={`${className} bg-white object-cover`} />;
  const glyph = ex.placeholder === 'cardio' ? '⚡' : ex.placeholder === 'stretch' ? '🧘' : '🏋️';
  return <div className={`${className} grid place-items-center bg-bg text-2xl`} aria-hidden>{glyph}</div>;
}

export function ExerciseCard({
  ex, logs, last, edit, focus, collapsed, skipped, onSkip, onToggle,
  onChange, onDone, onEdit, onCancelEdit, onUndo,
}: Props) {
  const done = isDone(logs, ex);
  const doneCount = ex.sets.filter((_, i) => getLog(logs, ex.id, i).done).length;
  const progressText = summary(logs, ex);
  const lastText = lastSummary(last, ex);
  // One line. Open sets already show last time, so the card doesn't repeat it.
  const subtitle = skipped
    ? 'Skipped'
    : doneCount > 0
      ? progressText
      : collapsed
        ? (lastText || ex.startHint || progressText)
        : (lastText ? '' : (ex.startHint ?? ''));

  return (
    <article id={`card-${ex.id}`}
      className={`overflow-hidden rounded-3xl border bg-surface ${done ? 'border-ok/40' : focus?.exId === ex.id && collapsed ? 'border-accent-2/60' : 'border-line'}`}>
      <button type="button" onClick={onToggle} aria-expanded={!collapsed}
        aria-label={collapsed ? `Expand ${ex.name}` : `Collapse ${ex.name}`}
        className="flex w-full items-center gap-3 p-3 text-left">
        <span className="relative shrink-0 overflow-hidden rounded-2xl">
          <Thumb ex={ex} className="h-18 w-18" />
          {skipped && !done && <span className="absolute inset-0 grid place-items-center bg-bg/75 text-sm font-bold text-muted">Skipped</span>}
          {done && <span className="absolute inset-0 grid place-items-center bg-ok/80 text-2xl font-black text-black">✓</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-extrabold">{ex.name}</span>
          {subtitle && <span className={`block truncate text-sm ${done && !skipped ? 'text-ok' : 'text-muted'}`}>{subtitle}</span>}
        </span>
        <motion.span animate={{ rotate: collapsed ? 0 : 180 }} className="grid h-11 w-8 shrink-0 place-items-center text-muted" aria-hidden>▾</motion.span>
      </button>
      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div key="sets" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: 'easeOut' }}>
            <div className="flex flex-col gap-2 px-3 pb-3">
              {ex.sets.map((set, i) => {
                const log = getLog(logs, ex.id, i);
                const editing = edit?.exId === ex.id && edit.idx === i;
                const kind = isTimed(set) ? 'Cardio' : set.kind === 'wu' ? 'Warm-up' : 'Working';
                return (
                  <div key={i} id={`set-${ex.id}__${i}`}>
                    <SetRow set={set} label={ex.sets.length > 1 ? `${kind} ${i + 1}` : kind}
                      value={editing ? edit : { weight: log.weight ?? '', reps: log.reps ?? '' }}
                      hint={suggestions(logs, ex, i, last?.sets[i])} prior={priorLabel(last, set, i)}
                      barbell={isBarbell(ex)} weightStep={w => weightStep(isDumbbell(ex), w)}
                      done={!!log.done} editing={editing} isNext={focus?.exId === ex.id && focus.idx === i}
                      onChange={(f, v) => onChange(i, f, v)} onDone={() => onDone(i)} onEdit={() => onEdit(i)}
                      onCancel={onCancelEdit} onUndo={() => onUndo(i)} />
                  </div>
                );
              })}
              {!done && (
                <button type="button" onClick={() => onSkip(!skipped)}
                  className="h-11 self-center px-4 text-sm font-semibold text-muted active:scale-95">
                  {skipped ? 'Unskip exercise' : 'Skip exercise'}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}
