import { CLIP, endCardOpacity, recorderFormat, voiceGain, wrapLines, type RecorderFormat } from "@/lib/voice/clip";

/** What the clip shows: who is reading, which book, and its cover. */
export interface ClipContent {
  name: string;
  title: string;
  coverUrl: string | null;
}

export interface MadeClip {
  blob: Blob;
  format: RecorderFormat;
}

const INK = "#283548";
const BACKGROUND = "#ffeae4";
const CORAL = "#c9402f";
const SURFACE = "#fffef9";

/** Whether this browser can make the video at all. */
export function canMakeClips(): boolean {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined" || typeof AudioContext === "undefined") return false;
  if (typeof HTMLCanvasElement.prototype.captureStream !== "function") return false;
  return recorderFormat((t) => MediaRecorder.isTypeSupported(t)) !== null;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** The page's own fonts (Fredoka for headings, Nunito Sans for text), so the video looks like Readli. */
function fonts() {
  const css = getComputedStyle(document.documentElement);
  const display = css.getPropertyValue("--font-fredoka").trim() || "ui-rounded, system-ui, sans-serif";
  const text = css.getPropertyValue("--font-nunito-sans").trim() || "system-ui, sans-serif";
  return { display, text };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

interface Assets {
  cover: HTMLImageElement | null;
  readi: HTMLImageElement | null;
  mascot: HTMLImageElement | null;
  font: { display: string; text: string };
}

/** One frame of the clip at `t` seconds. `levels` are the voice's loudness bands, 0 to 1. */
export function drawFrame(ctx: CanvasRenderingContext2D, content: ClipContent, assets: Assets, t: number, levels: number[]) {
  const { width: W, height: H } = CLIP;
  const { font } = assets;
  ctx.save();
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, W, H);

  // The cover, like a book on the shelf.
  const cw = 400;
  const ch = 533;
  const cx = (W - cw) / 2;
  const cy = 150;
  ctx.save();
  ctx.shadowColor = "rgba(40,53,72,0.28)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  roundRect(ctx, cx, cy, cw, ch, 22);
  ctx.fillStyle = SURFACE;
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, cx, cy, cw, ch, 22);
  ctx.clip();
  if (assets.cover) ctx.drawImage(assets.cover, cx, cy, cw, ch);
  else {
    ctx.fillStyle = "#ffce58";
    ctx.fillRect(cx, cy, cw, ch);
  }
  ctx.restore();

  // Who is reading what.
  ctx.textAlign = "center";
  ctx.fillStyle = INK;
  ctx.font = `600 64px ${font.display}`;
  const nameLines = wrapLines(content.name, W - 120, (s) => ctx.measureText(s).width, 1);
  let y = cy + ch + 100;
  for (const line of nameLines) {
    ctx.fillText(line, W / 2, y);
    y += 70;
  }
  ctx.font = `600 34px ${font.text}`;
  ctx.fillStyle = "rgba(40,53,72,0.8)";
  const titleLines = wrapLines(`reading ${content.title}`, W - 140, (s) => ctx.measureText(s).width, 2);
  for (const line of titleLines) {
    ctx.fillText(line, W / 2, y);
    y += 44;
  }

  // The voice, as bars that move with it.
  const bars = levels.length;
  const barW = 14;
  const gap = 10;
  const total = bars * barW + (bars - 1) * gap;
  const baseY = Math.max(y + 70, 1040);
  for (let i = 0; i < bars; i++) {
    // Low notes (the loudest) in the middle, fading out to both sides.
    const band = Math.min(levels.length - 1, Math.round(Math.abs(i - (bars - 1) / 2)) * 2);
    const h = 10 + levels[band]! * 90;
    ctx.fillStyle = CORAL;
    roundRect(ctx, (W - total) / 2 + i * (barW + gap), baseY - h / 2, barW, h, barW / 2);
    ctx.fill();
  }

  // How far along: a thin line at the bottom.
  const progress = Math.min(1, t / CLIP.voiceSeconds);
  ctx.fillStyle = "rgba(40,53,72,0.12)";
  roundRect(ctx, 80, 1150, W - 160, 8, 4);
  ctx.fill();
  ctx.fillStyle = INK;
  roundRect(ctx, 80, 1150, Math.max(8, (W - 160) * progress), 8, 4);
  ctx.fill();

  // The small watermark, always there.
  ctx.globalAlpha = 0.85;
  if (assets.readi) ctx.drawImage(assets.readi, W - 238, 1196, 48, 33);
  ctx.textAlign = "left";
  ctx.font = `600 30px ${font.display}`;
  ctx.fillStyle = INK;
  ctx.fillText("readli.ai", W - 182, 1224);
  ctx.globalAlpha = 1;

  // The end card: where to get one.
  const end = endCardOpacity(t);
  if (end > 0) {
    ctx.globalAlpha = end;
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    if (assets.mascot) {
      const mw = 420;
      const mh = (assets.mascot.height / assets.mascot.width) * mw;
      ctx.drawImage(assets.mascot, (W - mw) / 2, 290, mw, mh);
    }
    ctx.fillStyle = SURFACE;
    ctx.font = `600 58px ${font.display}`;
    const lines = wrapLines("Bedtime stories in the voices your kids love", W - 120, (s) => ctx.measureText(s).width, 3);
    let ey = 640;
    for (const line of lines) {
      ctx.fillText(line, W / 2, ey);
      ey += 68;
    }
    ctx.fillStyle = "#ffce58";
    ctx.font = `600 64px ${font.display}`;
    ctx.fillText("readli.ai", W / 2, ey + 80);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/**
 * Makes the clip: the storyteller's reading, faded out before a Readli end card, recorded as a video in
 * real time (so it takes the clip's 20 seconds). Nothing is played aloud or uploaded while it's made.
 */
export async function makeClip(audio: ArrayBuffer, content: ClipContent, onProgress: (fraction: number) => void): Promise<MadeClip> {
  const format = recorderFormat((t) => MediaRecorder.isTypeSupported(t));
  if (!format) throw new Error("This browser can't make videos.");
  const ac = new AudioContext();
  try {
    const buffer = await ac.decodeAudioData(audio.slice(0));
    const [cover, readi, mascot] = await Promise.all([
      content.coverUrl ? loadImage(content.coverUrl) : Promise.resolve(null),
      loadImage("/brand/readi-icon.webp"),
      loadImage("/brand/readi-listening.webp"),
    ]);
    await document.fonts?.ready;
    const assets: Assets = { cover, readi, mascot, font: fonts() };

    const canvas = document.createElement("canvas");
    canvas.width = CLIP.width;
    canvas.height = CLIP.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser can't make videos.");
    drawFrame(ctx, content, assets, 0, new Array(16).fill(0));

    const source = ac.createBufferSource();
    source.buffer = buffer;
    const gain = ac.createGain();
    const analyser = ac.createAnalyser();
    analyser.fftSize = 64;
    const out = ac.createMediaStreamDestination();
    source.connect(gain).connect(analyser).connect(out);

    const video = canvas.captureStream(CLIP.fps);
    const stream = new MediaStream([...video.getVideoTracks(), ...out.stream.getAudioTracks()]);
    const recorder = new MediaRecorder(stream, { mimeType: format.mimeType, videoBitsPerSecond: 3_000_000, audioBitsPerSecond: 128_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const stopped = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error("The video couldn't be recorded."));
    });

    if (ac.state === "suspended") await ac.resume();
    const start = ac.currentTime + 0.1;
    // The volume curve, set ahead so it's exact whatever the frame rate does.
    gain.gain.setValueAtTime(0, start);
    for (let s = 0; s <= CLIP.voiceSeconds; s += 0.05) gain.gain.linearRampToValueAtTime(voiceGain(s), start + s);
    recorder.start(250);
    source.start(start, 0, Math.min(buffer.duration, CLIP.voiceSeconds));

    const bins = new Uint8Array(analyser.frequencyBinCount);
    const levels = new Array(16).fill(0);
    await new Promise<void>((resolve) => {
      const tick = () => {
        const t = Math.max(0, ac.currentTime - start);
        analyser.getByteFrequencyData(bins);
        for (let i = 0; i < levels.length; i++) {
          const v = (bins[i + 1] ?? 0) / 255;
          levels[i] = levels[i] * 0.6 + v * 0.4;
        }
        drawFrame(ctx, content, assets, t, levels);
        onProgress(Math.min(1, t / CLIP.seconds));
        if (t >= CLIP.seconds) resolve();
        // A timer, not requestAnimationFrame, so drawing doesn't stop if the tab is in the background.
        else setTimeout(tick, 1000 / CLIP.fps);
      };
      tick();
    });
    recorder.stop();
    await stopped;
    for (const track of stream.getTracks()) track.stop();
    return { blob: new Blob(chunks, { type: format.mimeType.split(";")[0] }), format };
  } finally {
    await ac.close().catch(() => undefined);
  }
}
