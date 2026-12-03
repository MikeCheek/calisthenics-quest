"use client";

import { allRecords, sportOfSession, trackView } from "@/lib/sports/trackView";
import { isExtraSport } from "@/lib/sports";
import { SPORT_META } from "@/lib/sports";
import { useEffect, useMemo, useState } from "react";
import { UserDoc, SessionRecord, ExerciseRecord } from "@/lib/types";
import {
  fetchSessionsBetween,
  updateProgress,
  updateSessionRecord,
  updateSessionDetails,
} from "@/lib/store";
import { holdLabel, sessionTotals, withDetails } from "@/lib/sessionTotals";
import { SKIES, SKY_LABEL, type Sky } from "@/lib/weather";
import type { ShareCard } from "@/lib/shareCards";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { correctToDone } from "@/lib/adaptation";
import { exerciseEffort } from "@/lib/effort";
import { xpRules } from "@/lib/sessionXp";
import { awardXp } from "@/lib/sessionComplete";
import { formatSets } from "@/lib/timingLearning";
import { useLanguage } from "@/context/LanguageContext";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Zap,
  Trophy,
  Check,
  SkipForward,
  ArrowDownCircle,
  ChevronDown,
  Loader2,
  CalendarDays,
  Share2,
  FileDown,
  MapPin,
  CloudSun,
  Pencil,
  BadgeCheck,
  Image as ImageIcon,
} from "lucide-react";
import { buildTcx, canExportTcx, tcxFileName } from "@/lib/workoutExport";
import { downloadBlob } from "@/lib/shareImage";
import ShareSheet, { type SessionDetailsEdit } from "@/components/ShareSheet";
import { localizeDetail } from "@/lib/i18n/detail";

