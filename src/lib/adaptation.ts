import { feedbackWeight } from "./effort";
import { isChallengeSet } from "./challenges";
import {
  Exercise,
  ExerciseBest,
  ExerciseFeedback,
  ExerciseStat,
  SkillMastery,
  SkillProfile,
  SkillProgress,
  StagedSkillKey,
  TrainingEquipment,
  TrainingSession,
  DEFAULT_MASTERY,
  SKILL_FIELD_LABEL,
} from "./types";
import {
  aboveYourStage,
  stageExercises,
  exerciseStage,
  findEasierExercise,
  findHarderExercise,
  HIERARCHY_EXEMPT_SETS,
} from "./exerciseHierarchy";
import { adjustDetail } from "./exerciseTiming";
import { applyProgression, easeProgression, learnProgression, progressionNote } from "./progression";
import { inSwitch, plateauVariant } from "./plateau";
import { STAGE_ORDER, STAGE_LABEL, stageIndex } from "./stageOrder";
import { median, scaleHoldDetail, round5 } from "./timingLearning";
import type { VerificationEvent } from "./verification";
import type { ExerciseOutcome, PersonalRecord, SessionRecord } from "./types";

// ---------------------------------------------------------------------------
// Learning from activity.
//
// Every finished session reports, per exercise, whether it was completed,
// skipped, or marked too hard (plus any +/- the athlete applied). Two
// memories are updated from that:
//
//  1. Per exercise (`exerciseStats`): a bounded "pressure" score. Too hard
//     pushes it up a lot, a skip a little, a clean completion pulls it down.
//     The next generated session reads it to swap in an easier rung, keep the
//     exercise as is, add a set, or step up a rung — and remembers the rep
//     adjustment the athlete keeps choosing.
//
//  2. Per skill (`skillProgress`): exercises are mapped back to the skill and
//     stage they belong to. Consistent completions at your current stage raise
//     that skill's mastery; repeated "too hard" lowers it. When mastery is
//     already at the top (or bottom) the engine *suggests* moving the stage
//     itself — the athlete confirms, since stage is what sets the level.
// ---------------------------------------------------------------------------

const P_MIN = -6;
const P_MAX = 6;
const EASE_AT = 2; // pressure at/above which the next session swaps in an easier rung
const VOLUME_AT = -3; // pressure at/below which a set is added
const STEP_UP_AT = -6; // pressure at/below which a harder rung is tried
const STEP_UP_MIN_DONE = 6;
const REP_DELTA_LIMIT = 3;

// "This hurts": the exercise rests this long (a gentler rung of the same
// movement takes its place), then comes back with a "go gently" note
export const HURT_REST_DAYS = 14;
export const HURT_WATCH_DAYS = 42;
const daysBetween = (fromISO: string, toISO: string) => (Date.parse(toISO) - Date.parse(fromISO)) / 86400000;

// The gentler rung to do instead of one that hurts: one step down the same
// movement, skipping rungs that have hurt recently too.
export function gentlerFor(
  name: string,
  equipment: TrainingEquipment,
  stats: Record<string, ExerciseStat> | undefined,
  nowISO: string = new Date().toISOString(),
  opts: { skills?: SkillProfile; taken?: Set<string> } = {}
): Exercise | null {
  return easierForAthlete(name, equipment, { ...opts, stats, nowISO });
}

