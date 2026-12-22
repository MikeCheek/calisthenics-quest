import type { Exercise, TrainingEquipment, TrainingSession, TrainingSet } from "./types";
import { findEntry } from "./exerciseLibrary";
import { fitsEquipment } from "./equipmentNeeds";

// ---------------------------------------------------------------------------
// Challenges: well-known street-workout sets with a name — the muscle-up
// death cycle (1-2-3-4-3-2-1), pyramids, rounds, EMOMs, hold banks. Do one on
// its own, finish today's session with it, put it in a session you build, or
// send it to a friend (nudges.ts carries only its id).
//
// Every exercise is one from the library, so demos, timers, logging and XP
// work as usual; only the sets, reps and rest are the challenge's own.
// Names stay in English, like exercise names; blurbs are in phrases.it.ts.
// ---------------------------------------------------------------------------

export type ChallengeLevel = "beginner" | "intermediate" | "advanced";
export type ChallengeKind = "ladder" | "rounds" | "emom" | "hold" | "volume";

export interface ChallengeStep {
  name: string; // a library exercise
  detail: string; // instead of the exercise's own
  rest: number; // seconds after each set (and before the next exercise)
}

export interface Challenge {
  id: string; // travels in nudges and saved sessions: never rename one
  name: string;
  level: ChallengeLevel;
  kind: ChallengeKind;
  scheme: string; // the challenge in a few characters, the same in every language
  blurb: string; // English; Italian in phrases.it.ts
  blocks: ChallengeStep[][]; // one per round
}

const step = (name: string, detail: string, rest: number): ChallengeStep => ({ name, detail, rest });
const rounds = (n: number, steps: ChallengeStep[]) => Array.from({ length: n }, () => steps);

export const LEVELS: ChallengeLevel[] = ["beginner", "intermediate", "advanced"];
export const LEVEL_LABEL: Record<ChallengeLevel, string> = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" };
export const KIND_LABEL: Record<ChallengeKind, string> = { ladder: "Ladder", rounds: "Rounds", emom: "EMOM", hold: "Hold", volume: "Volume" };

