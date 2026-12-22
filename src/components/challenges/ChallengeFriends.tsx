"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Send } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/context/ToastContext";
import { listenFriends, sendPing } from "@/lib/store";
import { pushToFriend } from "@/lib/pushClient";
import { challengeNudge, renderNudge } from "@/lib/nudges";
import type { Challenge } from "@/lib/challenges";
import type { Friend } from "@/lib/types";

// "Challenge a friend": one tap sends them this challenge as a nudge, in
// their own language, with a button that opens it.
export default function ChallengeFriends({ challenge }: { challenge: Challenge }) {
  const { user, userDoc } = useAuth();
  const { tx } = useLanguage();
  const toast = useToast();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [sent, setSent] = useState<string[]>([]);
  const uid = user && !user.isAnonymous ? user.uid : null; // guests have no friends list

  useEffect(() => (uid ? listenFriends(uid, setFriends) : setFriends([])), [uid]);

  if (!userDoc || friends === null) return null;

  const send = async (f: Friend) => {
    if (sending) return;
    setSending(f.uid);
    const nudge = challengeNudge(challenge.id, userDoc.displayName, f.displayName);
    try {
      // English copy for older app versions, as with every nudge
      await sendPing(f.uid, userDoc.uid, userDoc.displayName, renderNudge("en", nudge) ?? "", nudge);
      pushToFriend(f.uid, "nudge", { nudge });
      setSent((s) => [...s, f.uid]);
      toast.success(tx("Challenge sent to {name}!", { name: f.displayName }));
    } catch {
      toast.error("Something went wrong — try again.");
    } finally {
      setSending(null);
    }
  };

  return (
    <section aria-labelledby="challenge-friends" className="border-t border-zinc-800 pt-3">
      <h3 id="challenge-friends" className="heading text-base text-zinc-100 mb-2">
        {tx("Challenge a friend")}
      </h3>
      {friends.length === 0 ? (
        <Link href="/friends#friends" className="text-sm text-orange-300 hover:text-orange-200 min-h-11 inline-flex items-center">
          {tx("Add a friend first, then send them this")}
        </Link>
      ) : (
        <ul className="space-y-2">
          {friends.map((f) => (
            <li key={f.uid} className="flex items-center justify-between gap-2">
              <span className="text-sm text-zinc-100 min-w-0 break-words">{f.displayName}</span>
              <button
                onClick={() => send(f)}
                disabled={sending !== null || sent.includes(f.uid)}
                aria-label={sent.includes(f.uid) ? tx("Challenge sent to {name}!", { name: f.displayName }) : tx("Challenge {name}", { name: f.displayName })}
                className="min-h-11 px-4 rounded-lg border border-orange-500/50 bg-orange-500/15 text-orange-200 text-sm flex items-center gap-1.5 shrink-0"
              >
                {sent.includes(f.uid) ? <Check size={14} aria-hidden /> : <Send size={14} aria-hidden />}
                {sent.includes(f.uid) ? tx("Sent!") : tx("Send")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
