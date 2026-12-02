import { beforeEach, describe, expect, it } from "vitest";
import {
  type Fetcher,
  fetchBook,
  gutenbergDir,
  gutenbergUrls,
  isGutenbergText,
  parseStandardEbook,
  parseWikisourceHtml,
  searchGutindex,
  splitChapters,
  stripGutenberg,
  timing,
} from "./book-sources";

const PG = `The Project Gutenberg eBook of A Test

*** START OF THE PROJECT GUTENBERG EBOOK A TEST ***

STAVE I.

MARLEY'S GHOST.

Marley was dead: to begin with. There is no doubt
whatever about that.

Mind! I don't mean to say _that_ I know.

STAVE II.

THE FIRST OF THE THREE SPIRITS.

When Scrooge awoke, it was so dark.

*** END OF THE PROJECT GUTENBERG EBOOK A TEST ***

licence text`;

const MAINTENANCE = "<html><h1>Temporarily Down for Maintenance</h1></html>";

function fakeFetcher(pages: Record<string, { status: number; text: string }>, seen: string[] = []): Fetcher {
  return async (url) => {
    seen.push(url);
    const p = pages[url] ?? { status: 404, text: "not found" };
    return { ok: p.status >= 200 && p.status < 300, status: p.status, contentType: "", text: p.text };
  };
}

beforeEach(() => {
  timing.wait = async () => {};
});

describe("Gutenberg paths", () => {
  it("builds mirror directories from the ebook id", () => {
    expect(gutenbergDir(1)).toBe("0");
    expect(gutenbergDir(46)).toBe("4");
    expect(gutenbergDir(7256)).toBe("7/2/5");
    expect(gutenbergUrls(46, ["https://m"])).toEqual([
      "https://m/cache/epub/46/pg46.txt",
      "https://m/4/46/46-0.txt",
      "https://m/4/46/46.txt",
    ]);
  });

  it("tells a real text from a maintenance page and strips the licence", () => {
    expect(isGutenbergText(PG)).toBe(true);
    expect(isGutenbergText(MAINTENANCE)).toBe(false);
    const body = stripGutenberg(PG);
    expect(body.startsWith("STAVE I.")).toBe(true);
    expect(body).not.toContain("licence");
  });

  it("splits staves and chapters, unwraps lines and drops _italics_ marks", () => {
    const chapters = splitChapters(stripGutenberg(PG));
    expect(chapters.map((c) => c.title)).toEqual(["Marley's Ghost", "The First of the Three Spirits"]);
    expect(chapters[0]?.text).toBe("Marley was dead: to begin with. There is no doubt whatever about that.\n\nMind! I don't mean to say that I know.");
  });

  it("keeps a book with no chapter headings as one chapter, and verse line breaks", () => {
    const chapters = splitChapters("The owl and the cat\n\n  went to sea\n  in a boat.");
    expect(chapters).toEqual([{ title: "", text: "The owl and the cat\n\nwent to sea\nin a boat." }]);
  });
});

describe("fetchBook", () => {
  it("falls back from gutenberg.org to a mirror when the main site is down", async () => {
    const seen: string[] = [];
    const book = await fetchBook(
      { gutenberg: 46 },
      fakeFetcher(
        {
          "https://www.gutenberg.org/cache/epub/46/pg46.txt": { status: 503, text: MAINTENANCE },
          "https://gutenberg.pglaf.org/cache/epub/46/pg46.txt": { status: 200, text: PG },
        },
        seen,
      ),
    );
    expect(book.edition).toBe("gutenberg-46");
    expect(book.url).toBe("https://gutenberg.pglaf.org/cache/epub/46/pg46.txt");
    expect(seen.filter((u) => u.startsWith("https://www.gutenberg.org"))).toHaveLength(1);
    expect(book.chapters).toHaveLength(2);
  });

  it("ignores a maintenance page served with 200 and moves on to Standard Ebooks", async () => {
    const se = `<section id="chapter-1" epub:type="bodymatter chapter z3998:fiction"><hgroup><h2 epub:type="ordinal">I</h2><p epub:type="title">Marley’s Ghost</p></hgroup><p>Marley was dead, to begin with.</p><p>Mind &amp; matter.</p></section><section id="colophon" epub:type="backmatter colophon"><p>Credits</p></section>`;
    const pages: Record<string, { status: number; text: string }> = {
      "https://standardebooks.org/ebooks/charles-dickens/a-christmas-carol/text/single-page": { status: 200, text: se },
    };
    for (const u of gutenbergUrls(46)) pages[u] = { status: 200, text: MAINTENANCE };
    const book = await fetchBook({ gutenberg: 46, standardEbooks: "charles-dickens/a-christmas-carol" }, fakeFetcher(pages));
    expect(book.source).toBe("standardebooks");
    expect(book.chapters).toEqual([{ title: "Marley’s Ghost", text: "Marley was dead, to begin with.\n\nMind & matter." }]);
  });

  it("reads a Wikisource work chapter by chapter, retrying when rate limited", async () => {
    const api = "https://en.wikisource.org/w/api.php";
    const list = `${api}?action=query&format=json&formatversion=2&list=prefixsearch&pslimit=200&pssearch=${encodeURIComponent("Tale/")}`;
    const parse = (t: string) => `${api}?action=parse&format=json&formatversion=2&prop=text&redirects=1&page=${encodeURIComponent(t)}`;
    const html = (p: string) => JSON.stringify({ parse: { text: `<div class="ws-noexport"><div>Header</div></div><p>${p}<span class="pagenum">[12]</span></p>` } });
    let calls = 0;
    const base = fakeFetcher({
      [list]: { status: 200, text: JSON.stringify({ query: { prefixsearch: [{ title: "Tale/Chapter 10" }, { title: "Tale/Chapter 2" }, { title: "Tale/Chapter 2/Notes" }] } }) },
      [parse("Tale/Chapter 2")]: { status: 200, text: html("Two.") },
      [parse("Tale/Chapter 10")]: { status: 200, text: html("Ten.") },
    });
    const fetcher: Fetcher = async (url) => (url === parse("Tale/Chapter 2") && calls++ === 0 ? { ok: false, status: 429, contentType: "", text: "" } : base(url));
    const book = await fetchBook({ wikisource: "Tale" }, fetcher);
    expect(book.chapters).toEqual([
      { title: "Chapter 2", text: "Two." },
      { title: "Chapter 10", text: "Ten." },
    ]);
  });

  it("says which sources failed when none has the book", async () => {
    await expect(fetchBook({ gutenberg: 1 }, fakeFetcher({}))).rejects.toThrow(/not available from gutenberg.org or any mirror/);
  });
});

describe("parsers", () => {
  it("skips Standard Ebooks front and back matter", () => {
    const html = `<section epub:type="frontmatter titlepage"><p>Title</p></section><section epub:type="bodymatter z3998:fiction"><p>Only story.</p></section>`;
    expect(parseStandardEbook(html)).toEqual([{ title: "", text: "Only story." }]);
  });

  it("turns Wikisource line breaks into verse lines", () => {
    expect(parseWikisourceHtml("<p>One line<br/>Next line</p>")).toBe("One line\nNext line");
  });

  it("searches the Gutenberg catalogue index", () => {
    const index = "A Christmas Carol, by Charles Dickens                                       46\nThe Gift of the Magi, by O. Henry                                       7256\n";
    expect(searchGutindex(index, "christmas carol")).toEqual([{ title: "A Christmas Carol, by Charles Dickens", id: 46 }]);
  });
});