// What to do instead of an exercise that's too much. Above your stage in
// its skill (a full-planche push-up for a tuck planche): straight to your
// own stage's work, not one rung at a time. Otherwise one rung down the
// same movement. Either way: never something already in the session, nor
// a rung that hurt recently (or, with `avoidStruggles`, one you've also
// been struggling with).
export function easierForAthlete(
  name: string,
  equipment: TrainingEquipment,
  opts: { skills?: SkillProfile; taken?: Set<string>; stats?: Record<string, ExerciseStat>; nowISO?: string; avoidStruggles?: boolean } = {}
): Exercise | null {
  const nowISO = opts.nowISO ?? new Date().toISOString();
  const skills = opts.skills as unknown as Record<string, unknown> | undefined;
  const ok = (e: Exercise) => {
    if (e.name === name || opts.taken?.has(e.name)) return false;
    if (skills && aboveYourStage(e.name, skills)) return false;
    const st = statFor(opts.stats ?? {}, e.name);
    if (st?.hurt && daysBetween(st.hurt, nowISO) < HURT_REST_DAYS) return false;
    if (opts.avoidStruggles && (st?.p ?? 0) >= EASE_AT) return false;
    return true;
  };
  const above = skills ? aboveYourStage(name, skills) : null;
  if (above) {
    const own = stageExercises(above.skill, above.stage, equipment).find(ok);
    if (own) return own;
  }
  let r = findEasierExercise(name, equipment);
  for (let i = 0; r && i < 8; i++) {
    if (ok(r)) return r;
    r = findEasierExercise(r.name, equipment);
  }
  return null;
}

// timing (see timingLearning.ts for the per-sample and per-session cleaning)
const TIMING_HISTORY = 5; // sessions remembered per exercise
const REST_MIN_SESSIONS = 3; // rest only changes after this many clean sessions agree
const HOLD_MIN_SESSIONS = 2;
const REST_DEADBAND = 0.15; // ignore rest differences within ±15%
const HOLD_SHORTEN_BELOW = 0.75; // median held / target under this: shorten the target

export const SKILL_SCORE_STEP = 6; // score needed to move mastery one notch (~1–2 full sessions)
const SNOOZE_DAYS = 7;

export function statKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 80) || "exercise";
}

function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

function emptyStat(nowISO: string): ExerciseStat {
  return { p: 0, done: 0, skipped: 0, tooHard: 0, last: nowISO };
}

// ---- 1. per-exercise memory ----

