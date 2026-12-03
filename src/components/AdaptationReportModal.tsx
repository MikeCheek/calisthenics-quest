"use client";

import { useEffect, useState } from "react";
import { useTrainingSession } from "@/context/TrainingSessionContext";
import { describeSuggestion } from "@/lib/adaptation";
import { MASTERY_LABEL, SKILL_FIELD_LABEL } from "@/lib/types";
import Modal from "@/components/Modal";
import { TrendingUp, TrendingDown, Brain, BadgeCheck, HelpCircle, Ban, Trophy, Share2, Sparkles, Flame } from "lucide-react";
import { summaryLines } from "@/lib/sessionSummary";
import ShareSheet, { type SessionDetailsEdit } from "@/components/ShareSheet";
import { updateSessionDetails } from "@/lib/store";
import { withDetails } from "@/lib/sessionTotals";
import type { ShareCard } from "@/lib/shareCards";
import { useAuth } from "@/context/AuthContext";
import { BASELINE_KEYS } from "@/lib/verification";
import type { ClaimKey, StagedSkillKey } from "@/lib/types";

const isStaged = (k: ClaimKey): k is StagedSkillKey => !(BASELINE_KEYS as string[]).includes(k);
import { useLanguage } from "@/context/LanguageContext";
import SaveProgressPrompt from "@/components/SaveProgressPrompt";
import { focusWithBlock } from "@/lib/trainingBlock";
import { FOCUS_LABEL } from "@/lib/trainingGenerator";
import { habitDays } from "@/lib/trainingHabits";
import { CalendarDays } from "lucide-react";
import type { UserDoc } from "@/lib/types";

// Where you stand and what's next, so every session ends with both: this
// week's sessions, and the next training day with its focus.
function nextUp(u: UserDoc, locale: string): { week: string | null; next: { day: string; focus: string } | null } {
  const perWeek = u.body?.trainingDaysOfWeek?.length || u.body?.trainingDaysPerWeek || 0;
  const done = u.week?.sessions ?? 0;
  const days = u.body?.trainingDaysOfWeek?.length ? u.body.trainingDaysOfWeek : habitDays(u.trainTimes, perWeek || 3);
  let next: { day: string; focus: string } | null = null;
  if (days?.length) {
    for (let i = 1; i <= 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      if (!days.includes(d.getDay())) continue;
      const focus = focusWithBlock(d, u.equipment, u.goalTracks ?? [], u.trainingBlock ?? undefined);
      next = { day: d.toLocaleDateString(locale === "it" ? "it-IT" : "en-GB", { weekday: "long" }), focus: FOCUS_LABEL[focus] };
      break;
    }
  }
  return { week: perWeek ? `${done}/${perWeek}` : null, next };
}

