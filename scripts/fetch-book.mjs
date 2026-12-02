// Downloads a public-domain book in the library's shape ({ edition, chapters: [{ title, text }] }), trying
// gutenberg.org, then its mirrors, then Standard Ebooks, then Wikisource, so one site being down doesn't stop imports.
// See src/lib/content/book-sources.ts.
//
// Usage:
//   npm run fetch:book -- --gutenberg 46 [--standard-ebooks charles-dickens/a-christmas-carol] [--wikisource "A Christmas Carol"] [--out book.json]
//   npm run fetch:book -- --search "christmas carol"     (searches the Gutenberg catalogue index on the mirrors)
//   --raw writes the cleaned plain text instead of JSON.
// The result still needs the usual hand edits and `npm run scan:language -- <book.json>` before it is added.
import { writeFileSync } from "node:fs";
import { GUTENBERG_HOSTS, USER_AGENT, fetchBook, searchGutindex } from "../src/lib/content/book-sources.ts";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const fetcher = async (url) => {
  const r = await fetch(url, { headers: { "User-Agent": USER_AGENT }, redirect: "follow", signal: AbortSignal.timeout(60_000) });
  return { ok: r.ok, status: r.status, contentType: r.headers.get("content-type") ?? "", text: await r.text() };
};
const log = (s) => console.error(s);

const query = opt("search");
if (query) {
  for (const host of GUTENBERG_HOSTS) {
    try {
      const r = await fetcher(`${host}/GUTINDEX.ALL`);
      if (!r.ok || !r.text.includes("GUTINDEX")) continue;
      const hits = searchGutindex(r.text, query);
      for (const h of hits) console.log(`${String(h.id).padStart(6)}  ${h.title}`);
      if (!hits.length) console.log("No matches. Titles in the index are sometimes split across lines; try fewer words.");
      process.exit(0);
    } catch (e) {
      log(`failed ${host}: ${e.message}`);
    }
  }
  console.error("The Gutenberg catalogue index was not available from any host.");
  process.exit(1);
}

const id = opt("gutenberg");
const book = await fetchBook(
  { gutenberg: id ? Number(id) : undefined, standardEbooks: opt("standard-ebooks"), wikisource: opt("wikisource") },
  fetcher,
  log,
).catch((e) => {
  console.error(e.message);
  process.exit(1);
});

const out = opt("out");
const words = book.chapters.reduce((n, c) => n + c.text.split(/\s+/).length, 0);
const body = args.includes("--raw")
  ? book.chapters.map((c) => (c.title ? `## ${c.title}\n\n${c.text}` : c.text)).join("\n\n")
  : JSON.stringify({ edition: book.edition, chapters: book.chapters }, null, 1) + "\n";
if (out) writeFileSync(out, body);
else console.log(body);
console.error(`From ${book.url}: ${book.chapters.length} chapter(s), ${words} words.`);
