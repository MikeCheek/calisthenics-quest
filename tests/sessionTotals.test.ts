import { test } from "node:test";
import assert from "node:assert/strict";
import { holdLabel, sessionTotals, withDetails } from "../src/lib/sessionTotals";
import { clipMaxSeconds, RECORDER_MIMES } from "../src/lib/videoProof";
import { skyOf } from "../src/lib/weather";
import type { SessionRecord } from "../src/lib/types";

const record: SessionRecord = {
  finishedAt: "2026-11-18T18:00:00Z",
  focusLabel: "Front Lever",
  xp: 100,
  park: { id: "osm-1", name: "Parco Nord" },
  exercises: [
    { name: "Arm circles", setTitle: "Warm-Up", outcome: "done", detail: "2 x 30s" },
    { name: "Skill check: Tuck Front Lever", setTitle: "Skill Check", outcome: "done", detail: "1 x 10s", checkResult: 12, videoKey: "tuck-1.mp4" },
    { name: "Tuck front lever holds", setTitle: "Main Focus — Front Lever", outcome: "done", sets: [{ holdSec: 10 }, { holdSec: 9 }] },
    { name: "Pull-ups", setTitle: "Accessory — Pull Strength", outcome: "done", detail: "4 x 8 reps", sets: [{ reps: 8 }, { reps: 8 }, { reps: 7 }] },
    { name: "Dips", setTitle: "Accessory — Push Strength", outcome: "done", detail: "3 x 10 reps" },
    { name: "Archer pull-ups", setTitle: "Accessory — Pull Strength", outcome: "tooHard" },
    { name: "Burpees", setTitle: "Final Hits", outcome: "done", detail: "1 x 60s" },
  ],
};

test("a session's totals: work sets, logged reps and holds, its checks and clips", () => {
  const t = sessionTotals(record);
  assert.equal(t.sets, 2 + 3 + 3, "warm-up, finisher and the check aren't work; unlogged sets come from the plan");
  assert.equal(t.reps, 23);
  assert.equal(t.holdSec, 19);
  assert.deepEqual(t.checks, [{ name: "Tuck Front Lever", result: "12s", videoKey: "tuck-1.mp4" }]);
  assert.equal(t.top[0].name, "Tuck front lever holds", "main focus first");
  assert.deepEqual(t.videoKeys, ["tuck-1.mp4"]);
  assert.equal(holdLabel(45), "45s");
  assert.equal(holdLabel(75), "1:15");
});

test("a past session's place and weather, as set", () => {
  const moved = withDetails(record, { place: "Home", weather: { sky: "rain", temp: 9 } });
  assert.equal(moved.place, "Home");
  assert.equal(moved.park, undefined, "not at the park any more");
  assert.deepEqual(moved.weather, { sky: "rain", temp: 9 });
  const same = withDetails(record, { place: "Parco Nord", weather: null });
  assert.deepEqual(same.park, record.park);
  assert.equal(same.weather, undefined);
});

test("clips run as long as the attempt needs; recorders that play everywhere first", () => {
  assert.equal(clipMaxSeconds({ kind: "hold", target: 10 }), 27);
  assert.equal(clipMaxSeconds({ kind: "hold", target: 60 }), 102);
  assert.equal(clipMaxSeconds({ kind: "hold", target: 200 }), 120);
  assert.equal(clipMaxSeconds({ kind: "reps", target: 5 }), 32);
  assert.equal(clipMaxSeconds({ kind: "pass", target: 1 }), 45);
  assert.match(RECORDER_MIMES[0], /mp4/);
  assert.equal(RECORDER_MIMES.at(-1), "video/webm;codecs=vp9", "VP9 last: black clips on some phones");
});

test("weather codes in a word", () => {
  assert.equal(skyOf(0), "clear");
  assert.equal(skyOf(3), "cloudy");
  assert.equal(skyOf(45), "fog");
  assert.equal(skyOf(63), "rain");
  assert.equal(skyOf(73), "snow");
  assert.equal(skyOf(95), "storm");
});
