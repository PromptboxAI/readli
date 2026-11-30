import { findCatalogBook } from "./catalog";

/** Enough of the first chapter to get a feel for the story, without giving much of it away. */
const TARGET_CHARS = 240;
const MAX_PARAGRAPHS = 3;
/** A single paragraph longer than this is cut at a sentence end. */
const MAX_PARAGRAPH_CHARS = 420;
/** How far the opening may run on to reach the end of a sentence. */
const HARD_MAX_CHARS = 900;

/** Words whose full stop doesn't end a sentence, as in "St. Nicholas" or "Mr. McGregor". */
const ABBREVIATIONS = new Set(["mr", "mrs", "ms", "messrs", "dr", "st", "mt", "jr", "sr", "prof", "rev", "capt", "col", "gen", "lt", "sgt", "mme", "mlle", "no", "vs"]);

/**
 * Where sentences end in a paragraph, as offsets just past the closing punctuation (and any closing
 * quote). Skips abbreviations, initials and dialogue that carries on ("“Rub-a-dub!” it goeth"). In
 * verse, only a line end counts, so an excerpt never stops partway through a line.
 */
export function sentenceEnds(p: string): number[] {
  const verse = p.includes("\n");
  const ends: number[] = [];
  for (const m of p.matchAll(/[.!?]+["”’')\]]*/g)) {
    const end = m.index + m[0].length;
    const rest = p.slice(end);
    if (rest.length > 0 && !/^\s/.test(rest)) continue;
    if (verse && rest.length > 0 && !/^[ \t]*\n/.test(rest)) continue;
    const next = rest.trimStart()[0];
    if (next && /\p{Ll}/u.test(next)) continue;
    if (m[0].startsWith(".") && !m[0].startsWith("..")) {
      const word = /([\p{L}]+)$/u.exec(p.slice(0, m.index))?.[1] ?? "";
      if (ABBREVIATIONS.has(word.toLowerCase())) continue;
      if (/^\p{Lu}$/u.test(word) && next !== undefined) continue;
    }
    ends.push(end);
  }
  return ends;
}

function endsSentence(p: string): boolean {
  return sentenceEnds(p).at(-1) === p.length;
}

/** A long paragraph, cut at the last sentence end that fits, or else the first one there is. */
function trimParagraph(p: string, max: number): string {
  if (p.length <= max) return p;
  const ends = sentenceEnds(p);
  const fits = ends.filter((e) => e <= max).at(-1);
  const end = fits ?? ends.find((e) => e <= HARD_MAX_CHARS);
  return end ? p.slice(0, end) : p;
}

/**
 * The opening paragraphs of a book, word for word from the edition Readli narrates, always ending on
 * the end of a sentence (the recorded sample on the book page reads exactly this). Verse keeps its
 * line breaks, so show each paragraph with `white-space: pre-line`. Empty for a book without its text.
 */
export function bookOpening(slug: string): string[] {
  const first = findCatalogBook(slug)?.chapters[0]?.text;
  if (!first) return [];
  const paragraphs = first
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const opening: string[] = [];
  let length = 0;
  for (const p of paragraphs) {
    const enough = opening.length === MAX_PARAGRAPHS || (opening.length > 0 && length >= TARGET_CHARS);
    if (enough && endsSentence(opening.at(-1)!)) break;
    if (enough) {
      // The last paragraph stopped partway through a sentence: carry on to where it ends.
      const end = sentenceEnds(p)[0];
      if (end !== undefined && length + end <= HARD_MAX_CHARS) {
        opening.push(p.slice(0, end));
        break;
      }
      if (length + p.length > HARD_MAX_CHARS) break;
      opening.push(p);
      length += p.length;
      continue;
    }
    const kept = trimParagraph(p, MAX_PARAGRAPH_CHARS);
    opening.push(kept);
    length += kept.length;
  }
  // Still mid-sentence (the sentence ran too long to finish): step back to the last one that ended.
  while (opening.length > 0 && !endsSentence(opening.at(-1)!)) {
    const last = opening.pop()!;
    const end = sentenceEnds(last).at(-1);
    if (end !== undefined) {
      opening.push(last.slice(0, end));
      break;
    }
    if (opening.length === 0) {
      opening.push(last);
      break;
    }
  }
  return opening;
}