// Shown after a session when what the athlete did actually changed
// something: a skill's mastery moved, or the engine thinks a stage change
// is due. Stage changes need an explicit yes; "not now" snoozes for a week.
export default function AdaptationReportModal() {
  const { report, summary, clearReport, resolveSuggestion } = useTrainingSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [shareCard, setShareCard] = useState<ShareCard | null>(null);
  // a place or weather added while sharing, kept on the session
  const [details, setDetails] = useState<SessionDetailsEdit | null>(null);
  useEffect(() => setDetails(null), [report]);
  const { userDoc } = useAuth();
  const { tx, locale } = useLanguage();
  if (!report) return null;
  const record = report.sessionRecord && details ? withDetails(report.sessionRecord, details) : report.sessionRecord;
  const saveDetails = (d: SessionDetailsEdit) => {
    setDetails(d);
    if (userDoc && record?.id) updateSessionDetails(userDoc.uid, record.id, { ...d, dropPark: !!record.park && d.place !== record.park.name }).catch(() => {});
  };
  const ahead = userDoc && !report.stageUps ? nextUp(userDoc, locale) : null; // (another sport's track has its own rhythm)
  const lines = summary ? summaryLines(summary.celebration, summary.xpGained) : null;
  const hasCoachNews =
    report.masteryChanges.length + (report.stageUps?.length ?? 0) + report.suggestions.length + report.verifications.length + report.records.length > 0;

  const resolve = async (i: number, accept: boolean) => {
    const s = report.suggestions[i];
    setBusy(s.skill);
    await resolveSuggestion(s, accept);
    setBusy(null);
  };

  return (
    <>
    <Modal open onClose={clearReport} title={tx(hasCoachNews ? "Coach update" : "Session logged")}>
      <div className="space-y-4">
        {lines && (
          <div
            className={`rounded-xl border p-3 flex items-center gap-3 animate-pop-in ${
              summary!.celebration.leveledUp ? "border-orange-500/60 bg-orange-500/10" : "border-zinc-800 bg-zinc-900/60"
            }`}
          >
            {summary!.celebration.leveledUp ? (
              <Sparkles size={22} className="text-orange-400 shrink-0" />
            ) : (
              <Flame size={22} className={`shrink-0 ${summary!.celebration.streakEvent !== "none" ? "text-orange-400 animate-flame-pulse" : "text-muted"}`} />
            )}
            <div className="min-w-0 flex-1">
              <h2 className="heading text-base text-zinc-100">{tx(lines.headline.text, lines.headline.vars)}</h2>
              {lines.detail && <div className="text-xs text-zinc-400">{tx(lines.detail.text, lines.detail.vars)}</div>}
            </div>
            <div className="stat-mono text-sm text-orange-400 shrink-0">{tx(lines.xp.text, lines.xp.vars)}</div>
          </div>
        )}
        {ahead && (ahead.week || ahead.next) && (
          <div className="rounded-xl border border-zinc-800 p-3 text-sm space-y-1" data-testid="next-up">
            {ahead.week && (
              <p className="text-zinc-300 flex items-center gap-2">
                <Flame size={15} className="text-orange-400 shrink-0" aria-hidden />
                {tx("This week: {a} of {b} sessions", { a: ahead.week.split("/")[0], b: ahead.week.split("/")[1] })}
              </p>
            )}
            {ahead.next && (
              <p className="text-zinc-300 flex items-center gap-2">
                <CalendarDays size={15} className="text-sky-300 shrink-0" aria-hidden />
                {tx("Next: {focus} · {day}", { focus: tx(ahead.next.focus), day: ahead.next.day })}
              </p>
            )}
          </div>
        )}
        {report.sessionRecord && (
          <button
            onClick={() => setShareCard({ kind: "session", record: record! })}
            className="w-full py-3 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 text-sm font-medium flex items-center justify-center gap-2"
          >
            <Share2 size={16} /> {tx("Share your session")}
          </button>
        )}
        {hasCoachNews && (
          <p className="text-xs text-zinc-400 flex items-start gap-2">
            <Brain size={14} className="text-orange-400 shrink-0 mt-0.5" />
            {tx("Based on what you completed, skipped and marked too hard, your plan has adjusted. Next sessions will reflect this automatically.")}
          </p>
        )}

        {report.records.length > 0 && (
          <div className="rounded-xl border border-amber-400/40 bg-amber-400/5 p-3">
            <div className="text-xs uppercase tracking-wide text-amber-300 mb-1.5 flex items-center gap-1.5">
              <Trophy size={13} /> {tx("New personal records")}
            </div>
            <ul className="space-y-1">
              {report.records.map((r) => (
                <li key={r.name + r.kind} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-zinc-100 truncate">{r.name}</span>
                  <span className="stat-mono text-amber-300 shrink-0 ml-auto">
                    {r.kind === "hold" ? `${r.previous}s → ${r.value}s` : tx("{a} → {b} reps", { a: r.previous, b: r.value })}
                  </span>
                  <ShareIcon label={tx("Share this record")} onClick={() => setShareCard({ kind: "record", record: r, dateISO: new Date().toISOString() })} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {report.verifications.length > 0 && (
          <div>
            <div className="text-xs uppercase tracking-wide text-sky-400 mb-1.5">{tx("Skill check")}</div>
            <ul className="space-y-1.5">
              {report.verifications.map((v) => (
                <li key={v.key + v.outcome} className="flex items-start gap-2 text-sm text-zinc-200">
                  {v.outcome === "verified" || v.outcome === "raised" ? (
                    <BadgeCheck size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                  ) : v.outcome === "ignored" ? (
                    <Ban size={15} className="text-muted shrink-0 mt-0.5" />
                  ) : (
                    <HelpCircle size={15} className="text-orange-400 shrink-0 mt-0.5" />
                  )}
                  <span className="flex-1">{tx(v.text)}</span>
                  {(v.outcome === "verified" || v.outcome === "raised") && v.label && (
                    <ShareIcon
                      label={tx("Share this verification")}
                      onClick={() =>
                        setShareCard({
                          kind: "verified",
                          label: v.label!,
                          result: v.result,
                          videoKey: v.videoKey,
                          dateISO: new Date().toISOString(),
                          ...(isStaged(v.key) ? { skill: v.key, stage: String(userDoc?.skills?.[v.key] ?? "") } : {}),
                        })
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {(report.stageUps?.length ?? 0) > 0 && (
          <ul className="space-y-1.5" aria-label={tx("New stages")}>
            {report.stageUps!.map((u) => (
              <li key={u.skill} className="flex items-center gap-2 text-sm">
                <TrendingUp size={15} className="text-emerald-400" aria-hidden />
                <span className="text-zinc-100">{tx("{skill}: next stage unlocked", { skill: u.skill })}</span>
                <span className="text-muted text-xs ml-auto">
                  {u.from} → <span className="text-emerald-400">{u.to}</span>
                </span>
              </li>
            ))}
          </ul>
        )}

        {report.masteryChanges.length > 0 && (
          <ul className="space-y-1.5">
            {report.masteryChanges.map((c) => {
              const up = c.to > c.from;
              return (
                <li key={c.skill} className="flex items-center gap-2 text-sm">
                  {up ? (
                    <TrendingUp size={15} className="text-emerald-400" />
                  ) : (
                    <TrendingDown size={15} className="text-orange-400" />
                  )}
                  <span className="text-zinc-100">{SKILL_FIELD_LABEL[c.skill]}</span>
                  <span className="text-muted text-xs ml-auto">
                    {tx(MASTERY_LABEL[c.from])} → <span className={up ? "text-emerald-400" : "text-orange-400"}>{tx(MASTERY_LABEL[c.to])}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {report.suggestions.map((s, i) => (
          <div key={s.skill} className="panel p-3 border-orange-500/40 space-y-2.5">
            <div className="text-sm text-zinc-200">{tx(describeSuggestion(s))}</div>
            <div className="flex gap-2">
              <button
                disabled={busy !== null}
                onClick={() => resolve(i, false)}
                className="flex-1 py-2 rounded-lg border border-zinc-700 text-zinc-400 text-xs hover:text-zinc-200 disabled:opacity-50"
              >
                {tx("Not now")}
              </button>
              <button
                disabled={busy !== null}
                onClick={() => resolve(i, true)}
                className="flex-1 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-medium disabled:opacity-50"
              >
                {busy === s.skill ? tx("Saving...") : s.direction === "up" ? tx("Level it up") : tx("Step back")}
              </button>
            </div>
          </div>
        ))}

        {report.ignoredTimingSamples > 0 && (
          <p className="text-xs text-muted">
            {tx("{n} timer readings were left out as unreliable (app in the background, long interruptions or tapped-through sets).", { n: report.ignoredTimingSamples })}
          </p>
        )}

        <SaveProgressPrompt compact reason="Nice session! Save it with Google so your progress isn't tied to this device." />

        <button
          onClick={clearReport}
          className="w-full py-2.5 rounded-lg border border-zinc-700 text-zinc-300 text-sm hover:border-zinc-500"
        >
          {tx("Got it")}
        </button>
      </div>
    </Modal>
    <ShareSheet card={shareCard} session={record} onDetails={saveDetails} onClose={() => setShareCard(null)} />
    </>
  );
}

function ShareIcon({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="p-1 -m-1 text-muted hover:text-orange-400 shrink-0">
      <Share2 size={14} />
    </button>
  );
}

