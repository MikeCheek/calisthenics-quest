"use client";

import { shownStreak } from "@/lib/weekStreak";
import { useEffect, useMemo, useRef, useState } from "react";
import Modal from "@/components/Modal";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/context/ToastContext";
import { buildCardSvg, cardFileName, CardFormat, CARD_SIZE, ShareCard } from "@/lib/shareCards";
import { svgToPngBlob, shareOrDownload, downloadBlob, cardOnPhoto, cardOnVideo } from "@/lib/shareImage";
import { levelFromXp } from "@/lib/xp";
import { claimCounts, syncClaims } from "@/lib/verification";
import { Share2, Download, Loader2, Video, Image as ImageIcon, MapPin, CloudSun, Ban, Clapperboard } from "lucide-react";
import { canRecordVideo, clipExtension, loadClip } from "@/lib/videoProof";
import { sessionTotals } from "@/lib/sessionTotals";
import { SKIES, SKY_LABEL, type Sky } from "@/lib/weather";
import type { SessionRecord } from "@/lib/types";

export interface SessionDetailsEdit {
  place: string | null;
  weather: { temp?: number; sky: Sky } | null;
}

type Background = { kind: "plain" } | { kind: "photo"; blob: Blob } | { kind: "video"; blob: Blob; url: string; attempt: boolean };