export function applyExerciseFeedback(
  stats: Record<string, ExerciseStat>,
  feedback: ExerciseFeedback[],
  nowISO: string = new Date().toISOString()
): Record<string, ExerciseStat> {
  const next: Record<string, ExerciseStat> = { ...stats };
  const get = (name: string) => {
    const k = statKey(name);
    next[k] = { ...(next[k] ?? emptyStat(nowISO)) };
    return next[k];
  };

  for (const fb of feedback) {
    if (HIERARCHY_EXEMPT_SETS.has(fb.setTitle)) continue; // warm-up / finisher: same for everyone
    if (fb.check) continue; // skill checks are handled by verification.ts
    if (isChallengeSet(fb.setTitle) && !fb.hurt) continue; // a challenge's numbers aren't picked for you
    const s = get(fb.name);
    s.last = nowISO;

    // "This hurts": rest it for a while — pain isn't difficulty, so it
    // doesn't push it toward easier rungs or count as a skip
    if (fb.hurt) {
      s.hurt = nowISO;
      continue;
    }
    // done again, cleanly, after its break: it's fine now
    if (fb.outcome === "done" && s.hurt && daysBetween(s.hurt, nowISO) >= HURT_REST_DAYS && !fb.timing?.struggled) delete s.hurt;

    // one cleaned value per session (already a median of that session's sets)
    const t = fb.timing;
    if (t?.restRatio !== undefined) s.rr = [...(s.rr ?? []), +t.restRatio.toFixed(2)].slice(-TIMING_HISTORY);
    if (t?.holdRatio !== undefined) s.hr = [...(s.hr ?? []), +t.holdRatio.toFixed(2)].slice(-TIMING_HISTORY);
    if (t?.repRatio !== undefined) s.rp = [...(s.rp ?? []), +t.repRatio.toFixed(2)].slice(-TIMING_HISTORY);

    // "too hard", a skip or an early stop near the end of a session is
    // mostly tiredness: it counts for less (effort.ts)
    const w = feedbackWeight(fb.fatigue);
    const stoppedEarly = fb.outcome === "done" && fb.setsDone !== undefined;
    if (stoppedEarly) {
      s.done += 1;
      s.p = clamp(s.p + 0.5 * w, P_MIN, P_MAX);
    } else if (fb.outcome === "done") {
      s.done += 1;
      // "done", but the timer shows broken holds or repeated mid-set
      // pauses: count it as done without crediting it toward easing/step-ups
      if (!t?.struggled) s.p = clamp(s.p - 1, P_MIN, P_MAX);
      // logged clearly more reps than prescribed: progress a step faster
      if (!t?.struggled && (t?.repRatio ?? 0) >= 1.25) s.p = clamp(s.p - 1, P_MIN, P_MAX);
      if (fb.repDelta) s.rd = clamp((s.rd ?? 0) + fb.repDelta, -REP_DELTA_LIMIT, REP_DELTA_LIMIT);
      // the numbers you logged move the target (progression.ts)
      learnProgression(s, fb.detail, fb.sets);
    } else if (fb.outcome === "skipped") {
      s.skipped += 1;
      // tapped Skip while still fresh: you'd rather do something else
      if (fb.chosen && w >= 0.75) s.sk = (s.sk ?? 0) + 1;
      s.p = clamp(+(s.p + 1 * w).toFixed(2), P_MIN, P_MAX);
    } else {
      s.tooHard += 1;
      s.p = clamp(+(s.p + 2 * w).toFixed(2), P_MIN, P_MAX);
      // a lowered rep count that was *still* too hard shouldn't stick as the baseline
      if ((s.rd ?? 0) > 0) s.rd = 0;
      easeProgression(s, fb.detail);
    }

    // Feedback on a swapped-in exercise also informs the one it replaced:
    // nailing the easier rung brings the original back sooner; struggling
    // with a stepped-up rung cancels the step-up streak on the original.
    if (fb.adaptedFrom) {
      const orig = get(fb.adaptedFrom);
      if (fb.adaptDir === "easier" && fb.outcome === "done") {
        orig.p = clamp(orig.p - 1, P_MIN, P_MAX);
      } else if (fb.adaptDir === "harder" && fb.outcome !== "done") {
        orig.p = Math.max(orig.p, VOLUME_AT + 1);
      }
    }
  }
  return next;
}

function statFor(stats: Record<string, ExerciseStat> | undefined, name: string): ExerciseStat | undefined {
  return stats?.[statKey(name)];
}

// Rest and hold-target tweaks learned from the timer. Applied to whatever
// exercise ends up in the slot, using that exercise's own history.
function applyTiming(ex: Exercise, stats: Record<string, ExerciseStat>): Exercise {
  const s = statFor(stats, ex.name);
  if (!s) return ex;

  const notes: string[] = [];
  let out = ex;

  if ((s.rr?.length ?? 0) >= REST_MIN_SESSIONS && ex.restSeconds > 0) {
    const r = median(s.rr!);
    if (Math.abs(r - 1) > REST_DEADBAND) {
      const rest = round5(ex.restSeconds * clamp(r, 0.5, 1.75));
      if (rest !== ex.restSeconds) {
        notes.push(`rest ${ex.restSeconds}s → ${rest}s, matching what you take`);
        out = { ...out, restSeconds: rest };
      }
    }
  }

  if ((s.hr?.length ?? 0) >= HOLD_MIN_SESSIONS) {
    const h = median(s.hr!);
    if (h < HOLD_SHORTEN_BELOW) {
      const detail = scaleHoldDetail(out.detail, Math.max(0.5, h));
      if (detail !== out.detail) {
        notes.push("shorter hold target, matching your recent holds");
        out = { ...out, detail };
      }
    }
  }

  if (notes.length === 0) return out;
  const note = notes.join(" · ");
  return { ...out, adaptNote: out.adaptNote ? `${out.adaptNote} · ${note}` : note.charAt(0).toUpperCase() + note.slice(1) };
}

