"use client";

import Link from "next/link";
import { ChevronRight, Swords, X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type { Challenge } from "@/lib/challenges";

// Under today's session: finish it with a challenge, or take it off again.
export default function TodayChallenge({ challenge, onRemove }: { challenge: Challenge | null; onRemove: () => void }) {
  const { tx } = useLanguage();
  if (!challenge)
    return (
      <Link href="/challenges" className="panel p-3 flex items-center gap-3 hover:border-orange-500/60">
        <Swords size={20} className="text-orange-400" aria-hidden />
        <span className="flex-1 text-sm text-zinc-100">{tx("Finish with a challenge")}</span>
        <ChevronRight size={18} className="text-zinc-400" aria-hidden />
      </Link>
    );
  return (
    <div className="panel p-3 flex items-center gap-3 border-orange-500/40">
      <Swords size={20} className="text-orange-400 shrink-0" aria-hidden />
      <span className="flex-1 min-w-0">
        <span className="block text-xs text-zinc-400">{tx("Today ends with")}</span>
        <span className="block text-sm text-zinc-100">
          {challenge.name} · <span className="stat-mono text-orange-400">{challenge.scheme}</span>
        </span>
      </span>
      <button onClick={onRemove} className="w-11 h-11 rounded-lg text-zinc-400 hover:text-red-300 flex items-center justify-center" aria-label={tx("Remove {name}", { name: challenge.name })}>
        <X size={18} />
      </button>
    </div>
  );
}