// Preview + share for a card. The athlete's name is opt-in; the card
// otherwise carries only training numbers — plus, when they add them, where
// they trained and the weather. The background can be a photo (taken now or
// from the gallery), a video, or the recorded Skill Check attempt; a video
// background makes the card a video.
export default function ShareSheet({
  card,
  onClose,
  session,
  onDetails,
}: {
  card: ShareCard | null;
  onClose: () => void;
  // the session the card is from, for its place, weather and clips
  session?: SessionRecord;
  // saves a place / weather set here back on that session
  onDetails?: (d: SessionDetailsEdit) => void;
}) {
  const { userDoc } = useAuth();
  const { tx, locale } = useLanguage();
  const toast = useToast();
  const [format, setFormat] = useState<CardFormat>("story");
  const [showName, setShowName] = useState(false);
  const [png, setPng] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [bg, setBg] = useState<Background>({ kind: "plain" });
  const photoInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  const rec = session ?? (card?.kind === "session" ? card.record : undefined);
  const [place, setPlace] = useState("");
  const [showPlace, setShowPlace] = useState(true);
  const [sky, setSky] = useState<Sky | null>(null);
  const [temp, setTemp] = useState("");
  const [showWeather, setShowWeather] = useState(true);
  const [dirty, setDirty] = useState(false);

  // the clip of the attempt, when one was recorded on this device
  const clipKey = card?.kind === "verified" ? card.videoKey : rec ? sessionTotals(rec).videoKeys[0] : undefined;
  const [hasClip, setHasClip] = useState(false);
  const [canVideo, setCanVideo] = useState(false);
  useEffect(() => setCanVideo(canRecordVideo() && typeof HTMLCanvasElement !== "undefined" && "captureStream" in HTMLCanvasElement.prototype), []);

  const open = !!card;
  useEffect(() => {
    if (!open) return;
    setPlace(rec?.place ?? rec?.park?.name ?? "");
    setSky(rec?.weather?.sky ?? null);
    setTemp(rec?.weather?.temp !== undefined ? String(rec.weather.temp) : "");
    setDirty(false);
    setBg({ kind: "plain" });
    setHasClip(false);
    if (clipKey) loadClip(clipKey).then((b) => setHasClip(!!b)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rec?.id, clipKey]);

  // a video background's object URL goes when it's replaced
  useEffect(() => () => void (bg.kind === "video" && URL.revokeObjectURL(bg.url)), [bg]);

  const weather = sky ? { sky, ...(temp !== "" && Number.isFinite(Number(temp)) ? { temp: Math.round(Number(temp)) } : {}) } : null;
  const photo = bg.kind !== "plain";

  const svg = useMemo(() => {
    if (!card || !userDoc) return null;
    const claims = claimCounts(syncClaims(userDoc.claims, userDoc.skills));
    return buildCardSvg(card, {
      format,
      level: levelFromXp(userDoc.xp),
      verified: claims.verified,
      verifiedTotal: claims.total,
      streak: shownStreak(userDoc),
      name: showName ? userDoc.displayName?.split(" ")[0] : undefined,
      place: showPlace && place.trim() ? place.trim().slice(0, 40) : undefined,
      weather: showWeather && weather ? weather : undefined,
      photo,
      locale,
      tx,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, userDoc, format, showName, locale, tx, place, showPlace, sky, temp, showWeather, photo]);

  // the preview: the card itself, the card on the photo, or the card (over a
  // playing video, see below)
  useEffect(() => {
    if (!svg) return;
    let cancelled = false;
    let url: string | null = null;
    const [w, h] = CARD_SIZE[format];
    setPng(null);
    const t = setTimeout(() => {
      (bg.kind === "photo" ? cardOnPhoto(bg.blob, svg, w, h) : svgToPngBlob(svg, w, h))
        .then((blob) => {
          if (cancelled) return;
          url = URL.createObjectURL(blob);
          setPng({ blob, url });
        })
        .catch(() => !cancelled && toast.error(bg.kind === "photo" ? "Couldn't use that photo — try another one." : "Couldn't create the image — try again."));
    }, 150); // typing the place doesn't redraw on every key
    return () => {
      cancelled = true;
      clearTimeout(t);
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svg, bg]);

  if (!card) return null;

  const close = () => {
    if (dirty && onDetails) onDetails({ place: place.trim() || null, weather });
    onClose();
  };

  const pickFile = (kind: "photo" | "video", file: File | undefined) => {
    if (!file) return;
    if (kind === "photo") setBg({ kind: "photo", blob: file });
    else setBg({ kind: "video", blob: file, url: URL.createObjectURL(file), attempt: false });
  };

  const useAttempt = async () => {
    const blob = clipKey ? await loadClip(clipKey).catch(() => undefined) : undefined;
    if (!blob) return toast.error("That clip isn't on this device any more.");
    setBg({ kind: "video", blob, url: URL.createObjectURL(blob), attempt: true });
  };

  const share = async () => {
    if (!png || !svg) return;
    setBusy(true);
    try {
      if (bg.kind === "video") {
        setProgress(0);
        const out = await cardOnVideo(bg.blob, svg, CARD_SIZE[format], setProgress);
        const name = cardFileName(card).replace(/\.png$/, `.${clipExtension(out.type)}`);
        const outcome = await shareOrDownload(out, name, "BarQuests");
        if (outcome === "downloaded") toast.success("Saved — add it to your story from your photos.");
      } else {
        const name = bg.kind === "photo" ? cardFileName(card).replace(/\.png$/, ".jpg") : cardFileName(card);
        const outcome = await shareOrDownload(png.blob, name, "BarQuests");
        if (outcome === "downloaded") toast.success("Saved — add it to your story from your photos.");
      }
    } catch {
      toast.error("Couldn't make the video on this browser — try a photo instead.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const [pw, ph] = format === "story" ? [207, 368] : [300, 300];
  const chip = (on: boolean) =>
    `min-h-9 px-2.5 rounded-lg border text-xs flex items-center justify-center gap-1.5 ${on ? "border-orange-400 bg-orange-500/10 text-zinc-100" : "border-zinc-700 text-zinc-400 hover:text-zinc-200"}`;

  return (
    <Modal open onClose={close} title={tx("Share card")}>
      <div className="space-y-4">
        <div className="flex justify-center">
          <div className="relative rounded-2xl overflow-hidden border border-zinc-800 bg-zinc-950 flex items-center justify-center" style={{ width: pw, height: ph }}>
            {bg.kind === "video" && (
              <video src={bg.url} autoPlay loop muted playsInline className="absolute inset-0 w-full h-full object-cover" />
            )}
            {png ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={png.url} alt={tx("Share card")} className="relative w-full h-full object-contain" />
            ) : (
              <span className="relative text-xs text-muted flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" /> {tx("Preparing your card…")}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex p-1 rounded-xl bg-zinc-800/60 gap-1 flex-1">
            {(["story", "square"] as CardFormat[]).map((f) => (
              <button
                key={f}
                onClick={() => setFormat(f)}
                aria-pressed={format === f}
                className={`flex-1 py-1.5 rounded-lg text-sm ${format === f ? "bg-zinc-950 text-zinc-100" : "text-zinc-400"}`}
              >
                {tx(f === "story" ? "Story" : "Square")}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-zinc-300 shrink-0">
            <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} className="accent-orange-500 w-4 h-4" />
            {tx("Show my name")}
          </label>
        </div>

        {/* background */}
        <div className="space-y-1.5">
          <div className="text-xs text-zinc-400">{tx("Background")}</div>
          <div className="grid grid-cols-4 gap-1.5">
            <button onClick={() => setBg({ kind: "plain" })} aria-pressed={bg.kind === "plain"} className={chip(bg.kind === "plain")}>
              <Ban size={13} /> {tx("None")}
            </button>
            <button onClick={() => photoInput.current?.click()} aria-pressed={bg.kind === "photo"} className={chip(bg.kind === "photo")}>
              <ImageIcon size={13} /> {tx("Photo")}
            </button>
            {canVideo && (
              <button onClick={() => videoInput.current?.click()} aria-pressed={bg.kind === "video" && !bg.attempt} className={chip(bg.kind === "video" && !bg.attempt)}>
                <Clapperboard size={13} /> {tx("Video")}
              </button>
            )}
            {canVideo && hasClip && (
              <button onClick={useAttempt} aria-pressed={bg.kind === "video" && bg.attempt} className={chip(bg.kind === "video" && bg.attempt)}>
                <Video size={13} /> {tx("Attempt")}
              </button>
            )}
          </div>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              pickFile("photo", e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <input
            ref={videoInput}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => {
              pickFile("video", e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {bg.kind === "video" && <p className="text-xs text-muted">{tx("The card becomes a video (up to 30 seconds).")}</p>}
        </div>

        {/* where, and the weather */}
        {card.kind !== "progress" && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <MapPin size={14} className="text-zinc-400 shrink-0" aria-hidden />
              <input
                value={place}
                onChange={(e) => {
                  setPlace(e.target.value);
                  setDirty(true);
                }}
                maxLength={40}
                placeholder={tx("Where you trained (optional)")}
                aria-label={tx("Where you trained")}
                className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-sm text-zinc-100 placeholder:text-muted"
              />
              <label className="flex items-center gap-1.5 text-xs text-zinc-400 shrink-0">
                <input type="checkbox" checked={showPlace} onChange={(e) => setShowPlace(e.target.checked)} className="accent-orange-500 w-4 h-4" />
                {tx("On card")}
              </label>
            </div>
            <div className="flex items-start gap-2">
              <CloudSun size={14} className="text-zinc-400 shrink-0 mt-2.5" aria-hidden />
              <div className="flex-1 min-w-0 flex flex-wrap gap-1.5" role="group" aria-label={tx("Weather")}>
                {SKIES.map((k) => (
                  <button
                    key={k}
                    onClick={() => {
                      setSky(sky === k ? null : k);
                      setDirty(true);
                    }}
                    aria-pressed={sky === k}
                    className={chip(sky === k)}
                  >
                    {tx(SKY_LABEL[k])}
                  </button>
                ))}
                <label className="flex items-center gap-1 text-xs text-zinc-400">
                  <input
                    type="number"
                    inputMode="numeric"
                    value={temp}
                    onChange={(e) => {
                      setTemp(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="18"
                    aria-label={tx("Temperature (°C)")}
                    className="w-14 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-zinc-100 placeholder:text-muted"
                  />
                  °C
                </label>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-zinc-400 shrink-0 mt-2">
                <input type="checkbox" checked={showWeather} onChange={(e) => setShowWeather(e.target.checked)} className="accent-orange-500 w-4 h-4" />
                {tx("On card")}
              </label>
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <button
            onClick={share}
            disabled={!png || busy}
            className="flex-1 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Share2 size={15} />}{" "}
            {progress !== null ? tx("Making your video… {n}%", { n: Math.round(progress * 100) }) : tx("Share")}
          </button>
          {bg.kind !== "video" && (
            <button
              onClick={() => png && downloadBlob(png.blob, bg.kind === "photo" ? cardFileName(card).replace(/\.png$/, ".jpg") : cardFileName(card))}
              disabled={!png}
              className="px-4 py-2.5 rounded-xl border border-zinc-700 text-zinc-300 text-sm flex items-center gap-2 disabled:opacity-50"
              aria-label={tx("Download")}
            >
              <Download size={15} />
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
