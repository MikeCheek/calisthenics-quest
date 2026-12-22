import { Exercise, TrainingSession, Locale } from "./types";
import itExerciseDescriptions from "./i18n/exerciseDescriptions.it";
import { SPORT_DESCRIPTIONS_IT } from "./sports";

export interface ExerciseTiming {
  sets: number;
  workSeconds: number | null; // null = self-paced (rep based), not a countdown
  isTimed: boolean;
}

// Exercise `detail` strings follow a handful of consistent shapes across the
// app's data ("4 x max hold (target 8-12s)", "3 x 10-12 reps", "8 min, 1-2
// reps per minute", "4 x 15-20s"). This pulls out a set count and, when the
// exercise is a timed hold, a target number of seconds to count down.
export function parseTiming(rawDetail: string): ExerciseTiming {
  const setsMatch = rawDetail.match(/^(\d+)(?:-\d+)?\s*x/i);
  const sets = setsMatch ? parseInt(setsMatch[1], 10) : 1;
  // "rest-pause 15s between" is rest inside a set, not how long to work:
  // cluster sets are counted in reps
  const detail = rawDetail.replace(/,?\s*rest-pause\s+\d+\s*s\b(\s+between)?/i, "");

  // "accumulate 60-90s" is a total over all the attempts, not each one: each
  // attempt aims at its share and keeps counting past it (see ExerciseTimer)
  const acc = detail.match(/accumulate\s+(\d+)(?:-(\d+))?\s*s\b/i);
  if (acc) {
    const total = (parseInt(acc[1], 10) + parseInt(acc[2] ?? acc[1], 10)) / 2;
    return { sets: sets || 1, workSeconds: Math.max(5, Math.round(total / (sets || 1))), isTimed: true };
  }

  const minMatch = detail.match(/(\d+)\s*min\b/i);
  if (minMatch) {
    return { sets: 1, workSeconds: parseInt(minMatch[1], 10) * 60, isTimed: true };
  }

  // reps with a tempo ("3 x 5 reps, 4s descent", "3s down / 3s up") are
  // counted in reps: the seconds are how slowly, not how long
  if (/\breps?\b/i.test(detail) && !/\bper minute\b/i.test(detail)) return { sets: sets || 1, workSeconds: null, isTimed: false };

  const secMatch = detail.match(/(\d+)(?:-(\d+))?\s*s\b/i);
  if (secMatch) {
    const a = parseInt(secMatch[1], 10);
    const b = secMatch[2] ? parseInt(secMatch[2], 10) : a;
    return { sets: sets || 1, workSeconds: Math.round((a + b) / 2), isTimed: true };
  }

  if (/hold/i.test(detail)) {
    // a hold with no explicit target seconds in the text — reasonable default
    return { sets: sets || 1, workSeconds: 20, isTimed: true };
  }

  return { sets: sets || 1, workSeconds: null, isTimed: false };
}

// A ladder or pyramid: a rep count for each set ("7 x 1-2-3-4-3-2-1 reps").
// Three numbers or more, so "3 x 8-10 reps" stays a range. null = not a ladder.
const LADDER = /^(\d+)(\s*x\s*)(\d+(?:-\d+){2,})(?=\s*reps?\b)/i;
export function repLadder(detail: string): number[] | null {
  const m = detail.match(LADDER);
  return m ? m[3].split("-").map(Number).slice(0, parseInt(m[1], 10)) : null;
}

/** the same ladder with only its first `sets` steps; it never grows past its own */
function cutLadder(detail: string, sets: number): string {
  return detail.replace(LADDER, (_m, _n, x: string, steps: string) => {
    const kept = steps.split("-").slice(0, Math.max(1, sets));
    return `${kept.length}${x}${kept.join("-")}`;
  });
}

// Bumps the leading "N x" set count in a detail string by `delta`, clamped
// to a sane range. Used for the per-exercise easier/harder buttons — a
// local, in-session adjustment, not a change to the underlying progression.
export function adjustDetail(detail: string, delta: number): string {
  const match = detail.match(/^(\d+)((?:-\d+)?\s*x.*)$/i);
  if (!match) return detail;
  const current = parseInt(match[1], 10);
  // at least three steps, or it would read as a range
  if (repLadder(detail)) return cutLadder(detail, Math.max(3, current + delta));
  const next = Math.min(10, Math.max(1, current + delta));
  return `${next}${match[2]}`;
}

export function currentSetCount(detail: string): number {
  const match = detail.match(/^(\d+)/);
  return match ? parseInt(match[1], 10) : 1;
}

// Shared with the guided full-screen mode's own between-exercise rest, so
// the estimate below and what actually happens during training can't drift
// apart — a floor so a warm-up drill's short set-rest doesn't produce an
// unrealistically brief transition, a ceiling so a heavy hold's long rest
// doesn't balloon the total.
export const MIN_BETWEEN_EXERCISE_REST = 20;
export const MAX_BETWEEN_EXERCISE_REST = 90;

const AVG_SECONDS_PER_REP = 3.5; // a controlled calisthenics rep, not a fast gym rep