export const CHALLENGES: Challenge[] = [
  // ---- muscle-up ----
  {
    id: "mu-death-cycle",
    name: "Muscle-up death cycle",
    level: "advanced",
    kind: "ladder",
    scheme: "1-2-3-4-3-2-1",
    blurb: "Climb to four muscle-ups and come back down: 16 in all, with a minute between sets.",
    blocks: [[step("Strict muscle-ups", "7 x 1-2-3-4-3-2-1 reps", 60)]],
  },
  {
    id: "mu-mini-cycle",
    name: "Mini death cycle",
    level: "advanced",
    kind: "ladder",
    scheme: "1-2-3-2-1",
    blurb: "The death cycle for your first sets of three: nine muscle-ups, a little more rest.",
    blocks: [[step("Strict muscle-ups", "5 x 1-2-3-2-1 reps", 90)]],
  },
  {
    id: "mu-band-cycle",
    name: "Banded death cycle",
    level: "intermediate",
    kind: "ladder",
    scheme: "1-2-3-4-3-2-1",
    blurb: "The same climb with a band, to learn the rhythm before you drop it.",
    blocks: [[step("Band-assisted muscle-ups", "7 x 1-2-3-4-3-2-1 reps", 75)]],
  },
  {
    id: "mu-emom",
    name: "Muscle-up clock",
    level: "advanced",
    kind: "emom",
    scheme: "10 min × 2",
    blurb: "Two muscle-ups at the start of every minute, for ten minutes. What's left of the minute is your rest.",
    blocks: [[step("Muscle-up EMOM", "10 min, 2 reps per minute", 60)]],
  },
  {
    id: "mu-sandwich",
    name: "Bar sandwich",
    level: "advanced",
    kind: "rounds",
    scheme: "3 × (2 + 5 + 8)",
    blurb: "Muscle-ups, pull-ups and straight bar dips without leaving the bar. Three rounds.",
    blocks: rounds(3, [step("Strict muscle-ups", "1 x 2 reps", 20), step("Pull-ups", "1 x 5 reps", 20), step("Straight bar dips", "1 x 8 reps", 90)]),
  },
  // ---- pull and push ----
  {
    id: "pull-pyramid",
    name: "Pull-up pyramid",
    level: "intermediate",
    kind: "ladder",
    scheme: "1-2-3-4-5-4-3-2-1",
    blurb: "Up to five and back down: 25 pull-ups before you notice.",
    blocks: [[step("Pull-ups", "9 x 1-2-3-4-5-4-3-2-1 reps", 45)]],
  },
  {
    id: "pull-countdown",
    name: "Pull-up countdown",
    level: "advanced",
    kind: "ladder",
    scheme: "10-9-8-…-1",
    blurb: "Start at ten and take one off each set: 55 pull-ups, the hardest ones first.",
    blocks: [[step("Pull-ups", "10 x 10-9-8-7-6-5-4-3-2-1 reps", 60)]],
  },
  {
    id: "pull-century",
    name: "The century",
    level: "advanced",
    kind: "volume",
    scheme: "10 × 10",
    blurb: "A hundred pull-ups in ten sets. Log what you really get: next time you'll have a number to beat.",
    blocks: [[step("Pull-ups", "10 x 10 reps", 120)]],
  },
  {
    id: "row-ladder",
    name: "Row ladder",
    level: "beginner",
    kind: "ladder",
    scheme: "4-6-8-6-4",
    blurb: "A first ladder for anyone still building up to pull-ups.",
    blocks: [[step("Australian / inverted rows", "5 x 4-6-8-6-4 reps", 60)]],
  },
  {
    id: "dip-pyramid",
    name: "Dip pyramid",
    level: "intermediate",
    kind: "ladder",
    scheme: "2-4-6-8-6-4-2",
    blurb: "32 dips, two more each set to the top and two fewer on the way down.",
    blocks: [[step("Parallel bar dips", "7 x 2-4-6-8-6-4-2 reps", 60)]],
  },
  {
    id: "push-countdown",
    name: "Push-up countdown",
    level: "intermediate",
    kind: "ladder",
    scheme: "20-18-16-…-2",
    blurb: "110 push-ups, no equipment, anywhere. The rest is short on purpose.",
    blocks: [[step("Push-ups", "10 x 20-18-16-14-12-10-8-6-4-2 reps", 45)]],
  },
  {
    id: "push-starter",
    name: "Push-up steps",
    level: "beginner",
    kind: "ladder",
    scheme: "2-4-6-4-2",
    blurb: "18 clean push-ups in five small sets. Hands on a bench if you need it.",
    blocks: [[step("Push-ups", "5 x 2-4-6-4-2 reps", 60)]],
  },
  // ---- whole body ----
  {
    id: "park-classic",
    name: "Park classic",
    level: "intermediate",
    kind: "rounds",
    scheme: "4 × (5 + 10 + 15 + 20)",
    blurb: "Pull-ups, dips, push-ups, squats: four rounds of everything a park has.",
    blocks: rounds(4, [step("Pull-ups", "1 x 5 reps", 20), step("Parallel bar dips", "1 x 10 reps", 20), step("Push-ups", "1 x 15 reps", 20), step("Bodyweight squats", "1 x 20 reps", 90)]),
  },
  {
    id: "burpee-pull-21",
    name: "21-15-9",
    level: "advanced",
    kind: "rounds",
    scheme: "21-15-9",
    blurb: "Pull-ups and burpees, fewer each round. Split the sets as you like, but don't stop.",
    blocks: [21, 15, 9].map((n) => [step("Pull-ups", `1 x ${n} reps`, 20), step("Burpees", `1 x ${n} reps`, 60)]),
  },
  {
    id: "floor-is-yours",
    name: "The floor is yours",
    level: "beginner",
    kind: "rounds",
    scheme: "3 × (10 + 15 + 20)",
    blurb: "Push-ups, squats and mountain climbers. No bar, no excuses.",
    blocks: rounds(3, [step("Push-ups", "1 x 10 reps", 20), step("Bodyweight squats", "1 x 15 reps", 20), step("Mountain climbers", "1 x 20 reps", 60)]),
  },
  {
    id: "burpee-countdown",
    name: "Burpee countdown",
    level: "intermediate",
    kind: "ladder",
    scheme: "10-8-6-4-2",
    blurb: "30 burpees to empty the tank at the end of a session.",
    blocks: [[step("Burpees", "5 x 10-8-6-4-2 reps", 30)]],
  },
  // ---- legs and core ----
  {
    id: "pistol-cycle",
    name: "Pistol death cycle",
    level: "advanced",
    kind: "ladder",
    scheme: "1-2-3-4-3-2-1",
    blurb: "The death cycle for legs: 16 pistol squats on each side.",
    blocks: [[step("Pistol squats", "7 x 1-2-3-4-3-2-1 reps per side", 60)]],
  },
  {
    id: "toes-countdown",
    name: "Toes-to-bar countdown",
    level: "intermediate",
    kind: "ladder",
    scheme: "10-8-6-4-2",
    blurb: "30 toes-to-bar, no swinging. Your grip will complain first.",
    blocks: [[step("Toes-to-bar", "5 x 10-8-6-4-2 reps", 60)]],
  },
  // ---- holds ----
  {
    id: "hang-bank",
    name: "Three-minute hang",
    level: "beginner",
    kind: "hold",
    scheme: "3 min",
    blurb: "Collect three minutes hanging from the bar, in as few goes as you can.",
    blocks: [[step("Dead hangs", "4 x max hold, accumulate 180s", 60)]],
  },
  {
    id: "handstand-bank",
    name: "Two minutes upside down",
    level: "intermediate",
    kind: "hold",
    scheme: "2 min",
    blurb: "Two minutes of wall handstand in total. Come down before your shape goes.",
    blocks: [[step("Wall handstand holds", "4 x max hold, accumulate 120s", 75)]],
  },
  {
    id: "lsit-minute",
    name: "L-sit minute",
    level: "advanced",
    kind: "hold",
    scheme: "60 s",
    blurb: "One minute of full L-sit, split however you have to.",
    blocks: [[step("Full L-sit holds", "6 x max hold, accumulate 60s", 60)]],
  },
  {
    id: "lever-drop-set",
    name: "Front lever drop set",
    level: "advanced",
    kind: "rounds",
    scheme: "3 × (5s + 8s + 12s)",
    blurb: "Straddle, then advanced tuck, then tuck: make the lever easier, never stop holding for long.",
    blocks: rounds(3, [step("Straddle front lever holds", "1 x 5s", 20), step("Advanced tuck holds", "1 x 8s", 20), step("Tuck front lever holds", "1 x 12s", 90)]),
  },
];

