// Records each book's opening ("How it starts" on its public page) in one Readli voice, for the play
// button on /books/<slug>. Files go to public/samples/books/<slug>.mp3; commit them to publish.
//
//   npm run samples:books -- [--only slug] [--force] [--dry-run] [--check]
//
// --check records nothing: when a book still needs a sample, it confirms the sample voice still works in
// ElevenLabs, so a pull request that adds a book fails before merge instead of the recording failing after.
//
// Reads ELEVENLABS_API_KEY and SAMPLE_VOICE_ID from .env.local (or the environment).
//
// Books that already have a sample of their current opening are skipped unless --force. texts.json, next
// to the mp3s, keeps a hash of the words each sample reads, so a book whose opening changes is re-recorded.
// With nothing to record it needs no keys.
// The "Book samples" GitHub workflow runs this on every push to main, so new books get theirs automatically.
// Uses ELEVENLABS_MODEL_ID if set, otherwise the model Readli narrates with.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bookOpening } from "@/lib/library/opening";
import { publicLibrary } from "@/lib/library/public";
import { DEFAULT_MODEL } from "@/lib/voice/elevenlabs";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // No such file; the environment may already have the keys.
  }
}

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
const force = args.includes("--force");
const dry = args.includes("--dry-run");
const check = args.includes("--check");
const key = process.env.ELEVENLABS_API_KEY;
const voice = process.env.SAMPLE_VOICE_ID;

const out = join(process.cwd(), "public", "samples", "books");
const textsFile = join(out, "texts.json");
const texts = existsSync(textsFile) ? JSON.parse(readFileSync(textsFile, "utf8")) : {};
const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const todo = [];
for (const { slug } of publicLibrary()) {
  if (only && slug !== only) continue;
  const file = join(out, `${slug}.mp3`);
  const text = bookOpening(slug).join("\n\n");
  if (!text) continue;
  if (existsSync(file) && texts[slug] === hash(text) && !force) continue;
  todo.push({ slug, file, text });
}
if (todo.length === 0) {
  console.log("Every book already has a sample.");
  process.exit(0);
}
if (!dry && (!key || !voice)) {
  console.error(`${todo.length} book${todo.length === 1 ? " needs a sample" : "s need samples"}: ${todo.map((b) => b.slug).join(", ")}.`);
  console.error("Add ELEVENLABS_API_KEY and SAMPLE_VOICE_ID (the ElevenLabs voice that reads the samples) to .env.local.");
  process.exit(1);
}

// The sample voice can disappear from ElevenLabs without anyone noticing (re-recording a Readli voice, or
// guest-demo cleanup, deletes the old voice), and then every new book quietly goes without a sample.
// Try it first with one word (the same permission recording needs, a handful of characters), so the
// failure says exactly what to fix.
async function speak(text) {
  return fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_MODEL_ID || DEFAULT_MODEL }),
  });
}
if (!dry) {
  const res = await speak("Hello.");
  if (!res.ok) {
    const body = await res.text();
    console.error(`${todo.length} book${todo.length === 1 ? " needs a sample" : "s need samples"}: ${todo.map((b) => b.slug).join(", ")}.`);
    console.error(
      body.includes("voice_not_found")
        ? "The SAMPLE_VOICE_ID voice no longer exists in ElevenLabs. Put the ID of the voice that reads the samples in the SAMPLE_VOICE_ID repository secret, ideally one made in ElevenLabs itself rather than through Readli, so Readli never deletes it."
        : `ElevenLabs said ${res.status} when trying the sample voice: ${body}`,
    );
    process.exit(1);
  }
  await res.arrayBuffer();
  if (check) {
    console.log(`Sample voice works. ${todo.map((b) => b.slug).join(", ")} will be recorded when this reaches main.`);
    process.exit(0);
  }
}

mkdirSync(out, { recursive: true });
let made = 0;
let chars = 0;
for (const { slug, file, text } of todo) {
  chars += text.length;
  if (dry) {
    console.log(`${slug}: ${text.length} characters`);
    continue;
  }
  const res = await speak(text);
  if (!res.ok) {
    console.error(`${slug}: ElevenLabs said ${res.status} ${await res.text()}`);
    process.exitCode = 1;
    continue;
  }
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  texts[slug] = hash(text);
  writeFileSync(textsFile, `${JSON.stringify(Object.fromEntries(Object.entries(texts).sort()), null, 2)}\n`);
  made += 1;
  console.log(`${slug}: saved (${text.length} characters)`);
}
console.log(dry ? `${chars} characters in all.` : `Made ${made} sample${made === 1 ? "" : "s"}, ${chars} characters.`);
