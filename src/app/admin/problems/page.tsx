import type { Metadata } from "next";
import Link from "next/link";
import { buttonSmall } from "@/components/brand/buttons";
import { AdultPage, Eyebrow, PreviewNote } from "@/components/invites/AdultPage";
import { requireAdmin } from "@/lib/admin/access";
import { FAILED_DAYS, supportProblems, type ProblemJob } from "@/lib/admin/problems";
import { adminDateTime } from "@/lib/admin/time";
import { accountDb } from "@/lib/family/account-store";
import { prepareFreeAction, resumePreparationAction, stopPreparationAction } from "../families/[id]/actions";

export const metadata: Metadata = { title: "Problems | Readli admin", robots: { index: false } };
export const dynamic = "force-dynamic";
// Resume keeps a narration worker going after the response.
export const maxDuration = 300;

const familyHref = (j: { householdId: string; bookSlug?: string }) => `/admin/families/${j.householdId}${j.bookSlug ? `#book-${j.bookSlug}` : ""}`;

/** What's going wrong across every family right now, each linked to where support fixes it (Kevin, 2026-11-08). */
export default async function ProblemsPage() {
  const gate = await requireAdmin("/admin/problems");
  const db = gate.preview ? null : accountDb();
  const p = db ? await supportProblems(db) : null;
  return (
    <AdultPage wide>
      <header className="flex flex-col gap-2">
        <Eyebrow>
          <Link href="/admin" className="underline underline-offset-4">
            Admin
          </Link>
        </Eyebrow>
        <h1 className="font-display text-4xl font-semibold">Problems</h1>
        <p className="text-lg">Things going wrong for families right now. Open a family to see the whole picture and fix it there.</p>
      </header>
      {!p ? (
        <PreviewNote>The problems queue needs sign-in and Supabase connected.</PreviewNote>
      ) : (
        <>
          <section className="flex flex-col gap-2" aria-labelledby="stuck-h">
            <h2 id="stuck-h" className="font-display text-2xl font-semibold">
              Stuck preparations ({p.stuck.length})
            </h2>
            <p className="text-sm">Still going, but nothing stored for 15 minutes. A worker usually picks them up when the family opens the book. Resume starts one now.</p>
            {p.stuck.length === 0 ? <p className="text-muted">None.</p> : <Jobs jobs={p.stuck} running />}
          </section>

          <section id="failed" className="flex scroll-mt-6 flex-col gap-2" aria-labelledby="failed-h">
            <h2 id="failed-h" className="font-display text-2xl font-semibold">
              Failed preparations, last {FAILED_DAYS} days ({p.failed.length})
            </h2>
            <p className="text-sm">
              Unused credits went back on their own. Retry prepares what&apos;s still missing from that book or chapter again, at Readli&apos;s cost, and takes you to the
              family page to watch it. To refund what was used, open the family.
            </p>
            {p.failed.length === 0 ? <p className="text-muted">None.</p> : <Jobs jobs={p.failed} />}
          </section>

          <section className="flex flex-col gap-2" aria-labelledby="other-h">
            <h2 id="other-h" className="font-display text-2xl font-semibold">
              Elsewhere
            </h2>
            <ul className="flex flex-col gap-2 text-sm">
              <li>
                {p.failedEmails ? `${p.failedEmails} ${p.failedEmails === 1 ? "email" : "emails"} failed in the last 7 days. ` : "No failed emails in the last 7 days. "}
                <Link href="/admin/email" className="underline underline-offset-4">
                  Email
                </Link>{" "}
                lists them with Retry.
              </li>
              <li>
                <Link href="/admin/users?show=unconfirmed" className="underline underline-offset-4">
                  Accounts with an unconfirmed email
                </Link>{" "}
                can be sent a sign-in email or confirmed from their account page.
              </li>
              {p.lockedDevices.map((d, i) => (
                <li key={`${d.householdId}-${i}`}>
                  Kids PIN locked on &ldquo;{d.label}&rdquo; in{" "}
                  <Link href={`/admin/families/${d.householdId}#devices`} className="underline underline-offset-4">
                    {d.family}
                  </Link>{" "}
                  until {adminDateTime(d.until)}.
                </li>
              ))}
              {p.paymentErrors.map((e, i) => (
                <li key={`${e.at}-${i}`} className="text-coral-deep">
                  Stripe event {e.type} failed to process {adminDateTime(e.at)}: {e.error}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </AdultPage>
  );
}

function Jobs({ jobs, running = false }: { jobs: ProblemJob[]; running?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-[var(--radius-panel)] bg-surface ring-2 ring-ink/10">
      <table className="w-full min-w-[1000px] text-left text-sm" data-testid={running ? "problems-stuck" : "problems-failed"}>
        <thead>
          <tr className="border-b-2 border-ink/10 text-xs font-bold uppercase tracking-[0.06em] text-muted">
            <th className="px-3 py-3">Family</th>
            <th className="px-3 py-3">Book and voice</th>
            <th className="px-3 py-3">Started by</th>
            <th className="px-3 py-3">Started</th>
            <th className="px-3 py-3">Sentences</th>
            <th className="px-3 py-3">{running ? "Last stored" : "Why"}</th>
            <th className="px-3 py-3">
              <span className="sr-only">Fix</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((j) => (
            <tr key={j.id} className="border-b border-ink/10 align-top last:border-b-0">
              <td className="px-3 py-2">
                <Link href={familyHref(j)} className="font-semibold underline underline-offset-4">
                  {j.family}
                </Link>
              </td>
              <td className="px-3 py-2">
                {j.book}
                {j.chapter !== null && <span className="text-muted">, chapter {j.chapter}</span>}
                <span className="block text-xs">Voice: {j.voice}</span>
                {j.free && <span className="block text-xs text-muted">Readli paid</span>}
                {j.refunded && <span className="block text-xs font-semibold">Refunded</span>}
              </td>
              <td className="px-3 py-2">
                {j.requestedById && j.requestedBy !== "A removed account" ? (
                  <Link href={`/admin/accounts/${j.requestedById}`} className="break-all underline underline-offset-4">
                    {j.requestedBy ?? "An account"}
                  </Link>
                ) : (
                  <span className="text-muted">{j.requestedBy ?? "Not recorded"}</span>
                )}
              </td>
              <td className="whitespace-nowrap px-3 py-2">
                {adminDateTime(j.createdAt)}
                {j.finishedAt && <span className="block text-xs text-muted">Stopped {adminDateTime(j.finishedAt)}</span>}
              </td>
              <td className="px-3 py-2">
                {j.ready} / {j.sentences}
              </td>
              <td className="px-3 py-2">
                {running ? (
                  j.lastStoredAt ? adminDateTime(j.lastStoredAt) : "Nothing yet"
                ) : (
                  <>
                    {j.error ? <span className="break-words">{j.error}</span> : <span className="text-muted">Not recorded</span>}
                    {j.failedSentences > 0 && (
                      <span className="block text-xs text-muted">
                        {j.failedSentences} {j.failedSentences === 1 ? "sentence" : "sentences"} failed
                      </span>
                    )}
                  </>
                )}
              </td>
              <td className="px-3 py-2">
                {running && (
                  <span className="flex justify-end gap-2">
                    {(["resume", "stop"] as const).map((kind) => (
                      <form key={kind} action={kind === "resume" ? resumePreparationAction : stopPreparationAction}>
                        <input type="hidden" name="householdId" value={j.householdId} />
                        <input type="hidden" name="book" value={j.bookSlug} />
                        <input type="hidden" name="jobId" value={j.id} />
                        <button className={buttonSmall}>{kind === "resume" ? "Resume" : "Stop"}</button>
                      </form>
                    ))}
                  </span>
                )}
                {!running && j.voiceId && j.bookSlug && (
                  <form action={prepareFreeAction} className="flex justify-end">
                    <input type="hidden" name="householdId" value={j.householdId} />
                    <input type="hidden" name="voiceId" value={j.voiceId} />
                    <input type="hidden" name="book" value={j.bookSlug} />
                    <input type="hidden" name="chapter" value={j.chapter ?? ""} />
                    <button className={buttonSmall}>Retry</button>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
