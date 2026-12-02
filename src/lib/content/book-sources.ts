/**
 * Where public-domain book texts come from, with backups for when one site is down.
 * Kevin, 2026-12-01: Project Gutenberg was down for weeks ("Temporarily Down for Maintenance"), which
 * stopped every import. The importer now tries gutenberg.org, then its official mirrors (same files and
 * layout), and books can also come from Standard Ebooks or Wikisource. Used by scripts/fetch-book.mjs.
 * Every source returns the library's book shape, { edition, chapters: [{ title, text }] }, with paragraphs
 * separated by a blank line, so a fetched book goes through the same hand edits and language scan as before.
 */

export type Chapter = { title: string; text: string };
export type FetchedBook = { edition: string; source: string; url: string; chapters: Chapter[] };
export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; contentType: string; text: string }>;

/** Wikimedia asks automated clients for a descriptive User-Agent and answers 429 without one. */
export const USER_AGENT = "ReadliBookImporter/1.0 (https://readli.ai)";

/** gutenberg.org first, then official mirrors that copy its files with the same layout. */
export const GUTENBERG_HOSTS = ["https://www.gutenberg.org", "https://gutenberg.pglaf.org", "https://aleph.gutenberg.org"];

/** Mirror directory for an ebook id: 46 -> "4", 7256 -> "7/2/5", 1 -> "0". */
export function gutenbergDir(id: number): string {
  const digits = String(id);
  return digits.length === 1 ? "0" : digits.slice(0, -1).split("").join("/");
}

/** Every URL to try for a Gutenberg ebook, in order. */
export function gutenbergUrls(id: number, hosts: string[] = GUTENBERG_HOSTS): string[] {
  const dir = gutenbergDir(id);
  return hosts.flatMap((h) => [
    `${h}/cache/epub/${id}/pg${id}.txt`,
    `${h}/${dir}/${id}/${id}-0.txt`,
    `${h}/${dir}/${id}/${id}.txt`,
  ]);
}

const START = /^\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG E-?BOOK.*$/im;
const END = /^\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG E-?BOOK.*$/im;

/** A real Gutenberg text, not a maintenance or error page served with a 200. */
export function isGutenbergText(text: string): boolean {
  return START.test(text) && END.test(text);
}

/** Drops the Gutenberg header and licence, keeping only the book. */
export function stripGutenberg(text: string): string {
  const t = text.replace(/\r\n?/g, "\n");
  const start = t.match(START);
  const end = t.match(END);
  const from = start ? start.index! + start[0].length : 0;
  const to = end ? end.index! : t.length;
  return t.slice(from, to).trim();
}

/** Joins wrapped lines into paragraphs. Blank lines separate paragraphs; indented lines (verse) keep their breaks. */
export function unwrap(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split("\n").map((l) => l.replace(/\s+$/, ""));
      const verse = lines.length > 1 && lines.filter((l) => /^\s{2,}\S/.test(l)).length >= lines.length / 2;
      return verse ? lines.map((l) => l.trim()).join("\n") : lines.map((l) => l.trim()).join(" ");
    })
    .map((p) => p.replace(/[ \t]+/g, " ").replace(/_([^_]+)_/g, "$1").trim())
    .filter(Boolean)
    .join("\n\n");
}

const HEADING = /^(CHAPTER|STAVE|BOOK|PART|STORY)\s+([IVXLC]+|\d+|[A-Z]+)\b[.:]?\s*(.*)$/i;

/** Splits a plain-text book at chapter headings ("CHAPTER I", "STAVE ONE", ...). One chapter when it has none. */
export function splitChapters(body: string): Chapter[] {
  const paras = unwrap(body).split("\n\n");
  const chapters: Chapter[] = [];
  let current: { title: string; paras: string[] } | null = null;
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i] ?? "";
    const m = p.length < 120 && !p.includes("\n") ? p.match(HEADING) : null;
    if (m) {
      if (current) chapters.push({ title: current.title, text: current.paras.join("\n\n") });
      let title = (m[3] ?? "").trim();
      const next = paras[i + 1];
      if (!title && next && next.length < 80 && !/[.!?,;]["”’]?$/.test(next.replace(/\.$/, ""))) {
        title = next.replace(/\.$/, "");
        i++;
      }
      current = { title: title ? titleCase(title) : `${titleCase(m[1] ?? "")} ${m[2] ?? ""}`, paras: [] };
    } else if (current) {
      current.paras.push(p);
    }
  }
  if (current) chapters.push({ title: current.title, text: current.paras.join("\n\n") });
  const withText = chapters.filter((c) => c.text);
  return withText.length > 1 ? withText : [{ title: "", text: paras.join("\n\n") }];
}

