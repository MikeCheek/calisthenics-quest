import { test } from "node:test";
import assert from "node:assert/strict";
import { CHALLENGES, KIND_LABEL, LEVEL_LABEL, challengeSets, getChallenge, isChallengeSet, withChallenge } from "../src/lib/challenges";
import { buildCustomSession, challengeSession } from "../src/lib/customSession";
import { findEntry } from "../src/lib/exerciseLibrary";
import { adjustDetail, estimateExercisesMinutes, parseTiming, repLadder, targetCount } from "../src/lib/exerciseTiming";
import { exerciseVolume } from "../src/lib/volumeTotals";
import { applyExerciseFeedback, applySkillFeedback } from "../src/lib/adaptation";
import { challengeNudge, isChallengeNudge, nudgeChallenge, pickNudge, renderNudge, validNudge, type NudgeContext } from "../src/lib/nudges";
import { speakableDetail } from "../src/lib/voice";
import { localizeDetail } from "../src/lib/i18n/detail";
import { translate } from "../src/lib/i18n/tx";
import { DEFAULT_EQUIPMENT, DEFAULT_SKILLS, type ExerciseFeedback, type TrainingSession } from "../src/lib/types";

const cycle = getChallenge("mu-death-cycle")!;
const LADDER = "7 x 1-2-3-4-3-2-1 reps";

test("every challenge uses library exercises, with unique ids, names and set titles", () => {
  assert.equal(new Set(CHALLENGES.map((c) => c.id)).size, CHALLENGES.length);
  assert.equal(new Set(CHALLENGES.map((c) => c.name)).size, CHALLENGES.length);
  for (const c of CHALLENGES) {
    for (const s of c.blocks.flat()) assert.ok(findEntry(s.name), `${c.id}: no exercise "${s.name}"`);
    const sets = challengeSets(c);
    // screens and XP key on the block's title and the exercise's name
    assert.equal(new Set(sets.map((s) => s.title)).size, sets.length, c.id);
    for (const s of sets) {
      assert.equal(new Set(s.exercises.map((e) => e.name)).size, s.exercises.length, c.id);
      assert.ok(isChallengeSet(s.title), s.title);
    }
  }
});

test("a ladder states as many sets as it has steps", () => {
  for (const c of CHALLENGES)
    for (const s of c.blocks.flat()) {
      const l = repLadder(s.detail);
      if (/\d-\d+-\d/.test(s.detail)) assert.ok(l, s.detail);
      if (l) assert.equal(s.detail.match(/(?:\d+-)+\d+/)![0].split("-").length, parseTiming(s.detail).sets, s.detail);
    }
});

test("the muscle-up death cycle: a target for each set, 16 reps in all", () => {
  assert.deepEqual(repLadder(LADDER), [1, 2, 3, 4, 3, 2, 1]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((n) => targetCount(LADDER, n)), [1, 2, 3, 4, 3, 2, 1]);
  assert.equal(parseTiming(LADDER).isTimed, false);
  assert.equal(exerciseVolume({ outcome: "done", detail: LADDER }).reps, 16);
  assert.equal(exerciseVolume({ outcome: "done", detail: LADDER, setsDone: 4 }).reps, 10);
  assert.equal(exerciseVolume({ outcome: "done", detail: `${LADDER} per side` }).reps, 32);
  // 16 reps and six one-minute rests
  assert.equal(estimateExercisesMinutes([{ name: "Strict muscle-ups", detail: LADDER, restSeconds: 60 }]), 7);
});

test("ranges are still ranges", () => {
  for (const d of ["3 x 8-10 reps", "4 x 5 reps", "3 x 5 reps, 3s down / 3s up"]) assert.equal(repLadder(d), null, d);
  assert.equal(targetCount("3 x 8-10 reps", 2), 8);
  assert.equal(adjustDetail("3 x 8-10 reps", 1), "4 x 8-10 reps");
});

test("easing a ladder drops its last steps, and it never grows or turns into a range", () => {
  assert.equal(adjustDetail(LADDER, -1), "6 x 1-2-3-4-3-2 reps");
  assert.equal(adjustDetail(LADDER, 2), LADDER);
  assert.equal(adjustDetail("3 x 1-2-3 reps", -2), "3 x 1-2-3 reps");
});