// Monday-first calendar for the visible month, plus that month's sessions
// and the athlete's personal bests.
function monthStart(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export default function SessionHistory({ userDoc }: { userDoc: UserDoc }) {
  const { tx, locale } = useLanguage();
  const [month, setMonth] = useState(() => monthStart(new Date()));
  const [sessions, setSessions] = useState<SessionRecord[] | null>(null);
  const [error, setError] = useState(false);
  const [dayFilter, setDayFilter] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const { refreshUserDoc } = useAuth();
  const toast = useToast();

  // A "too hard" or skip that was a mistake: the record says done, the
  // learning takes back what it did, and the exercise's XP is awarded.
  const markDone = async (session: SessionRecord, i: number) => {
    if (!session.id) return;
    const ex = session.exercises[i];
    const xp = Math.round(
      exerciseEffort({ name: ex.name, detail: ex.detail ?? "" }, ex.setTitle) *
        xpRules().perEffort,
    );
    const exercises = session.exercises.map((e, j) =>
      j === i ? { ...e, outcome: "done" as const, fatigue: undefined } : e,
    );
    try {
      await updateSessionRecord(userDoc.uid, session.id, {
        exercises,
        xp: session.xp + xp,
      });
      // the session's own sport learns the correction (calisthenics also
      // its skill progress; another sport also gets the XP on its track)
      const view = trackView(userDoc, sportOfSession(session));
      const fixed = correctToDone(
        view.exerciseStats,
        userDoc.skillProgress ?? {},
        userDoc.skills,
        ex,
      );
      const t = isExtraSport(view.sport) ? userDoc.sports?.[view.sport] : undefined;
      await updateProgress(
        userDoc.uid,
        t && isExtraSport(view.sport)
          ? { sports: { ...userDoc.sports, [view.sport]: { ...t, exerciseStats: fixed.stats, xp: t.xp + xp } } }
          : { exerciseStats: fixed.stats, skillProgress: fixed.progress },
      );
      if (xp > 0) await awardXp(userDoc, xp);
      await refreshUserDoc();
      setSessions(
        (prev) =>
          prev?.map((s) =>
            s.id === session.id ? { ...s, exercises, xp: s.xp + xp } : s,
          ) ?? prev,
      );
      toast.success(
        `Marked as done — +${xp} XP, and it won't be eased off for this.`,
      );
    } catch {
      toast.error("Couldn't save that — try again.");
    }
  };

  // where a past session was done, and its weather, as the athlete sets them
  const saveDetails = async (session: SessionRecord, d: SessionDetailsEdit) => {
    if (!session.id) return;
    const next = withDetails(session, d);
    setSessions((prev) => prev?.map((s) => (s.id === session.id ? next : s)) ?? prev);
    try {
      await updateSessionDetails(userDoc.uid, session.id, { ...d, dropPark: !!session.park && d.place !== session.park.name });
    } catch {
      setSessions((prev) => prev?.map((s) => (s.id === session.id ? session : s)) ?? prev);
      toast.error("Couldn't save that — try again.");
    }
  };

  useEffect(() => {
    let cancelled = false;
    setSessions(null);
    setError(false);
    setDayFilter(null);
    const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    fetchSessionsBetween(userDoc.uid, month.toISOString(), next.toISOString())
      .then((s) => !cancelled && setSessions(s))
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [month, userDoc.uid]);

  // places you've trained at this month, to pick from
  const places = useMemo(
    () => [...new Set((sessions ?? []).map((s) => s.place ?? s.park?.name).filter((x): x is string => !!x))].slice(0, 6),
    [sessions],
  );

  const byDay = useMemo(() => {
    const m = new Map<string, SessionRecord[]>();
    for (const s of sessions ?? []) {
      const k = dayKey(new Date(s.finishedAt));
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return m;
  }, [sessions]);

  const fmtLocale = locale === "it" ? "it-IT" : "en-GB";
  const today = new Date();
  const isCurrentMonth =
    month.getFullYear() === today.getFullYear() &&
    month.getMonth() === today.getMonth();
  const lead = (month.getDay() + 6) % 7; // Monday-first offset
  const daysInMonth = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0,
  ).getDate();
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Date(2024, 0, 1 + i).toLocaleDateString(fmtLocale, {
      weekday: "narrow",
    }),
  );

  const shown = dayFilter ? (byDay.get(dayFilter) ?? []) : (sessions ?? []);
  const totalMin = (sessions ?? []).reduce(
    (n, s) => n + (s.durationMin ?? 0),
    0,
  );
  const totalXp = (sessions ?? []).reduce((n, s) => n + (s.xp ?? 0), 0);
  const bests = allRecords(userDoc)
    .filter((r) => r.name)
    .sort((a, b) => b.dateISO.localeCompare(a.dateISO))
    .slice(0, 8);

  return (
    <div className="space-y-4">
      <div className="panel p-4">
        <div className="flex items-center justify-between mb-3">
          <button
            onClick={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
            }
            className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800"
            aria-label={tx("Previous month")}
          >
            <ChevronLeft size={18} />
          </button>
          <h2 className="heading text-base text-zinc-100 capitalize">
            {month.toLocaleDateString(fmtLocale, {
              month: "long",
              year: "numeric",
            })}
          </h2>
          <button
            onClick={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
            }
            disabled={isCurrentMonth}
            className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
            aria-label={tx("Next month")}
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {weekdays.map((w, i) => (
            <div key={i} className="text-xs text-muted pb-1 uppercase">
              {w}
            </div>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <div key={`b${i}`} />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const d = new Date(month.getFullYear(), month.getMonth(), i + 1);
            const k = dayKey(d);
            const count = byDay.get(k)?.length ?? 0;
            const isToday = isCurrentMonth && d.getDate() === today.getDate();
            const selected = dayFilter === k;
            return (
              <button
                key={k}
                disabled={count === 0}
                onClick={() => setDayFilter(selected ? null : k)}
                className={`aspect-square rounded-lg text-xs flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  selected
                    ? "bg-orange-500 text-zinc-950 font-semibold"
                    : count > 0
                      ? "bg-orange-500/15 text-orange-200 hover:bg-orange-500/25"
                      : "text-muted"
                } ${isToday && !selected ? "ring-1 ring-zinc-500" : ""}`}
                aria-label={
                  count
                    ? tx("{n} sessions on this day", { n: count })
                    : undefined
                }
              >
                {i + 1}
                {count > 0 && (
                  <span
                    className={`w-1 h-1 rounded-full ${selected ? "bg-zinc-950" : "bg-orange-400"}`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-2 mt-4">
          <Summary
            icon={<CalendarDays size={13} className="text-orange-400" />}
            value={sessions?.length ?? "–"}
            label={tx("sessions")}
          />
          <Summary
            icon={<Clock size={13} className="text-sky-400" />}
            value={totalMin ? `${totalMin}′` : "–"}
            label={tx("trained")}
          />
          <Summary
            icon={<Zap size={13} className="text-amber-400" />}
            value={totalXp || "–"}
            label="XP"
          />
        </div>
      </div>

      <div className="space-y-2">
        {sessions === null && !error && (
          <div className="panel p-6 flex justify-center text-muted">
            <Loader2 size={18} className="animate-spin" />
          </div>
        )}
        {error && (
          <div className="panel p-4 text-sm text-zinc-400">
            {tx(
              "Couldn't load your history — check your connection and try again.",
            )}
          </div>
        )}
        {sessions && shown.length === 0 && (
          <div className="panel p-4 text-sm text-zinc-400">
            {tx(
              "No sessions logged this month yet. Every session you finish shows up here, with your sets and records.",
            )}
          </div>
        )}
        {shown.map((s) => (
          <SessionCard
            key={s.id ?? s.finishedAt}
            session={s}
            open={openId === (s.id ?? s.finishedAt)}
            onToggle={() =>
              setOpenId(
                openId === (s.id ?? s.finishedAt)
                  ? null
                  : (s.id ?? s.finishedAt),
              )
            }
            fmtLocale={fmtLocale}
            onMarkDone={s.id ? (i) => markDone(s, i) : undefined}
            onDetails={s.id ? (d) => saveDetails(s, d) : undefined}
            places={places}
          />
        ))}
      </div>

      {bests.length > 0 && (
        <div className="panel p-4">
          <h2 className="heading text-base text-zinc-100 mb-2 flex items-center gap-2">
            <Trophy size={16} className="text-amber-400" />{" "}
            {tx("Personal bests")}
          </h2>
          <ul className="space-y-1.5">
            {bests.map((b) => (
              <li
                key={b.name}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span className="text-zinc-200 truncate">{b.name}</span>
                <span className="text-xs text-muted shrink-0">
                  <span className="stat-mono text-amber-300">
                    {[
                      b.reps ? tx("{n} reps", { n: b.reps }) : null,
                      b.hold ? `${b.hold}s` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>{" "}
                  ·{" "}
                  {new Date(b.dateISO).toLocaleDateString(fmtLocale, {
                    day: "numeric",
                    month: "short",
                  })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Summary({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode;
  value: string | number;
  label: string;
}) {
  return (
    <div className="rounded-xl bg-zinc-950/60 border border-zinc-800 py-2 text-center">
      <div className="flex items-center justify-center gap-1 stat-mono text-sm text-zinc-100">
        {icon}
        {value}
      </div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  );
}

function SessionCard({
  session,
  open,
  onToggle,
  fmtLocale,
  onMarkDone,
  onDetails,
  places,
}: {
  session: SessionRecord;
  open: boolean;
  onToggle: () => void;
  fmtLocale: string;
  onMarkDone?: (exerciseIndex: number) => void;
  onDetails?: (d: SessionDetailsEdit) => void;
  places: string[];
}) {
  const { tx } = useLanguage();
  const main = session.exercises.filter(
    (e) => e.setTitle !== "Warm-Up" && e.setTitle !== "Final Hits",
  );
  const done = main.filter((e) => e.outcome === "done").length;
  const skipped = main.filter((e) => e.outcome === "skipped").length;
  const hard = main.filter((e) => e.outcome === "tooHard").length;
  const when = new Date(session.finishedAt);
  const [sharing, setSharing] = useState<ShareCard | null>(null);
  const [editing, setEditing] = useState(false);
  const totals = sessionTotals(session);
  const place = session.place ?? session.park?.name;

  return (
    <div className="panel overflow-hidden">
      <ShareSheet
        card={sharing}
        session={session}
        onDetails={onDetails}
        onClose={() => setSharing(null)}
      />
      <button
        onClick={onToggle}
        className="w-full p-3.5 text-left flex items-center gap-3"
        aria-expanded={open}
      >
        <div className="w-11 shrink-0 text-center">
          <div className="text-xs uppercase text-muted">
            {when.toLocaleDateString(fmtLocale, { weekday: "short" })}
          </div>
          <h2 className="heading text-lg text-zinc-100 leading-none">
            {when.getDate()}
          </h2>
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm text-zinc-100 truncate flex items-center gap-1.5">
            {session.sport && session.sport !== "calisthenics" && (
              <span aria-label={tx(SPORT_META[session.sport].name)} role="img">
                {SPORT_META[session.sport].emoji}
              </span>
            )}
            {tx(session.focusLabel)}
            {session.paired && (
              <span className="text-xs px-1.5 rounded bg-sky-500/15 text-sky-300">
                {tx("paired")}
              </span>
            )}
            {session.records?.length ? (
              <Trophy size={12} className="text-amber-400" />
            ) : null}
          </div>
          {place && (
            <div className="text-xs text-orange-300/90 truncate">
              {tx("at {park}", { park: place })}
            </div>
          )}
          <div className="text-xs text-muted flex items-center gap-2.5 mt-0.5">
            {session.durationMin ? (
              <span className="flex items-center gap-1">
                <Clock size={11} /> {session.durationMin}′
              </span>
            ) : null}
            <span className="flex items-center gap-1 text-emerald-400/90">
              <Check size={11} /> {done}
            </span>
            {skipped > 0 && (
              <span className="flex items-center gap-1">
                <SkipForward size={11} /> {skipped}
              </span>
            )}
            {hard > 0 && (
              <span className="flex items-center gap-1 text-orange-400/90">
                <ArrowDownCircle size={11} /> {hard}
              </span>
            )}
            <span className="flex items-center gap-1 text-amber-400/90">
              <Zap size={11} /> +{session.xp}
            </span>
          </div>
        </div>
        <ChevronDown
          size={16}
          className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="border-t border-zinc-800 px-3.5 pt-3 space-y-3">
          {/* the summary: how much work it was, where, the weather */}
          <div className="grid grid-cols-4 gap-1.5 text-center" aria-label={tx("Summary")}>
            {[
              session.durationMin ? [`${session.durationMin}′`, tx("minutes")] : null,
              totals.sets ? [`${totals.sets}`, tx("sets")] : null,
              totals.reps ? [`${totals.reps}`, tx("reps")] : null,
              totals.holdSec ? [holdLabel(totals.holdSec), tx("held")] : null,
              [`+${session.xp}`, "XP"],
            ]
              .filter((x): x is string[] => !!x)
              .slice(0, 4)
              .map(([v, l]) => (
                <div key={l} className="rounded-lg bg-zinc-800/50 py-2">
                  <div className="text-sm text-zinc-100 stat-mono">{v}</div>
                  <div className="text-xs text-muted">{l}</div>
                </div>
              ))}
          </div>
          {editing && onDetails ? (
            <DetailsForm
              session={session}
              places={places}
              onCancel={() => setEditing(false)}
              onSave={(d) => {
                onDetails(d);
                setEditing(false);
              }}
            />
          ) : (
            <div className="flex items-center gap-3 text-xs text-zinc-400">
              <span className="flex items-center gap-1 min-w-0">
                <MapPin size={12} className="shrink-0" />
                <span className="truncate">{place ?? tx("No place")}</span>
              </span>
              <span className="flex items-center gap-1 shrink-0">
                <CloudSun size={12} />
                {session.weather
                  ? `${tx(SKY_LABEL[session.weather.sky])}${session.weather.temp !== undefined ? ` ${session.weather.temp}°` : ""}`
                  : tx("No weather")}
              </span>
              {onDetails && (
                <button
                  onClick={() => setEditing(true)}
                  className="ml-auto shrink-0 min-h-9 px-2 -mr-2 text-zinc-300 hover:text-zinc-100 flex items-center gap-1"
                >
                  <Pencil size={12} /> {tx("Edit")}
                </button>
              )}
            </div>
          )}
          {/* its cards, as they were at the end of it */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-3.5 px-3.5" aria-label={tx("Cards")}>
            <CardButton icon={<ImageIcon size={13} />} label={tx("Session card")} onClick={() => setSharing({ kind: "session", record: session })} />
            {session.records?.map((r) => (
              <CardButton
                key={`c${r.name}${r.kind}`}
                icon={<Trophy size={13} className="text-amber-400" />}
                label={r.name}
                onClick={() => setSharing({ kind: "record", record: r, dateISO: session.finishedAt })}
              />
            ))}
            {totals.checks.map((c) => (
              <CardButton
                key={`v${c.name}`}
                icon={<BadgeCheck size={13} className="text-emerald-400" />}
                label={c.name}
                onClick={() =>
                  setSharing({ kind: "verified", label: c.name, result: c.result === "✓" ? undefined : c.result, dateISO: session.finishedAt, videoKey: c.videoKey })
                }
              />
            ))}
          </div>
        <ul className="border-t border-zinc-800 -mx-3.5 px-3.5 py-2.5 space-y-1.5">
          {session.records?.map((r) => (
            <li
              key={`r${r.name}${r.kind}`}
              className="text-xs text-amber-300 flex items-center gap-1.5"
            >
              <Trophy size={11} /> {r.name}:{" "}
              {r.kind === "hold"
                ? `${r.previous}s → ${r.value}s`
                : tx("{a} → {b} reps", { a: r.previous, b: r.value })}
            </li>
          ))}
          {session.exercises.map((e, i) => (
            <ExerciseLine
              key={i}
              e={e}
              onMarkDone={
                onMarkDone &&
                e.outcome !== "done" &&
                !/^Skill check:/i.test(e.name)
                  ? () => onMarkDone(i)
                  : undefined
              }
            />
          ))}
          <li className="pt-1.5">
            <button
              onClick={() => setSharing({ kind: "session", record: session })}
              className="w-full py-2 rounded-xl border border-zinc-700 text-xs text-zinc-300 hover:border-orange-500 hover:text-zinc-100 flex items-center justify-center gap-1.5"
            >
              <Share2 size={13} /> {tx("Share")}
            </button>
            {canExportTcx(session) && (
              <button
                onClick={() =>
                  downloadBlob(
                    new Blob([buildTcx(session)], {
                      type: "application/vnd.garmin.tcx+xml",
                    }),
                    tcxFileName(session),
                  )
                }
                className="w-full mt-1.5 py-2 rounded-xl border border-zinc-800 text-xs text-zinc-400 hover:border-zinc-600 hover:text-zinc-200 flex items-center justify-center gap-1.5"
              >
                <FileDown size={13} />{" "}
                {tx("Export workout (.tcx) for Strava, Garmin…")}
              </button>
            )}
          </li>
        </ul>
        </div>
      )}
    </div>
  );
}

function CardButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="shrink-0 max-w-[12rem] min-h-9 px-2.5 rounded-lg border border-zinc-700 text-xs text-zinc-300 hover:border-orange-500 hover:text-zinc-100 flex items-center gap-1.5"
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );
}

// where a past session was done, and the weather — your places this month
// one tap away
function DetailsForm({
  session,
  places,
  onSave,
  onCancel,
}: {
  session: SessionRecord;
  places: string[];
  onSave: (d: SessionDetailsEdit) => void;
  onCancel: () => void;
}) {
  const { tx } = useLanguage();
  const [place, setPlace] = useState(session.place ?? session.park?.name ?? "");
  const [sky, setSky] = useState<Sky | null>(session.weather?.sky ?? null);
  const [temp, setTemp] = useState(session.weather?.temp !== undefined ? String(session.weather.temp) : "");
  const chip = (on: boolean) =>
    `min-h-9 px-2.5 rounded-lg border text-xs ${on ? "border-orange-400 bg-orange-500/10 text-zinc-100" : "border-zinc-700 text-zinc-400 hover:text-zinc-200"}`;
  const save = () =>
    onSave({
      place: place.trim().slice(0, 40) || null,
      weather: sky ? { sky, ...(temp !== "" && Number.isFinite(Number(temp)) ? { temp: Math.round(Number(temp)) } : {}) } : null,
    });
  return (
    <div className="rounded-xl border border-zinc-700 p-3 space-y-2.5">
      <label className="block text-xs text-zinc-400">
        {tx("Where you trained")}
        <input
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          maxLength={40}
          placeholder={tx("A park, a gym, home…")}
          className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-sm text-zinc-100 placeholder:text-muted"
        />
      </label>
      {places.filter((p) => p !== place).length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {places
            .filter((p) => p !== place)
            .map((p) => (
              <button key={p} onClick={() => setPlace(p)} className={chip(false)}>
                {p}
              </button>
            ))}
        </div>
      )}
      <div className="text-xs text-zinc-400">{tx("Weather")}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        {SKIES.map((k) => (
          <button key={k} onClick={() => setSky(sky === k ? null : k)} aria-pressed={sky === k} className={chip(sky === k)}>
            {tx(SKY_LABEL[k])}
          </button>
        ))}
        <label className="flex items-center gap-1 text-xs text-zinc-400">
          <input
            type="number"
            inputMode="numeric"
            value={temp}
            onChange={(e) => setTemp(e.target.value)}
            placeholder="18"
            aria-label={tx("Temperature (°C)")}
            className="w-14 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-zinc-100 placeholder:text-muted"
          />
          °C
        </label>
      </div>
      <div className="flex gap-2">
        <button onClick={onCancel} className="flex-1 min-h-10 rounded-lg border border-zinc-700 text-sm text-zinc-300">
          {tx("Cancel")}
        </button>
        <button onClick={save} className="flex-1 min-h-10 rounded-lg bg-orange-500 hover:bg-orange-400 text-zinc-950 text-sm font-medium">
          {tx("Save")}
        </button>
      </div>
    </div>
  );
}

function ExerciseLine({
  e,
  onMarkDone,
}: {
  e: ExerciseRecord;
  onMarkDone?: () => void;
}) {
  const { tx, locale } = useLanguage();
  const result = localizeDetail(
    formatSets(e.sets) ??
      (typeof e.checkResult === "number"
        ? `${e.checkResult}`
        : e.checkResult === true
          ? tx("done")
          : (e.detail ?? "")),
    locale,
  );
  return (
    <li className="flex items-center gap-2 text-sm">
      {e.outcome === "done" ? (
        <Check size={13} className="text-emerald-400 shrink-0" />
      ) : e.outcome === "tooHard" ? (
        <ArrowDownCircle size={13} className="text-orange-400 shrink-0" />
      ) : (
        <SkipForward size={13} className="text-muted shrink-0" />
      )}
      <span
        className={`truncate ${e.outcome === "done" ? "text-zinc-200" : "text-muted"}`}
      >
        {e.name}
      </span>
      <span className="ml-auto text-xs text-muted stat-mono shrink-0">
        {e.outcome === "done"
          ? result
          : tx(e.outcome === "tooHard" ? "Too hard" : "Skipped")}
      </span>
      {onMarkDone && (
        <button
          onClick={onMarkDone}
          className="text-xs px-2 py-0.5 rounded-md border border-zinc-700 text-zinc-300 hover:border-emerald-600 hover:text-emerald-300 shrink-0"
          title={tx("Marked by mistake? Count it as done")}
        >
          {tx("Actually done")}
        </button>
      )}
    </li>
  );
}
