"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, Swords } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import Nav from "@/components/Nav";
import PageLoading from "@/components/PageLoading";
import ChallengeSheet from "@/components/challenges/ChallengeSheet";
import { CHALLENGES, KIND_LABEL, LEVELS, LEVEL_LABEL, challengeFits, getChallenge, type Challenge, type ChallengeLevel } from "@/lib/challenges";

// Named challenges (lib/challenges.ts): do one now, finish today's session
// with it, or send it to a friend. ?c=<id> opens one (a friend's challenge).
export default function ChallengesPage() {
  return (
    <Suspense fallback={<PageLoading variant="list" />}>
      <Challenges />
    </Suspense>
  );
}

function Challenges() {
  const { user, userDoc, loading } = useAuth();
  const { tx } = useLanguage();
  const router = useRouter();
  const wanted = useSearchParams().get("c");
  const [level, setLevel] = useState<ChallengeLevel | "all">("all");
  const [open, setOpen] = useState<Challenge | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/");
    else if (userDoc && !userDoc.onboarded) router.replace("/onboarding");
  }, [loading, user, userDoc, router]);

  useEffect(() => {
    const c = getChallenge(wanted);
    if (c) setOpen(c);
  }, [wanted]);

  if (loading || !userDoc) return <PageLoading variant="list" />;

  const close = () => {
    setOpen(null);
    // so the same friend's challenge can be opened again
    if (wanted) router.replace("/challenges", { scroll: false });
  };

  return (
    <>
      <Nav />
      <main id="main" tabIndex={-1} className="max-w-3xl mx-auto px-4 py-6 pb-24 sm:pb-6 space-y-4">
        <div>
          <h1 className="heading text-2xl text-zinc-100 flex items-center gap-2">
            <Swords size={24} className="text-orange-400" aria-hidden /> {tx("Challenges")}
          </h1>
          <p className="text-sm text-zinc-400">{tx("Do one now, finish today's session with it, or send it to a friend.")}</p>
        </div>

        <div className="flex gap-2 flex-wrap" role="group" aria-label={tx("Level")}>
          {(["all", ...LEVELS] as const).map((l) => (
            <button
              key={l}
              onClick={() => setLevel(l)}
              aria-pressed={level === l}
              className={`min-h-11 px-4 rounded-full border text-sm ${level === l ? "border-orange-500 bg-orange-500/15 text-orange-300" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`}
            >
              {tx(l === "all" ? "All" : LEVEL_LABEL[l])}
            </button>
          ))}
        </div>

        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CHALLENGES.filter((c) => level === "all" || c.level === level).map((c) => (
            <li key={c.id}>
              <button onClick={() => setOpen(c)} className="panel w-full h-full p-4 text-left hover:border-orange-500/60 flex items-center gap-2">
                <span className="flex-1 min-w-0">
                  <span className="block text-xs text-zinc-400">
                    {tx(LEVEL_LABEL[c.level])} · {tx(KIND_LABEL[c.kind])}
                  </span>
                  <span className="block heading text-base text-zinc-100 mt-0.5">{c.name}</span>
                  <span className="block stat-mono text-sm text-orange-400 mt-0.5">{c.scheme}</span>
                  {!challengeFits(c, userDoc.equipment) && <span className="block text-xs text-amber-300 mt-1">{tx("Needs kit you haven't listed")}</span>}
                </span>
                <ChevronRight size={18} className="text-zinc-400 shrink-0" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </main>
      <ChallengeSheet key={open?.id ?? "none"} challenge={open} onClose={close} />
    </>
  );
}
