import type { ExerciseRecord, SessionRecord } from "./types";
import { setsOf } from "./customSession";
import { formatSets } from "./timingLearning";

// ---------------------------------------------------------------------------
// What a finished session amounts to, for its share card and its summary in
// the history: the work sets done, the reps and the seconds held that were
// logged, the skill checks and the main exercises with their numbers. The
// warm-up and the finisher / cool-down don't count as work.
// ---------------------------------------------------------------------------

const NOT_WORK = new Set(["Warm-Up", "Final Hits", "Cool-Down"]);
const isCheck = (e: ExerciseRecord) => /^Skill check:/i.test(e.name) || e.checkResult !== undefined;

export interface SessionTotals {
  sets: number; // work sets done
  reps: number; // logged reps, all work sets
  holdSec: number; // logged seconds held
  checks: { name: string; result: string; videoKey?: string }[];
  top: { name: string; sets?: string }[]; // the work done, main focus first
  videoKeys: string[]; // clips recorded in it (on this device)
}

const setsDone = (e: ExerciseRecord) => e.sets?.length || e.setsDone || (e.detail ? setsOf(e.detail) : 1);

export function sessionTotals(r: SessionRecord): SessionTotals {
  const work = r.exercises.filter((e) => e.outcome === "done" && !NOT_WORK.has(e.setTitle));
  let sets = 0;
  let reps = 0;
  let holdSec = 0;
  for (const e of work) {
    if (isCheck(e)) continue;
    sets += setsDone(e);
    for (const s of e.sets ?? []) {
      reps += s.reps ?? 0;
      holdSec += s.holdSec ?? 0;
    }
  }
  const checks = r.exercises
    .filter((e) => isCheck(e) && e.checkResult !== undefined && e.checkResult !== false)
    .map((e) => ({
      name: e.name.replace(/^Skill check:\s*/i, ""),
      // a hold check's detail is "1 x 10s"; reps ones say reps
      result: typeof e.checkResult === "number" ? (/^\d+\s*x\s*\d+s$/i.test(e.detail ?? "") ? `${e.checkResult}s` : `${e.checkResult} reps`) : "✓",
      videoKey: e.videoKey,
    }));
  const main = (e: ExerciseRecord) => (e.setTitle.startsWith("Main Focus") ? 0 : 1);
  const top = work
    .filter((e) => !isCheck(e))
    .sort((a, b) => main(a) - main(b))
    .map((e) => ({ name: e.name, sets: formatSets(e.sets) }));
  const videoKeys = r.exercises.map((e) => e.videoKey).filter((k): k is string => !!k);
  return { sets, reps, holdSec, checks, top, videoKeys };
}

/** "1:05" for 65 seconds, "40s" under a minute */
export const holdLabel = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}s`);

/** a session with the place and weather the athlete set (null: none) */
export function withDetails(r: SessionRecord, d: { place: string | null; weather: SessionRecord["weather"] | null }): SessionRecord {
  const next: SessionRecord = { ...r };
  if (d.place) next.place = d.place;
  else delete next.place;
  if (r.park && d.place !== r.park.name) delete next.park;
  if (d.weather) next.weather = d.weather;
  else delete next.weather;
  return next;
}