const SMALL = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "with"]);

function titleCase(s: string): string {
  if (s !== s.toUpperCase()) return s;
  return s
    .toLowerCase()
    .replace(/[a-z][a-z'’]*/g, (w, i: number) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e.charAt(1).toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Text of an HTML fragment: <br> become line breaks, tags dropped, entities decoded, spaces collapsed. */
export function htmlText(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<(sup|script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\u00ad/g, "")
    .trim();
}

/** Paragraphs (<p>, and verse lines inside <div class="poem"> style blocks) of an HTML fragment. */
export function htmlParagraphs(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const t = htmlText(m[1] ?? "");
    if (t) out.push(t);
  }
  return out;
}

/** Standard Ebooks single-page HTML: each bodymatter <section> is a chapter. */
export function parseStandardEbook(html: string): Chapter[] {
  const chapters: Chapter[] = [];
  const re = /<section\b[^>]*epub:type="([^"]*)"[^>]*>/gi;
  const starts = [...html.matchAll(re)].map((m) => ({ index: m.index!, end: m.index! + m[0].length, type: m[1] ?? "" }));
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i]!;
    if (!/bodymatter/.test(s.type) || /(halftitlepage|titlepage|imprint|colophon|endnotes|loi)/.test(s.type)) continue;
    const body = html.slice(s.end, i + 1 < starts.length ? starts[i + 1]!.index : html.length);
    const head = body.match(/<(hgroup|h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/i);
    const inner = head?.[2] ?? "";
    const titleParts = head ? [...inner.matchAll(/<(?:h[1-6]|p)\b[^>]*>([\s\S]*?)<\/(?:h[1-6]|p)>/gi)].map((m) => htmlText(m[1] ?? "")) : [];
    const title = (titleParts.length > 1 ? titleParts.slice(1).join(" ") : titleParts[0] ?? htmlText(inner)).trim();
    const text = htmlParagraphs(head ? body.replace(head[0], "") : body).join("\n\n");
    if (text) chapters.push({ title, text });
  }
  return chapters;
}

/** Wikisource parsed page HTML: drops the header box, navigation, page numbers and footnote markers. */
export function parseWikisourceHtml(html: string): string {
  const cleaned = html
    .replace(/<div[^>]*class="[^"]*(ws-noexport|wst-header|headertemplate|licenseContainer|ws-header)[^"]*"[\s\S]*?<\/div>\s*<\/div>/gi, "")
    .replace(/<span[^>]*class="[^"]*(pagenum|ws-pagenum|mw-editsection)[^"]*"[^>]*>[\s\S]*?<\/span>/gi, "")
    .replace(/<table[\s\S]*?<\/table>/gi, "");
  return htmlParagraphs(cleaned).join("\n\n");
}

/** Waits between requests. Tests swap it for an instant one. */
export const timing = { wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) };

/** One request, retried with growing waits when the site says it is getting too many (429). */
async function tryFetch(fetcher: Fetcher, url: string, log: (s: string) => void) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetcher(url);
      log(`${r.status} ${url}`);
      if (r.status !== 429 || attempt >= 5) return r;
    } catch (e) {
      log(`failed ${url}: ${(e as Error).message}`);
      return null;
    }
    await timing.wait(5000 * 2 ** attempt);
  }
}

/** A Gutenberg ebook from the first host that has it. */
export async function fetchGutenberg(id: number, fetcher: Fetcher, log: (s: string) => void = () => {}): Promise<FetchedBook> {
  for (const host of GUTENBERG_HOSTS) {
    for (const url of gutenbergUrls(id, [host])) {
      const r = await tryFetch(fetcher, url, log);
      if (r?.ok && isGutenbergText(r.text)) {
        return { edition: `gutenberg-${id}`, source: "gutenberg", url, chapters: splitChapters(stripGutenberg(r.text)) };
      }
      if (!r || r.status >= 500 || r.ok) break;
    }
  }
  throw new Error(`Gutenberg #${id} was not available from gutenberg.org or any mirror.`);
}