test("a ladder is read out step by step", () => {
  assert.equal(speakableDetail(LADDER, "en"), "7 sets of 1, 2, 3, 4, 3, 2, 1 reps");
  assert.equal(speakableDetail(LADDER, "it"), "7 serie da 1, 2, 3, 4, 3, 2, 1 ripetizioni");
  assert.equal(localizeDetail(LADDER, "it"), "7 × 1-2-3-4-3-2-1 rip.");
});

test("on its own, in a session you build, or at the end of today's", () => {
  const opts = { warmup: false, equipment: DEFAULT_EQUIPMENT };
  const alone = challengeSession(cycle, opts)!;
  assert.equal(alone.focusLabel, "Muscle-up death cycle");
  assert.deepEqual(alone.sets.map((s) => s.title), ["Muscle-up death cycle"]);
  assert.equal(alone.sets[0].exercises[0].detail, LADDER);
  assert.equal(challengeSession(cycle, { ...opts, warmup: true })!.sets[0].track, "warmup");

  const built = buildCustomSession("Mine", [{ name: "Push-ups", sets: 3 }, { name: "Park classic", challenge: "park-classic" }], opts)!;
  assert.deepEqual(built.sets.map((s) => s.title), ["Your session", "Park classic · Round 1", "Park classic · Round 2", "Park classic · Round 3", "Park classic · Round 4"]);

  const today = { id: "t", dateISO: "2026-12-22", focusLabel: "Pull", estXp: 0, sets: [{ track: "pullStrength", title: "Strength", exercises: [] }] } as TrainingSession;
  const ended = withChallenge(today, cycle);
  assert.deepEqual(ended.sets.map((s) => s.title), ["Strength", "Muscle-up death cycle"]);
  assert.equal(withChallenge(ended, cycle), ended); // once
  assert.equal(withChallenge(today, null), today);
});

test("a challenge doesn't change what the app prescribes — unless it hurt", () => {
  const fb = (x: Partial<ExerciseFeedback>): ExerciseFeedback[] => [{ name: "Strict muscle-ups", setTitle: cycle.name, outcome: "tooHard", ...x }];
  assert.deepEqual(applyExerciseFeedback({}, fb({})), {});
  assert.equal(Object.keys(applyExerciseFeedback({}, fb({ outcome: "skipped", hurt: true }))).length, 1);
  assert.deepEqual(applySkillFeedback({ ...DEFAULT_SKILLS, muscleUp: "single" }, {}, {}, fb({})).progress, {});
});

test("sent to a friend: only the id travels, and it's shown in their language", () => {
  const n = challengeNudge("mu-death-cycle", "Mike Cheek", "Sara Rossi");
  assert.equal(renderNudge("en", n), "Mike challenges you: Muscle-up death cycle (1-2-3-4-3-2-1). Are you in?");
  assert.match(renderNudge("it", n)!, /^Mike ti sfida: Muscle-up death cycle \(1-2-3-4-3-2-1\)/);
  assert.ok(isChallengeNudge(n.id)); // so "Done!" is one of the replies
  assert.equal(nudgeChallenge(validNudge(JSON.parse(JSON.stringify(n))))?.id, "mu-death-cycle");
  assert.equal(validNudge({ id: "h-challenge", vars: { sender: "Mike", c: "nope" } }), null);
  assert.equal(validNudge({ id: "h-challenge", vars: { sender: "Mike" } }), null);
  // never picked at random: it needs a challenge
  const ctx: NudgeContext = { sender: "A", name: "B", senderWeek: { sessions: 0, xp: 0 }, friendWeek: { sessions: 0, xp: 0 }, senderStreak: 0, friendStreak: 0, friendLevel: 1 };
  for (let i = 0; i < 200; i++) assert.notEqual(pickNudge(ctx, { mood: "challenge" }).id, "h-challenge");
});

test("blurbs, labels and round titles are in Italian; names stay English", () => {
  for (const c of CHALLENGES) {
    assert.notEqual(translate("it", c.blurb), c.blurb, c.id);
    assert.equal(translate("it", c.name), c.name);
  }
  for (const l of [...Object.values(LEVEL_LABEL), KIND_LABEL.ladder, KIND_LABEL.rounds, KIND_LABEL.hold]) assert.notEqual(translate("it", l), l, l);
  assert.equal(translate("it", "Park classic · Round 2"), "Park classic · Giro 2");
});