// `taken` holds the names already in this block: a swap never lands on
// one of them, since the easier/harder rung is often the neighbouring
// exercise in the same block and doing it twice isn't an adaptation.
function adaptOne(
  ex: Exercise,
  stats: Record<string, ExerciseStat>,
  equipment: TrainingEquipment,
  taken: Set<string>,
  nowISO: string,
  skills?: SkillProfile,
  records?: Record<string, { hold?: number; reps?: number }>
): Exercise {
  const s = statFor(stats, ex.name);
  if (!s) return ex;
  // it hurt recently: a gentler rung while it rests, then a careful return
  if (s.hurt) {
    const days = daysBetween(s.hurt, nowISO);
    if (days < HURT_REST_DAYS) {
      const g = gentlerFor(ex.name, equipment, stats, nowISO);
      if (g && !taken.has(g.name))
        return { ...g, adaptedFrom: ex.name, adaptDir: "easier", adaptNote: `Swapped from ${ex.name} — it hurt recently, so it rests for two weeks` };
      return { ...ex, detail: adjustDetail(ex.detail, -1), adaptNote: "It hurt recently — go gently, or skip it today" };
    }
    if (days < HURT_WATCH_DAYS) return { ...ex, adaptNote: "Back after a break — it hurt before. Go gently, and tap “This hurts” if it still does" };
  }

  // Too hard / skipped lately → step down, up to two rungs if the easier one
  // has been a struggle as well.
  if (s.p >= EASE_AT) {
    const replacement = easierForAthlete(ex.name, equipment, { taken, stats, nowISO, avoidStruggles: true, skills });
    const why = s.tooHard >= s.skipped ? "marked it too hard" : "skipped it";
    if (replacement) {
      const rs = statFor(stats, replacement.name);
      return {
        ...replacement,
        detail: rs?.rd ? adjustDetail(replacement.detail, rs.rd) : replacement.detail,
        adaptedFrom: ex.name,
        adaptDir: "easier",
        adaptNote: `Eased from ${ex.name} — you ${why} recently`,
      };
    }
    // nothing easier exists: trim a set instead
    return { ...ex, detail: adjustDetail(ex.detail, -1), adaptNote: `One set fewer — you ${why} recently` };
  }

  // Nailed it many times in a row → try the next rung, unless that rung has
  // already proven too much.
  if (s.p <= STEP_UP_AT && s.done >= STEP_UP_MIN_DONE) {
    const harder = findHarderExercise(ex.name, equipment);
    if (harder && !taken.has(harder.name) && (statFor(stats, harder.name)?.p ?? 0) < 1) {
      const hs = statFor(stats, harder.name);
      return {
        ...harder,
        detail: hs?.rd ? adjustDetail(harder.detail, hs.rd) : harder.detail,
        adaptedFrom: ex.name,
        adaptDir: "harder",
        adaptNote: `Stepped up from ${ex.name} — you've been nailing it`,
      };
    }
  }

  // stuck for three weeks: a different stimulus for two (plateau.ts)
  if (inSwitch(s, nowISO)) {
    const v = plateauVariant(ex, equipment, records?.[statKey(ex.name)]);
    if (v) return v;
  }

  let delta = s.rd ?? 0;
  const notes: string[] = [];
  // more reps (or seconds) first, from the numbers you logged…
  const progressed = applyProgression(ex.detail, s.up);
  if (progressed !== ex.detail) notes.push(progressionNote(ex.detail, s.up!));
  if (s.rd) notes.push(`${s.rd > 0 ? "+" : ""}${s.rd} set${Math.abs(s.rd) === 1 ? "" : "s"}, as you usually adjust`);
  // …and an extra set only while the reps haven't been raised yet
  if (s.p <= VOLUME_AT && !s.up) {
    delta += 1;
    notes.push("+1 set — consistently completed");
  }
  const detail = delta ? adjustDetail(progressed, delta) : progressed;
  if (detail === ex.detail) return ex;
  return { ...ex, detail, adaptNote: notes.filter(Boolean).join(" · ") };
}

