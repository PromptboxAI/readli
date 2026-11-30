import { describe, expect, it } from "vitest";
import { CATALOG } from "./catalog";
import { bookOpening, sentenceEnds } from "./opening";

describe("bookOpening", () => {
  it("starts with the story's own first words", () => {
    const opening = bookOpening("the-tale-of-peter-rabbit");
    expect(opening[0]).toBe("Once upon a time there were four little Rabbits, and their names were—");
    expect(opening.length).toBeGreaterThan(1);
    expect(opening.length).toBeLessThanOrEqual(3);
  });

  it("keeps verse line breaks", () => {
    expect(bookOpening("the-owl-and-the-pussy-cat")[0]).toContain("\n");
  });

  it("gives every catalog book a short opening", () => {
    for (const b of CATALOG) {
      const opening = bookOpening(b.slug);
      expect(opening.length, b.slug).toBeGreaterThan(0);
      expect(opening.join(" ").length, b.slug).toBeLessThan(1300);
    }
  });

  it("never stops partway through a sentence", () => {
    for (const b of CATALOG) {
      const last = bookOpening(b.slug).at(-1)!;
      expect(sentenceEnds(last).at(-1), `${b.slug}: ${last.slice(-60)}`).toBe(last.length);
    }
  });

  it("reads past abbreviations like St. to the real end of the sentence", () => {
    const opening = bookOpening("twas-the-night-before-christmas").join("\n");
    expect(opening).toContain("In hopes that St. Nicholas soon would be there;");
    expect(opening).toMatch(/[.!?]$/);
  });

  it("finds sentence ends", () => {
    expect(sentenceEnds("Mr. McGregor ran. Then he stopped!")).toEqual([17, 34]);
    expect(sentenceEnds("“Rub-a-dub!” it goeth. Yes.")).toEqual([22, 27]);
    expect(sentenceEnds("He sat. And sang,\nHe said yes.")).toEqual([30]);
  });

  it("is empty for a book Readli doesn't have", () => {
    expect(bookOpening("not-a-book")).toEqual([]);
  });
});
