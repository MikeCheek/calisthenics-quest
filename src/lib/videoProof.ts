// ---------------------------------------------------------------------------
// Skill Check video clips, kept on this device only (IndexedDB) — never
// uploaded. A verified claim remembers the clip's key so the athlete can
// re-watch or share it as proof; if the browser's storage is cleared the
// claim stays verified, the clip is simply gone.
// ---------------------------------------------------------------------------

const DB = "barquests";
const STORE = "clips";
const MAX_SECONDS = 20;
export const CLIP_MAX_SECONDS = MAX_SECONDS;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

export async function saveClip(key: string, blob: Blob): Promise<void> {
  await tx("readwrite", (s) => s.put(blob, key));
}

export async function loadClip(key: string): Promise<Blob | undefined> {
  try {
    return (await tx<Blob | undefined>("readonly", (s) => s.get(key))) ?? undefined;
  } catch {
    return undefined;
  }
}

export async function clearClips(): Promise<void> {
  try {
    await tx("readwrite", (s) => s.clear());
  } catch {
    // nothing stored / storage unavailable
  }
}

// The first container this browser can record (Safari: mp4; others: webm).
export const RECORDER_MIMES = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp8", "video/webm", "video/webm;codecs=vp9"];

/**
 * how long a clip of this check may run: the hold plus time to get into
 * position and a few seconds over; reps and "did it" get a fixed allowance
 */
export function clipMaxSeconds(spec: { kind: "hold" | "reps" | "pass"; target: number } | undefined): number {
  if (!spec) return MAX_SECONDS;
  if (spec.kind === "hold") return Math.min(120, Math.max(MAX_SECONDS, Math.ceil(spec.target * 1.5) + 12));
  if (spec.kind === "reps") return Math.min(120, Math.max(30, spec.target * 4 + 12));
  return 45;
}

export function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  // H.264 in MP4 first: it plays everywhere (iPhone included) and shares as
  // a normal video; VP9 last — some phones record it as black frames
  return RECORDER_MIMES.find((m) => MediaRecorder.isTypeSupported(m));
}

export function clipExtension(mime: string): string {
  return mime.includes("mp4") ? "mp4" : "webm";
}

export function canRecordVideo(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && !!pickRecorderMime();
}
