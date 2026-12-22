"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarPlus, Clock, ListPlus, Play, Sparkles } from "lucide-react";
import Modal from "@/components/Modal";
import ExerciseDemo from "@/components/ExerciseDemo";
import ChallengeFriends from "./ChallengeFriends";
import { readDraft, writeDraft } from "@/components/ExerciseBrowser";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/context/ToastContext";
import { useTrainingSession } from "@/context/TrainingSessionContext";
import { LEVEL_LABEL, challengeExercises, challengeFits, saveTodayChallenge, type Challenge } from "@/lib/challenges";
import { MAX_ITEMS, challengeSession } from "@/lib/customSession";
import { estimateExercisesMinutes } from "@/lib/exerciseTiming";
import { localizeDetail } from "@/lib/i18n/detail";
import { plannedXp } from "@/lib/sessionXp";
import { activeSportOf } from "@/lib/sports";

// One challenge: what it is, and the four things to do with it.
export default function ChallengeSheet({ challenge: c, onClose }: { challenge: Challenge | null; onClose: () => void }) {
  const { userDoc } = useAuth();
  const { tx, locale } = useLanguage();
  const toast = useToast();
  const { session, startSession } = useTrainingSession();
  const [warmup, setWarmup] = useState(true);
  const [replacing, setReplacing] = useState(false);

  if (!c || !userDoc) return null;
  const alone = challengeSession(c, { warmup: false, equipment: userDoc.equipment });
  if (!alone) return null;
  const exercises = challengeExercises(c);

  const start = () => {
    if (session && !replacing) return setReplacing(true);
    const s = challengeSession(c, { warmup, equipment: userDoc.equipment });
    if (!s) return;
    onClose();
    startSession(s);
  };

  const addToToday = () => {
    saveTodayChallenge(c);
    toast.success(tx("{ex} is now at the end of today's session.", { ex: c.name }));
    onClose();
  };

  const addToBuild = () => {
    const d = readDraft();
    if (d.items.some((i) => i.challenge === c.id)) return toast.info(tx("Already in your session."));
    if (d.items.length >= MAX_ITEMS) return toast.error(tx("Your session is full — remove an exercise first."));
    writeDraft({ ...d, items: [...d.items, { name: c.name, challenge: c.id }] });
    toast.success(tx("Added to your session — open Build a session to start it."));
  };

  return (
    <Modal open onClose={onClose} title={c.name}>
      <div className="space-y-4">
        <div>
          <p className="stat-mono text-2xl text-orange-400">{c.scheme}</p>
          <p className="text-sm text-zinc-400 flex items-center gap-3 mt-1">
            <span>{tx(LEVEL_LABEL[c.level])}</span>
            <span className="flex items-center gap-1">
              <Clock size={13} aria-hidden /> {tx("~{n} min", { n: estimateExercisesMinutes(alone.sets.flatMap((s) => s.exercises)) })}
            </span>
            <span className="stat-mono flex items-center gap-1">
              <Sparkles size={13} aria-hidden /> +{plannedXp(alone)} XP
            </span>
          </p>
        </div>
        {exercises.length === 1 && <ExerciseDemo exerciseName={exercises[0].name} width={160} className="mx-auto" />}
        <p className="text-sm text-zinc-200">{tx(c.blurb)}</p>
        <div className="rounded-xl bg-zinc-950/50 p-3">
          {c.blocks.length > 1 && <p className="text-xs text-zinc-400 mb-1">{tx("{n} rounds — the first one:", { n: c.blocks.length })}</p>}
          <ul className="space-y-1.5">
            {exercises.map((e) => (
              <li key={e.name} className="text-sm">
                <span className="block text-zinc-100">{e.name}</span>
                <span className="block text-zinc-400">
                  {localizeDetail(e.detail, locale)}
                  {!/per minute/.test(e.detail) && ` · ${tx("rest {n}s", { n: e.rest })}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
        {!challengeFits(c, userDoc.equipment) && <p className="text-sm text-amber-300">{tx("Your equipment doesn't include this — you can still do it if you're somewhere that has it.")}</p>}

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm text-zinc-300 min-h-11">
            <input type="checkbox" checked={warmup} onChange={(e) => setWarmup(e.target.checked)} className="w-5 h-5 accent-orange-500" />
            {tx("Warm up first (about 3 minutes)")}
          </label>
          {replacing && <p className="text-sm text-amber-300">{tx("A session is in progress — starting this one replaces it. Tap again to go ahead.")}</p>}
          <button onClick={start} className="w-full h-12 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 text-base font-semibold flex items-center justify-center gap-2">
            <Play size={18} aria-hidden /> {replacing ? tx("Replace and start") : tx("Do it now")}
          </button>
          {activeSportOf(userDoc) === "calisthenics" && (
            <button onClick={addToToday} className="w-full h-11 rounded-xl border border-zinc-600 text-zinc-100 text-sm flex items-center justify-center gap-2">
              <CalendarPlus size={16} aria-hidden /> {tx("Finish today's session with it")}
            </button>
          )}
          <button onClick={addToBuild} className="w-full h-11 rounded-xl border border-zinc-600 text-zinc-100 text-sm flex items-center justify-center gap-2">
            <ListPlus size={16} aria-hidden /> {tx("Add to a session I'm building")}
          </button>
        </div>

        <ChallengeFriends challenge={c} />
        <p className="text-xs text-zinc-400">
          {tx("Stop when your form goes: a partial challenge still counts.")}{" "}
          <Link href="/training" className="underline underline-offset-2 hover:text-orange-300">
            {tx("Open today's session")}
          </Link>
        </p>
      </div>
    </Modal>
  );
}
