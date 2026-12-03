"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { pickRecorderMime } from "@/lib/videoProof";
import type { TimerEvent } from "@/components/ExerciseTimer";
import { Circle, Square, RefreshCcw, SwitchCamera, Check, X, ZoomIn } from "lucide-react";

type Phase = "starting" | "ready" | "recording" | "review" | "error";

/** a nudge from the exercise timer: start with the attempt, stop when it ends */
export interface RecorderCue {
  kind: "start" | "stop";
  n: number; // changes on every cue
}

/** the cue a timer event gives the recorder: the countdown starts it, the end of the attempt stops it */
export function cueFromTimer(e: TimerEvent, prev: RecorderCue | null | undefined): RecorderCue | null {
  const kind = e.type === "setStart" ? "start" : e.type === "rest" || e.type === "done" ? "stop" : null;
  return kind ? { kind, n: (prev?.n ?? 0) + 1 } : null;
}

interface Zoom {
  hw: boolean; // the camera zooms itself (else: cropped in software)
  min: number;
  max: number;
  step: number;
}

type ZoomCaps = MediaTrackCapabilities & { zoom?: { min: number; max: number; step?: number } };

const STOP_AFTER_MS = 1500; // a moment after the timer, so the end is on camera
const LONG_SIDE = 1280;