// Rewrites a freshly generated session using the athlete's history. Pure:
// the same stats + session always give the same result.
export function adaptSession(
  session: TrainingSession,
  stats: Record<string, ExerciseStat> | undefined,
  equipment: TrainingEquipment,
  skills?: SkillProfile,
  records?: Record<string, { hold?: number; reps?: number }>
): TrainingSession {
  if (!stats || Object.keys(stats).length === 0) return session;
  const now = `${session.dateISO}T12:00:00.000Z`; // the session's own day: same input, same result
  // a swap never lands on something already anywhere in the session
  const taken = new Set(session.sets.flatMap((st) => st.exercises.map((e) => e.name)));
  return {
    ...session,
    sets: session.sets.map((set) => {
      if (HIERARCHY_EXEMPT_SETS.has(set.title)) return set;
      const exercises = set.exercises.map((ex) => {
        if (ex.check) return ex;
        const adapted = applyTiming(adaptOne(ex, stats, equipment, taken, now, skills, records), stats);
        taken.add(adapted.name);
        return adapted;
      });
      return { ...set, exercises };
    }),
  };
}

export function adaptedCount(session: TrainingSession): number {
  return session.sets.reduce((n, s) => n + s.exercises.filter((e) => e.adaptNote).length, 0);
}

// ---- 2. per-skill memory ----

export interface MasteryChange {
  skill: StagedSkillKey;
  from: SkillMastery;
  to: SkillMastery;
}

export interface StageSuggestion {
  skill: StagedSkillKey;
  direction: "up" | "down";
  fromStage: string;
  toStage: string;
}

export interface AdaptationReport {
  masteryChanges: MasteryChange[];
  suggestions: StageSuggestion[];
  feedbackCounts: { done: number; skipped: number; tooHard: number };
  verifications: VerificationEvent[];
  records: PersonalRecord[]; // new personal bests set this session
  sessionRecord?: SessionRecord; // the session just logged, for sharing
  ignoredTimingSamples: number; // timer samples dropped as unreliable
  stageUps?: import("./sports/progress").StageUp[]; // another sport: stages moved up this session
}

