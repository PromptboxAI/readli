/**
 * The shareable clip (Kevin, 2026-11-29): a 20-second video of a storyteller reading, with a small Readli
 * watermark and an end card, for Grandma to post or send. Only the voice's owner can make one (Kevin chose
 * owner-only), from their own invitation preview. The video is made in the owner's browser and never stored
 * by Readli, so the voice only leaves when its owner shares the file.
 */
export const CLIP = {
  /** The whole video. */
  seconds: 20,
  /** The voice plays this long, then the end card takes over. */
  voiceSeconds: 17.5,
  fadeInSeconds: 0.15,
  fadeOutSeconds: 1.2,
  /** Portrait, for stories, reels, WhatsApp and texts. */
  width: 720,
  height: 1280,
  fps: 30,
} as const;

export interface RecorderFormat {
  mimeType: string;
  ext: "mp4" | "webm";
}

/** MP4 first, since phones, Instagram and iMessage all take it; WebM where the browser only records that. */
const FORMATS: RecorderFormat[] = [
  { mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: "mp4" },
  { mimeType: "video/mp4;codecs=avc1.64001F,mp4a.40.2", ext: "mp4" },
  { mimeType: "video/mp4;codecs=avc3.42E01E,mp4a.40.2", ext: "mp4" },
  { mimeType: "video/mp4;codecs=avc1,mp4a", ext: "mp4" },
  { mimeType: "video/mp4", ext: "mp4" },
  { mimeType: "video/webm;codecs=vp9,opus", ext: "webm" },
  { mimeType: "video/webm;codecs=vp8,opus", ext: "webm" },
  { mimeType: "video/webm", ext: "webm" },
];

/** The best video format this browser can record, or null when it can't record video at all. */
export function recorderFormat(isTypeSupported: (type: string) => boolean): RecorderFormat | null {
  return FORMATS.find((f) => {
    try {
      return isTypeSupported(f.mimeType);
    } catch {
      return false;
    }
  }) ?? null;
}

function slug(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "grandma-reads-the-tale-of-peter-rabbit-readli.mp4" */
export function clipFileName(name: string, title: string, ext: RecorderFormat["ext"]): string {
  const who = slug(name) || "storyteller";
  const book = slug(title).slice(0, 50).replace(/-+$/, "") || "a-story";
  return `${who}-reads-${book}-readli.${ext}`;
}

/** The words that go with a share, so every post says where it came from. */
export function clipCaption(name: string, title: string): string {
  return `${name} reading ${title}, in their own voice, on Readli. Bedtime stories in the voices your kids love: readli.ai`;
}

/** The voice's volume at `t` seconds: a quick fade in, a gentle fade out before the end card, then silence. */
export function voiceGain(t: number): number {
  if (t <= 0 || t >= CLIP.voiceSeconds) return 0;
  if (t < CLIP.fadeInSeconds) return t / CLIP.fadeInSeconds;
  const fadeStart = CLIP.voiceSeconds - CLIP.fadeOutSeconds;
  if (t > fadeStart) return (CLIP.voiceSeconds - t) / CLIP.fadeOutSeconds;
  return 1;
}

/** How far the end card has faded in at `t` seconds (0 before it starts, 1 once it's fully shown). */
export function endCardOpacity(t: number): number {
  const start = CLIP.voiceSeconds - 0.4;
  return Math.min(1, Math.max(0, (t - start) / 0.6));
}

/** Breaks a title into lines that fit, measured by the caller (a canvas's measureText). */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number, maxLines = 3): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1]!;
  while (last.length > 1 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1).trimEnd();
  kept[maxLines - 1] = `${last}…`;
  return kept;
}