// Records a Skill Check attempt, right under the timer. The camera opens
// here (not over the timer), recording starts with the timer's countdown and
// stops a moment after the attempt — or with Record / Stop. The zoom slider
// uses the camera's own zoom when it has one (it can also go wider than 1×
// on phones with an ultra-wide lens), otherwise it crops the picture, and
// the clip is recorded as shown. Nothing leaves the device.
export default function VideoRecorder({
  open,
  onClose,
  onClip,
  onDiscard,
  maxSeconds,
  cue,
}: {
  open: boolean;
  onClose: () => void;
  onClip: (blob: Blob) => void;
  onDiscard?: () => void;
  maxSeconds: number;
  cue?: RecorderCue | null;
}) {
  const { tx } = useLanguage();
  const [phase, setPhase] = useState<Phase>("starting");
  const [failed, setFailed] = useState<"camera" | "recording">("camera");
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [elapsed, setElapsed] = useState(0);
  const [clip, setClip] = useState<{ blob: Blob; url: string } | null>(null);
  const [camKey, setCamKey] = useState(0);
  const [zoomCaps, setZoomCaps] = useState<Zoom | null>(null);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  zoomRef.current = zoom;
  const liveRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const drawRef = useRef<number | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAt = useRef(0);
  const chunks = useRef<Blob[]>([]);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };
  const stopDrawing = () => {
    if (drawRef.current !== null) cancelAnimationFrame(drawRef.current);
    drawRef.current = null;
  };

  useEffect(() => {
    if (!open || phase === "review") return;
    let cancelled = false;
    setPhase("starting");
    // no forced portrait size: asking for one made some phones crop (zoom
    // in) the picture. The usual 16:9 request comes back upright anyway.
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((stream) => {
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        stopStream();
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() ?? {}) as ZoomCaps;
        if (caps.zoom && caps.zoom.max > caps.zoom.min) {
          const now = (track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom ?? Math.max(caps.zoom.min, 1);
          setZoomCaps({ hw: true, min: caps.zoom.min, max: Math.min(caps.zoom.max, 10), step: caps.zoom.step || 0.1 });
          setZoom(now);
        } else {
          setZoomCaps({ hw: false, min: 1, max: 4, step: 0.1 });
          setZoom(1);
        }
        if (liveRef.current) {
          liveRef.current.srcObject = stream;
          liveRef.current.play().catch(() => {});
        }
        setPhase("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setFailed("camera");
        setPhase("error");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, facing, camKey]);

  // release the camera whenever the recorder closes
  useEffect(() => {
    if (open) return;
    if (recRef.current?.state === "recording") recRef.current.stop();
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopDrawing();
    stopStream();
    setClip((c) => {
      if (c) URL.revokeObjectURL(c.url);
      return null;
    });
    setPhase("starting");
  }, [open]);

  useEffect(
    () => () => {
      stopDrawing();
      stopStream();
    },
    []
  );

  const applyZoom = (v: number) => {
    setZoom(v);
    if (zoomCaps?.hw) {
      const track = streamRef.current?.getVideoTracks()[0];
      track?.applyConstraints({ advanced: [{ zoom: v } as MediaTrackConstraintSet] }).catch(() => {});
    }
  };

  // the elapsed time, and the stop at the longest a clip may run
  useEffect(() => {
    if (phase !== "recording") return;
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt.current) / 1000);
      setElapsed(s);
      if (s >= maxSeconds) stop();
    }, 250);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, maxSeconds]);

  // software zoom: the camera picture, cropped, drawn on a canvas that is
  // recorded instead of the camera itself
  const croppedStream = (): MediaStream | null => {
    const video = liveRef.current;
    if (!video || !video.videoWidth) return null;
    const canvas = document.createElement("canvas") as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream };
    if (!canvas.captureStream) return null;
    const scale = Math.min(1, LONG_SIDE / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const draw = () => {
      const z = Math.max(1, zoomRef.current);
      const sw = video.videoWidth / z;
      const sh = video.videoHeight / z;
      ctx.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
      drawRef.current = requestAnimationFrame(draw);
    };
    draw();
    return canvas.captureStream(30);
  };

  const start = () => {
    const camera = streamRef.current;
    const mime = pickRecorderMime();
    if (!camera || !mime || recRef.current?.state === "recording") return;
    const source = !zoomCaps?.hw && zoom > 1.01 ? croppedStream() ?? camera : camera;
    chunks.current = [];
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(source, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
    } catch {
      setFailed("recording");
      return setPhase("error");
    }
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.current.push(e.data);
    };
    rec.onstop = () => {
      stopDrawing();
      const type = (rec.mimeType || mime).split(";")[0];
      const blob = new Blob(chunks.current, { type });
      // the camera stays on until the recorder has handed over every byte
      stopStream();
      if (!blob.size) {
        setFailed("recording");
        setPhase("error");
        return;
      }
      setClip({ blob, url: URL.createObjectURL(blob) });
      setPhase("review");
      onClip(blob);
    };
    recRef.current = rec;
    startedAt.current = Date.now();
    setElapsed(0);
    // one piece at the end (no timeslice): Safari's sliced recordings can
    // come out black or cut short
    rec.start();
    setPhase("recording");
  };

  const stop = () => {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    if (recRef.current?.state === "recording") recRef.current.stop();
  };

  // the timer's cues
  useEffect(() => {
    if (!cue || !open) return;
    if (cue.kind === "start" && phase === "ready") start();
    if (cue.kind === "stop" && phase === "recording" && !stopTimer.current) stopTimer.current = setTimeout(stop, STOP_AFTER_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cue?.n]);

  const retake = () => {
    if (clip) URL.revokeObjectURL(clip.url);
    setClip(null);
    onDiscard?.();
    setPhase("starting");
    setCamKey((k) => k + 1); // reopen the camera
  };

  if (!open) return null;
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const softZoom = zoomCaps && !zoomCaps.hw ? zoom : 1;

  return (
    <div className="space-y-2 pt-1" data-testid="video-recorder">
      <div className="relative rounded-xl overflow-hidden bg-black border border-zinc-800 h-[42vh] max-h-80 min-h-48">
        {phase === "review" && clip ? (
          <video
            key={clip.url}
            src={`${clip.url}#t=0.001`}
            controls
            playsInline
            muted
            preload="metadata"
            className="absolute inset-0 w-full h-full object-contain"
          />
        ) : (
          <video
            ref={liveRef}
            muted
            playsInline
            autoPlay
            className="absolute inset-0 w-full h-full object-contain origin-center"
            style={{ transform: `${facing === "user" ? "scaleX(-1) " : ""}scale(${softZoom})` }}
          />
        )}
        {phase === "error" && (
          <div className="absolute inset-0 flex items-center justify-center p-5 text-center text-sm text-zinc-300 bg-zinc-950/90">
            {failed === "camera"
              ? tx("Couldn't open the camera — allow camera access in your browser settings, or log the result without video.")
              : tx("The recording didn't work on this browser — log the result without video, or try again.")}
          </div>
        )}
        {phase === "recording" && (
          <div className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-red-500/90 text-white text-xs px-2.5 py-1 stat-mono">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" /> {mmss(elapsed)} / {mmss(maxSeconds)}
          </div>
        )}
        {phase === "ready" && (
          <div className="absolute top-2 left-2 right-2 text-center">
            <span className="inline-block rounded-full bg-zinc-950/80 text-zinc-200 text-xs px-2.5 py-1">
              {tx("Recording starts with the timer")}
            </span>
          </div>
        )}
        <button
          onClick={onClose}
          aria-label={tx("Close the camera")}
          className="absolute top-1 right-1 w-11 h-11 flex items-center justify-center text-zinc-200"
        >
          <span className="w-7 h-7 rounded-full bg-zinc-950/70 flex items-center justify-center">
            <X size={15} />
          </span>
        </button>
      </div>

      {zoomCaps && phase !== "review" && phase !== "error" && (
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <ZoomIn size={14} className="shrink-0" aria-hidden />
          <span className="sr-only">{tx("Zoom")}</span>
          <input
            type="range"
            min={zoomCaps.min}
            max={zoomCaps.max}
            step={zoomCaps.step}
            value={zoom}
            onChange={(e) => applyZoom(Number(e.target.value))}
            className="flex-1 accent-orange-500 h-8"
            aria-label={tx("Zoom")}
          />
          <span className="stat-mono w-10 text-right">{zoom.toFixed(1)}×</span>
        </label>
      )}

      {phase === "review" ? (
        <div className="flex gap-2">
          <button onClick={retake} className="flex-1 min-h-11 rounded-xl border border-zinc-700 text-sm text-zinc-300 flex items-center justify-center gap-2">
            <RefreshCcw size={15} /> {tx("Retake")}
          </button>
          <button
            onClick={onClose}
            className="flex-1 min-h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/50 text-emerald-200 text-sm font-medium flex items-center justify-center gap-2"
          >
            <Check size={15} /> {tx("Clip saved")}
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <button
            onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
            disabled={phase === "recording"}
            aria-label={tx("Switch camera")}
            className="min-h-11 px-4 rounded-xl border border-zinc-700 text-zinc-300 disabled:opacity-40"
          >
            <SwitchCamera size={16} />
          </button>
          {phase === "recording" ? (
            <button onClick={stop} className="flex-1 min-h-11 rounded-xl bg-zinc-100 text-zinc-950 text-sm font-medium flex items-center justify-center gap-2">
              <Square size={14} /> {tx("Stop")}
            </button>
          ) : phase === "error" ? (
            <button
              onClick={() => setCamKey((k) => k + 1)}
              className="flex-1 min-h-11 rounded-xl border border-zinc-700 text-zinc-300 text-sm flex items-center justify-center gap-2"
            >
              <RefreshCcw size={14} /> {tx("Try again")}
            </button>
          ) : (
            <button
              onClick={start}
              disabled={phase !== "ready"}
              className="flex-1 min-h-11 rounded-xl bg-red-500 hover:bg-red-400 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-40"
            >
              <Circle size={14} className="fill-current" /> {tx("Record now")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