export function applySkillFeedback(
  skills: SkillProfile,
  mastery: Partial<Record<StagedSkillKey, SkillMastery>>,
  progress: Partial<Record<StagedSkillKey, SkillProgress>>,
  feedback: ExerciseFeedback[],
  now: Date = new Date()
): {
  mastery: Partial<Record<StagedSkillKey, SkillMastery>>;
  progress: Partial<Record<StagedSkillKey, SkillProgress>>;
  masteryChanges: MasteryChange[];
  suggestions: StageSuggestion[];
} {
  const delta: Partial<Record<StagedSkillKey, number>> = {};

  for (const fb of feedback) {
    if (HIERARCHY_EXEMPT_SETS.has(fb.setTitle) || isChallengeSet(fb.setTitle) || fb.check || fb.hurt) continue;
    const loc = exerciseStage(fb.name);
    if (!loc) continue;
    const userStage = (skills as unknown as Record<string, string>)[loc.skill] ?? "none";
    const rel = stageIndex(loc.skill, loc.stage) - stageIndex(loc.skill, userStage);
    let d = 0;
    const w = feedbackWeight(fb.fatigue);
    if (fb.outcome === "done" && fb.setsDone !== undefined) d = 0; // stopped early: neither credit nor blame
    else if (fb.outcome === "done") d = fb.timing?.struggled ? 0 : rel >= 1 ? 2 : rel === 0 ? 1 : 0;
    // struggling above your stage is expected: it says nothing against your level
    else if (fb.outcome === "tooHard") d = (rel >= 1 ? 0 : -2) * w;
    else d = (rel >= 0 ? -0.5 : 0) * w;
    delta[loc.skill] = (delta[loc.skill] ?? 0) + d;
  }

  const nextMastery = { ...mastery };
  const nextProgress = { ...progress };
  const masteryChanges: MasteryChange[] = [];
  const suggestions: StageSuggestion[] = [];
  const nowISO = now.toISOString();

  for (const skill of Object.keys(delta) as StagedSkillKey[]) {
    const d = delta[skill] ?? 0;
    if (d === 0) continue;
    const prev = nextProgress[skill] ?? { score: 0 };
    let score = prev.score + d;
    const current = (nextMastery[skill] ?? DEFAULT_MASTERY) as SkillMastery;
    const stage = (skills as unknown as Record<string, string>)[skill] ?? "none";
    const order = STAGE_ORDER[skill] ?? [];
    const idx = order.indexOf(stage);
    const snoozed = prev.snoozeUntil && prev.snoozeUntil > nowISO;

    if (score >= SKILL_SCORE_STEP) {
      if (current < 5 && stage !== "none") {
        const to = (current + 1) as SkillMastery;
        nextMastery[skill] = to;
        masteryChanges.push({ skill, from: current, to });
        score = 0;
      } else {
        score = SKILL_SCORE_STEP; // hold at the threshold until the athlete decides
        if (idx >= 0 && idx < order.length - 1 && !snoozed) {
          suggestions.push({ skill, direction: "up", fromStage: stage, toStage: order[idx + 1] });
        }
      }
    } else if (score <= -SKILL_SCORE_STEP) {
      if (current > 1 && stage !== "none") {
        const to = (current - 1) as SkillMastery;
        nextMastery[skill] = to;
        masteryChanges.push({ skill, from: current, to });
        score = 0;
      } else {
        score = -SKILL_SCORE_STEP;
        if (idx > 0 && !snoozed) {
          suggestions.push({ skill, direction: "down", fromStage: stage, toStage: order[idx - 1] });
        }
      }
    }
    nextProgress[skill] = { ...prev, score };
  }

  return { mastery: nextMastery, progress: nextProgress, masteryChanges, suggestions };
}

// The athlete accepted a suggestion: move the stage, reset that skill's
// signal, and start the new stage at a modest mastery.
export function acceptStageSuggestion(
  skills: SkillProfile,
  mastery: Partial<Record<StagedSkillKey, SkillMastery>>,
  progress: Partial<Record<StagedSkillKey, SkillProgress>>,
  s: StageSuggestion
) {
  return {
    skills: { ...skills, [s.skill]: s.toStage } as SkillProfile,
    mastery: { ...mastery, [s.skill]: (s.direction === "up" ? 2 : 4) as SkillMastery },
    progress: { ...progress, [s.skill]: { score: 0 } },
  };
}

export function snoozeStageSuggestion(
  progress: Partial<Record<StagedSkillKey, SkillProgress>>,
  s: StageSuggestion,
  now: Date = new Date()
): Partial<Record<StagedSkillKey, SkillProgress>> {
  const until = new Date(now.getTime() + SNOOZE_DAYS * 86400000).toISOString();
  return { ...progress, [s.skill]: { score: 0, snoozeUntil: until } };
}

export function describeSuggestion(s: StageSuggestion): string {
  const name = SKILL_FIELD_LABEL[s.skill];
  return s.direction === "up"
    ? `You've been consistently completing your ${name} work. Ready to move from ${STAGE_LABEL[s.fromStage] ?? s.fromStage} to ${STAGE_LABEL[s.toStage] ?? s.toStage}?`
    : `${name} at ${STAGE_LABEL[s.fromStage] ?? s.fromStage} has been a struggle lately. Step back to ${STAGE_LABEL[s.toStage] ?? s.toStage} for a while to build it properly?`;
}