/** A Standard Ebooks book by its URL slug, such as "charles-dickens/a-christmas-carol". */
export async function fetchStandardEbook(slug: string, fetcher: Fetcher, log: (s: string) => void = () => {}): Promise<FetchedBook> {
  const clean = slug.replace(/^https?:\/\/standardebooks\.org\/ebooks\//, "").replace(/\/+$/, "");
  const url = `https://standardebooks.org/ebooks/${clean}/text/single-page`;
  const r = await tryFetch(fetcher, url, log);
  if (!r?.ok) throw new Error(`Standard Ebooks has no book at ${clean}.`);
  const chapters = parseStandardEbook(r.text);
  if (!chapters.length) throw new Error(`Standard Ebooks page for ${clean} had no chapters.`);
  return { edition: `standardebooks-${clean.replace(/\//g, "_")}`, source: "standardebooks", url, chapters };
}

const WIKISOURCE_API = "https://en.wikisource.org/w/api.php";

/** A Wikisource work by page title. A work split into subpages ("Title/Chapter 1") becomes one chapter per subpage. */
export async function fetchWikisource(title: string, fetcher: Fetcher, log: (s: string) => void = () => {}): Promise<FetchedBook> {
  const page = title.replace(/^https?:\/\/en\.wikisource\.org\/wiki\//, "").replace(/_/g, " ");
  const parse = async (t: string) => {
    const url = `${WIKISOURCE_API}?action=parse&format=json&formatversion=2&prop=text&redirects=1&page=${encodeURIComponent(t)}`;
    const r = await tryFetch(fetcher, url, log);
    if (!r?.ok) throw new Error(`Wikisource page "${t}" could not be read (${r?.status ?? "no response"}).`);
    const json = JSON.parse(r.text);
    if (json.error) throw new Error(`Wikisource: ${json.error.info}`);
    return json.parse.text as string;
  };
  const listUrl = `${WIKISOURCE_API}?action=query&format=json&formatversion=2&list=prefixsearch&pslimit=200&pssearch=${encodeURIComponent(page + "/")}`;
  const list = await tryFetch(fetcher, listUrl, log);
  const subpages: string[] = list?.ok ? (JSON.parse(list.text).query?.prefixsearch ?? []).map((p: { title: string }) => p.title) : [];
  const ordered = subpages
    .filter((t) => t.startsWith(page + "/") && !t.slice(page.length + 1).includes("/"))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const chapters: Chapter[] = [];
  if (ordered.length) {
    for (const t of ordered) {
      await timing.wait(3000);
      const text = parseWikisourceHtml(await parse(t));
      if (text) chapters.push({ title: t.slice(page.length + 1), text });
    }
  } else {
    const text = parseWikisourceHtml(await parse(page));
    if (text) chapters.push({ title: "", text });
  }
  if (!chapters.length) throw new Error(`Wikisource page "${page}" had no text.`);
  return { edition: `wikisource-${page.replace(/\s+/g, "_")}`, source: "wikisource", url: `https://en.wikisource.org/wiki/${encodeURIComponent(page.replace(/ /g, "_"))}`, chapters };
}

export type BookRequest = { gutenberg?: number; standardEbooks?: string; wikisource?: string };

/** Tries each source the request names, in order: Gutenberg (and mirrors), Standard Ebooks, Wikisource. */
export async function fetchBook(req: BookRequest, fetcher: Fetcher, log: (s: string) => void = () => {}): Promise<FetchedBook> {
  const errors: string[] = [];
  const attempts: [boolean, () => Promise<FetchedBook>][] = [
    [req.gutenberg != null, () => fetchGutenberg(req.gutenberg!, fetcher, log)],
    [!!req.standardEbooks, () => fetchStandardEbook(req.standardEbooks!, fetcher, log)],
    [!!req.wikisource, () => fetchWikisource(req.wikisource!, fetcher, log)],
  ];
  for (const [wanted, attempt] of attempts) {
    if (!wanted) continue;
    try {
      return await attempt();
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  throw new Error(errors.length ? errors.join("\n") : "Name at least one source.");
}

/** Searches the Gutenberg catalogue index (GUTINDEX.ALL, served by the mirrors too) for a title or author. */
export function searchGutindex(index: string, query: string, limit = 20): { title: string; id: number }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: { title: string; id: number }[] = [];
  for (const line of index.split("\n")) {
    const m = line.match(/^(\S.*?)\s{2,}(\d{1,6})\s*$/);
    if (!m) continue;
    const title = (m[1] ?? "").trim();
    if (words.every((w) => title.toLowerCase().includes(w))) hits.push({ title, id: Number(m[2]) });
    if (hits.length >= limit) break;
  }
  return hits;
}
