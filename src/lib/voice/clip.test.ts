import { describe, expect, it } from "vitest";
import { CLIP, clipCaption, clipFileName, endCardOpacity, recorderFormat, voiceGain, wrapLines } from "./clip";

describe("recorderFormat", () => {
  it("prefers MP4 when the browser records it", () => {
    expect(recorderFormat((t) => t.startsWith("video/mp4") || t.startsWith("video/webm"))?.ext).toBe("mp4");
  });

  it("falls back to WebM", () => {
    expect(recorderFormat((t) => t === "video/webm;codecs=vp8,opus")).toEqual({ mimeType: "video/webm;codecs=vp8,opus", ext: "webm" });
  });

  it("is null when nothing can be recorded, or the check throws", () => {
    expect(recorderFormat(() => false)).toBeNull();
    expect(
      recorderFormat(() => {
        throw new Error("nope");
      }),
    ).toBeNull();
  });
});

describe("clipFileName", () => {
  it("names who reads what, and says Readli", () => {
    expect(clipFileName("Grandma Rosé", "The Tale of Peter Rabbit", "mp4")).toBe("grandma-rose-reads-the-tale-of-peter-rabbit-readli.mp4");
  });

  it("copes with names that are all punctuation", () => {
    expect(clipFileName("!!!", "???", "webm")).toBe("storyteller-reads-a-story-readli.webm");
  });
});

it("captions every share with where it came from", () => {
  expect(clipCaption("Nana", "Winnie-the-Pooh")).toContain("readli.ai");
});

describe("voiceGain", () => {
  it("fades in, holds, fades out before the end card and is silent after", () => {
    expect(voiceGain(0)).toBe(0);
    expect(voiceGain(CLIP.fadeInSeconds / 2)).toBeCloseTo(0.5);
    expect(voiceGain(5)).toBe(1);
    expect(voiceGain(CLIP.voiceSeconds - CLIP.fadeOutSeconds / 2)).toBeCloseTo(0.5);
    expect(voiceGain(CLIP.voiceSeconds)).toBe(0);
    expect(voiceGain(CLIP.seconds)).toBe(0);
  });
});

it("shows the end card only at the end", () => {
  expect(endCardOpacity(5)).toBe(0);
  expect(endCardOpacity(CLIP.seconds)).toBe(1);
});

describe("wrapLines", () => {
  const measure = (s: string) => s.length * 10;

  it("wraps words to the width", () => {
    expect(wrapLines("The Tale of Peter Rabbit", 120, measure)).toEqual(["The Tale of", "Peter Rabbit"]);
  });

  it("ends a title that's too long with an ellipsis", () => {
    const lines = wrapLines("one two three four five six seven eight", 90, measure, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]!.endsWith("…")).toBe(true);
    expect(measure(lines[1]!)).toBeLessThanOrEqual(90);
  });
});
