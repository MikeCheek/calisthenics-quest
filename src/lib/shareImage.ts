// Browser-only: rasterize a card's SVG to PNG and hand it to the system
// share sheet (phones), falling back to a download (desktop / unsupported).

export function svgToPngBlob(svg: string, width: number, height: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("no canvas"));
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png");
    };
    img.onerror = () => reject(new Error("svg load failed"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

export type ShareOutcome = "shared" | "downloaded" | "cancelled";

export async function shareOrDownload(blob: Blob, fileName: string, title: string): Promise<ShareOutcome> {
  const file = new File([blob], fileName, { type: blob.type || "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title });
      return "shared";
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return "cancelled";
      // fall through to a download if the share sheet failed for another reason
    }
  }
  downloadBlob(blob, fileName);
  return "downloaded";
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- cards over a photo or a video ----

type Drawable = CanvasImageSource & ({ width: number; height: number } | { videoWidth: number; videoHeight: number });

const sizeOf = (s: Drawable): [number, number] =>
  "videoWidth" in s ? [s.videoWidth, s.videoHeight] : [(s as { width: number }).width, (s as { height: number }).height];

/** draws the picture to fill the frame, cropped to it (like CSS object-fit: cover) */
export function drawCover(ctx: CanvasRenderingContext2D, src: Drawable, w: number, h: number) {
  const [sw, sh] = sizeOf(src);
  if (!sw || !sh) return;
  const scale = Math.max(w / sw, h / sh);
  const cw = w / scale;
  const ch = h / scale;
  ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
}

/** the card's SVG drawn once on a canvas, to lay over each frame */
export function svgToCanvas(svg: string, width: number, height: number): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")?.drawImage(img, 0, 0, width, height);
      resolve(canvas);
    };
    img.onerror = () => reject(new Error("svg load failed"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

/** a photo (from the camera or the gallery) under the card, as a PNG */
export async function cardOnPhoto(photo: Blob, svg: string, width: number, height: number): Promise<Blob> {
  const bitmap = await createImageBitmap(photo); // turned the right way up (EXIF)
  const overlay = await svgToCanvas(svg, width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  drawCover(ctx, bitmap, width, height);
  bitmap.close?.();
  ctx.drawImage(overlay, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/jpeg", 0.9));
}

export const VIDEO_CARD_MAX_SECONDS = 30;

/**
 * a video (picked, or the recorded attempt) under the card, as a video:
 * played once in the page and re-recorded with the card on top (real time,
 * up to 30 s). Video cards are 720 wide, which keeps phones up to speed.
 */
export async function cardOnVideo(
  clip: Blob,
  svg: string,
  format: [number, number],
  onProgress?: (p: number) => void
): Promise<Blob> {
  const { pickRecorderMime } = await import("./videoProof");
  const mime = pickRecorderMime();
  if (!mime) throw new Error("no recorder");
  const w = 720;
  const h = Math.round((720 * format[1]) / format[0]);
  const overlay = await svgToCanvas(svg, w, h);
  const url = URL.createObjectURL(clip);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("video load failed"));
    });
    const canvas = document.createElement("canvas") as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream };
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx || !canvas.captureStream) throw new Error("no canvas stream");
    const limit = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration, VIDEO_CARD_MAX_SECONDS) : VIDEO_CARD_MAX_SECONDS;
    const draw = () => {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      drawCover(ctx, video, w, h);
      ctx.drawImage(overlay, 0, 0);
    };
    draw();
    const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 5_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunks, { type: (rec.mimeType || mime).split(";")[0] }));
    });
    rec.start();
    await video.play();
    await new Promise<void>((resolve) => {
      let frame = 0;
      const tick = () => {
        draw();
        onProgress?.(Math.min(1, video.currentTime / limit));
        if (video.ended || video.currentTime >= limit) return resolve();
        frame = requestAnimationFrame(tick);
      };
      video.onended = () => {
        cancelAnimationFrame(frame);
        resolve();
      };
      tick();
    });
    video.pause();
    rec.stop();
    const out = await done;
    if (!out.size) throw new Error("empty video");
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