// ---- compact history for the AI coach prompts ----
// A few lines the model can use: what's been a struggle, what's going well,
// and which claimed levels are proven. Exercise names only — no personal data.
export function historySummary(
  stats: Record<string, ExerciseStat> | undefined,
  claims: Partial<Record<string, { status: string; value: string | number }>> | undefined,
  nameOf: (key: string) => string = (k) => k
): string {
  const parts: string[] = [];
  const entries = Object.entries(stats ?? {});
  const struggling = entries.filter(([, s]) => s.p >= EASE_AT).map(([k]) => nameOf(k)).slice(0, 4);
  const strong = entries.filter(([, s]) => s.p <= VOLUME_AT).map(([k]) => nameOf(k)).slice(0, 4);
  if (struggling.length) parts.push(`recently too hard or skipped: ${struggling.join(", ")}`);
  if (strong.length) parts.push(`consistently completed: ${strong.join(", ")}`);
  const cl = Object.entries(claims ?? {});
  const verified = cl.filter(([, c]) => c?.status === "verified").map(([k, c]) => `${k}=${c!.value}`).slice(0, 6);
  const shaky = cl.filter(([, c]) => c?.status === "unconfirmed").map(([k, c]) => `${k}=${c!.value}`).slice(0, 4);
  if (verified.length) parts.push(`verified in training: ${verified.join(", ")}`);
  if (shaky.length) parts.push(`claimed but failed a check: ${shaky.join(", ")}`);
  return parts.join("; ");
}

// ---- correcting a mistake after the session ----
// "Too hard" (or a skip) that was really done: take back exactly what it
// did to the exercise's memory and the skill's progress, then count it as
// done. Warm-up/finisher and Skill Check rows don't feed the learning.
export function correctToDone(
  stats: Record<string, ExerciseStat>,
  progress: Partial<Record<StagedSkillKey, SkillProgress>>,
  skills: SkillProfile,
  ex: { name: string; setTitle: string; outcome: ExerciseOutcome; fatigue?: number },
  nowISO: string = new Date().toISOString()
): { stats: Record<string, ExerciseStat>; progress: Partial<Record<StagedSkillKey, SkillProgress>> } {
  if (ex.outcome === "done" || HIERARCHY_EXEMPT_SETS.has(ex.setTitle)) return { stats, progress };
  const w = feedbackWeight(ex.fatigue);
  const k = statKey(ex.name);
  const s = { ...(stats[k] ?? emptyStat(nowISO)) };
  if (ex.outcome === "tooHard") {
    s.tooHard = Math.max(0, s.tooHard - 1);
    s.p = clamp(+(s.p - 2 * w).toFixed(2), P_MIN, P_MAX);
  } else {
    s.skipped = Math.max(0, s.skipped - 1);
    if (s.sk) s.sk -= 1;
    s.p = clamp(+(s.p - 1 * w).toFixed(2), P_MIN, P_MAX);
  }
  s.done += 1;
  s.p = clamp(s.p - 1, P_MIN, P_MAX);

  const nextProgress = { ...progress };
  const loc = exerciseStage(ex.name);
  if (loc) {
    const userStage = (skills as unknown as Record<string, string>)[loc.skill] ?? "none";
    const rel = stageIndex(loc.skill, loc.stage) - stageIndex(loc.skill, userStage);
    const before = ex.outcome === "tooHard" ? (rel >= 1 ? -1 : -2) * w : (rel >= 0 ? -0.5 : 0) * w;
    const asDone = rel >= 1 ? 2 : rel === 0 ? 1 : 0;
    const p = nextProgress[loc.skill] ?? { score: 0 };
    nextProgress[loc.skill] = { ...p, score: +(p.score - before + asDone).toFixed(2) };
  }
  return { stats: { ...stats, [k]: s }, progress: nextProgress };
}

// "I can do this": forget the struggles remembered for an exercise, so
// sessions stop easing it off.
// `key` is the exercise's stats key (statKey of its name).
export function forgetStruggles(stats: Record<string, ExerciseStat>, key: string): Record<string, ExerciseStat> {
  const k = key;
  const s = stats[k];
  if (!s) return stats;
  return { ...stats, [k]: { ...s, p: Math.min(s.p, 0), tooHard: 0, skipped: 0, sk: 0, rd: (s.rd ?? 0) < 0 ? 0 : s.rd } };
}