const BY_ID = new Map(CHALLENGES.map((c) => [c.id, c]));
export const getChallenge = (id: unknown): Challenge | null => (typeof id === "string" ? BY_ID.get(id) ?? null : null);

/** the challenge as blocks of a session, one per round ("Park classic · Round 2") */
export function challengeSets(c: Challenge): TrainingSet[] {
  return c.blocks.map((steps, i) => ({
    track: "finisher" as const,
    title: c.blocks.length > 1 ? `${c.name} · Round ${i + 1}` : c.name,
    exercises: steps.map((s): Exercise => ({ ...(findEntry(s.name)?.exercise ?? { name: s.name }), detail: s.detail, restSeconds: s.rest })),
  }));
}

// A challenge's numbers are its own, not picked for your level, so finishing
// or missing them teaches the app nothing about what to prescribe next.
export const isChallengeSet = (title: string): boolean => CHALLENGES.some((c) => title === c.name || title.startsWith(`${c.name} · `));

/** today's session with a challenge at the end (once) */
export function withChallenge(session: TrainingSession, c: Challenge | null): TrainingSession {
  if (!c || session.sets.some((s) => isChallengeSet(s.title))) return session;
  return { ...session, sets: [...session.sets, ...challengeSets(c)] };
}

export const challengeFits = (c: Challenge, equipment: TrainingEquipment): boolean => c.blocks.every((b) => b.every((s) => fitsEquipment(s, equipment)));

/** each exercise once, in order, with its prescription in the first round */
export function challengeExercises(c: Challenge): ChallengeStep[] {
  const seen = new Set<string>();
  return c.blocks.flat().filter((s) => !seen.has(s.name) && seen.add(s.name));
}

// ---- the challenge added to today's session (this device, today only) ----

const TODAY_KEY = "barquests:todayChallenge";
const day = () => new Date().toISOString().slice(0, 10);

export function readTodayChallenge(): Challenge | null {
  try {
    const v = JSON.parse(localStorage.getItem(TODAY_KEY) ?? "null") as { day?: string; id?: string } | null;
    return v?.day === day() ? getChallenge(v.id) : null;
  } catch {
    return null;
  }
}

export function saveTodayChallenge(c: Challenge | null): void {
  try {
    if (c) localStorage.setItem(TODAY_KEY, JSON.stringify({ day: day(), id: c.id }));
    else localStorage.removeItem(TODAY_KEY);
  } catch {
    /* storage unavailable: nothing to remember */
  }
}