function estimateExerciseSeconds(ex: Exercise): number {
  const timing = parseTiming(ex.detail);
  if (timing.isTimed && timing.workSeconds !== null) {
    return timing.sets * timing.workSeconds + Math.max(0, timing.sets - 1) * ex.restSeconds;
  }
  // Rep-based sets are self-paced, so there's no countdown to sum — instead,
  // estimate from whatever rep count the detail text actually mentions (a
  // range like "8-10 reps" averages to 9; if nothing parses, fall back to a
  // reasonable default rather than treating it as instant).
  const ladder = repLadder(ex.detail);
  if (ladder) return ladder.reduce((a, b) => a + b, 0) * AVG_SECONDS_PER_REP + Math.max(0, ladder.length - 1) * ex.restSeconds;
  const repMatch = ex.detail.match(/(\d+)(?:-(\d+))?\s*reps?/i);
  let avgReps = 8;
  if (repMatch) {
    const lo = parseInt(repMatch[1], 10);
    const hi = repMatch[2] ? parseInt(repMatch[2], 10) : lo;
    avgReps = (lo + hi) / 2;
  }
  const workPerSet = avgReps * AVG_SECONDS_PER_REP;
  return timing.sets * workPerSet + Math.max(0, timing.sets - 1) * ex.restSeconds;
}

// A rough total length in minutes for an ordered list of exercises — the
// shared core both `estimateSessionMinutes` below and the guided mode's
// "time remaining" readout are built on.
export function estimateExercisesMinutes(exercises: Exercise[]): number {
  if (exercises.length === 0) return 0;
  let totalSeconds = 0;
  exercises.forEach((ex, i) => {
    totalSeconds += estimateExerciseSeconds(ex);
    if (i < exercises.length - 1) {
      totalSeconds += Math.min(
        MAX_BETWEEN_EXERCISE_REST,
        Math.max(MIN_BETWEEN_EXERCISE_REST, ex.restSeconds || MIN_BETWEEN_EXERCISE_REST)
      );
    }
  });
  return Math.max(1, Math.round(totalSeconds / 60));
}

// A rough total session length in minutes, so an athlete can gauge how
// long a session will actually take before starting it. This mirrors
// exactly what the guided full-screen mode does: each exercise's own work
// + set-to-set rest (from the same `parseTiming` every per-exercise timer
// uses), plus a between-exercise rest clamped the same way
// `FocusTrainingMode` clamps its own transition rest — same source of
// truth, so the estimate and the actual guided flow can't disagree.
export function estimateSessionMinutes(session: TrainingSession): number {
  return estimateExercisesMinutes(session.sets.flatMap((s) => s.exercises));
}

// The exercise catalog itself (names, set/rep detail, coaching cues) stays
// in English — it's the shared international skill vocabulary. But the
// "how to actually do this" description is translated, looked up by the
// exercise's exact English name against a name-keyed dictionary rather
// than a field on every exercise object, so adding a language doesn't mean
// touching all 577 exercise entries. Falls back to the English text (or
// nothing) if a given exercise isn't in the Italian dictionary yet.
export function localizedDescription(exercise: Exercise, locale: Locale): string | undefined {
  if (locale === "it") {
    // a skill check: one set that verifies a claimed level
    const c = exercise.check;
    if (c) {
      if (c.kind === "hold")
        return `Verifica la tua dichiarazione. Ben riscaldato, entra in una ${c.label} pulita e mantienila per ${c.target} secondi, una volta sola. Il timer la misura; puoi anche inserirla a mano.`;
      if (/max reps/i.test(exercise.detail))
        return `Verifica la tua dichiarazione di ${c.target}. Ben riscaldato, fai una sola serie rigorosa fino a cedimento e registra quante ripetizioni pulite hai fatto.`;
      return c.kind === "reps"
        ? `Verifica la tua dichiarazione. Ben riscaldato, fai una sola serie pulita di ${c.label} da ${c.target} rip. e registra se ci sei riuscito.`
        : `Verifica la tua dichiarazione. Ben riscaldato, esegui una ${c.label} pulita, una volta sola, e registra se ci sei riuscito.`;
    }
    return itExerciseDescriptions[exercise.name] ?? SPORT_DESCRIPTIONS_IT[exercise.name] ?? exercise.description;
  }
  return exercise.description;
}

// What a count-based exercise counts: "3 x 1-2 laps" → laps, "5 x max
// attempt" → attempts; everything else is reps.
export type CountUnit = "reps" | "laps" | "attempts" | "steps";
export function countUnit(detail: string): CountUnit {
  if (/\blaps?\b/i.test(detail)) return "laps";
  if (/\battempts?\b/i.test(detail)) return "attempts";
  if (/\bsteps?\b/i.test(detail)) return "steps";
  return "reps";
}

// the lower end of the prescribed count ("3 x 8-10 reps" → 8, "3 x 1-2 laps" → 1);
// null = "max", undefined = not stated
export function targetCount(detail: string, set = 1): number | null | undefined {
  const ladder = repLadder(detail); // each set has its own
  if (ladder) return ladder[Math.min(set, ladder.length) - 1];
  const m = detail.match(/(\d+)(?:-\d+)?\s*(?:reps?|laps?|attempts?|steps?)\b/i) ?? detail.match(/^\d+\s*x\s*(\d+)(?:-\d+)?\s*(?:$|[,(])/i);
  if (m) return parseInt(m[1], 10);
  return /max/i.test(detail) ? null : undefined;
}

// a hold whose length isn't prescribed ("max hold"): the athlete says how long
export const isOpenHold = (detail: string) => /hold/i.test(detail) && !/\d+\s*(s|min)\b/i.test(detail.replace(/\(target[^)]*\)/i, ""));
