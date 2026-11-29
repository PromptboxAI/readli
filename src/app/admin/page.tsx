import type { Metadata } from "next";
import Link from "next/link";
import { AdultPage, Eyebrow, PreviewNote } from "@/components/invites/AdultPage";
import { buttonPrimary, buttonSecondary } from "@/components/brand/buttons";
import { requireAdmin } from "@/lib/admin/access";
import { adminOverview, filterFamilies, type AdminFamily } from "@/lib/admin/overview";
import { accountDb } from "@/lib/family/account-store";
import { serverConfig } from "@/lib/server/config";
import { fetchProviderModels } from "@/lib/voice/model-watch";
import { endTesterPlanAction, grantTesterPlanAction, removeEmptyFamilyAction } from "./actions";
import { adminDate } from "@/lib/admin/time";
import { FAILED_DAYS } from "@/lib/admin/problems";

export const metadata: Metadata = { title: "Readli admin", robots: { index: false } };
export const dynamic = "force-dynamic";

const n = (x: number) => x.toLocaleString("en-US");
const day = (iso: string) => adminDate(iso);
const SOURCE: Record<string, string> = { subscription: "Paid", gift: "Gift", donated: "Complimentary", trial: "Trial", tester: "Tester" };

function Stat({ label, value, note, noteHref }: { label: string; value: string; note?: string; noteHref?: string }) {
  return (
    <div className="rounded-3xl bg-surface p-4 ring-2 ring-ink/10">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display text-2xl font-semibold">{value}</p>
      {note &&
        (noteHref ? (
          <Link href={noteHref} className="text-sm font-semibold text-coral-deep underline underline-offset-4">
            {note}
          </Link>
        ) : (
          <p className="text-sm text-muted">{note}</p>
        ))}
    </div>
  );
}

type Params = Record<string, string | string[] | undefined>;
const param = (p: Params, key: string) => (typeof p[key] === "string" ? (p[key] as string) : "");

/** Admin home: live numbers from the database, and free Family plans for testers. */
export default async function AdminPage({ searchParams }: { searchParams: Promise<Params> }) {
  const gate = await requireAdmin("/admin");
  const params = await searchParams;
  const q = param(params, "q");
  const db = gate.preview ? null : accountDb();
  const overview = db ? await adminOverview(db) : null;
  const t = overview?.totals;
  const found = overview ? filterFamilies(overview.families, q) : [];
  // Free storytellers sent through family setup by mistake aren't testers, so they're listed apart.
  // Tester plans only: families on a paid plan, a complimentary membership, a gift or a trial live on
  // Accounts and Complimentary memberships instead (Kevin, 2026-11-03). Families with no plan stay so they can get one.
  const families = found.filter((f) => !f.storytellerFor && (!f.plan || f.plan.source === "tester"));
  const otherPlans = found.filter((f) => !f.storytellerFor && f.plan && f.plan.source !== "tester").length;
  const storytellers = found.filter((f) => f.storytellerFor);
  const ok = param(params, "ok");
  const err = param(params, "err");
  const config = serverConfig();
  const newModels = (await fetchProviderModels(config.elevenLabsKey, config.elevenLabsModel))?.filter((m) => m.isNew) ?? [];

  return (
    <AdultPage wide>
      <header className="flex flex-col gap-2">
        <Eyebrow>Admin</Eyebrow>
        <h1 className="font-display text-4xl font-semibold">Readli admin</h1>
        {!gate.preview && <p className="text-lg">Signed in as {gate.admin.email}.</p>}
        <nav className="flex flex-wrap gap-3 pt-2" aria-label="Admin pages">
          <Link href="/admin/users" className={buttonSecondary}>Accounts</Link>
          <Link href="/admin/problems" className={buttonSecondary}>Problems</Link>
          <Link href="/admin/activity" className={buttonSecondary}>Admin activity</Link>
          <Link href="/admin/finance" className={buttonSecondary}>Finances</Link>
          <Link href="/admin/growth" className={buttonSecondary}>Growth metrics</Link>
          <Link href="/admin/plans" className={buttonSecondary}>Plan settings</Link>
          <Link href="/admin/narration" className={buttonSecondary}>Narration</Link>
          <Link href="/admin/audiobooks" className={buttonSecondary}>Audiobook versions</Link>
          <Link href="/admin/complimentary" className={buttonSecondary}>Complimentary memberships</Link>
          <Link href="/admin/donations" className={buttonSecondary}>Readli Gives Back</Link>
          <Link href="/admin/invitations" className={buttonSecondary}>Family invitations</Link>
          <Link href="/admin/email" className={buttonSecondary}>Email</Link>
          <Link href="/admin/banner" className={buttonSecondary}>Top banner</Link>
          <Link href="/admin/voice-quality" className={buttonSecondary}>Voice quality</Link>
        </nav>
      </header>

      {newModels.length > 0 && (
        <p role="status" className="rounded-2xl bg-sunshine/40 px-4 py-3">
          ElevenLabs has a new reading model: {newModels.map((m) => m.name).join(", ")}.{" "}
          <Link href="/admin/voice-quality" className="font-semibold underline underline-offset-4">See details</Link>
        </p>
      )}
      {ok && <p role="status" className="rounded-2xl bg-mint/40 px-4 py-3">{ok}</p>}
      {err && <p role="alert" className="rounded-2xl bg-coral/30 px-4 py-3">{err}</p>}

      {!t ? (
        <PreviewNote>Real numbers and tester plans show here once sign-in and Supabase are connected.</PreviewNote>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Totals" data-testid="admin-overview">
            <Stat label="Families" value={n(t.families)} />
            <Stat label="Grown-ups" value={n(t.grownUps)} />
            <Stat label="Kids profiles" value={n(t.kids)} />
            <Stat
              label="Family plans"
              value={n(t.plans)}
              note={Object.entries(t.plansBySource).map(([s, c]) => `${c} ${SOURCE[s]?.toLowerCase() ?? s}`).join(", ") || undefined}
            />
            <Stat label="Family voices" value={n(t.voices)} />
            <Stat label="Narration libraries" value={n(t.libraries)} />
            <Stat label="Narration jobs" value={`${n(t.jobsActive)} running`} note={t.jobsFailed ? `${n(t.jobsFailed)} failed in ${FAILED_DAYS} days` : undefined} noteHref="/admin/problems#failed" />
            <Stat label="Voice previews, last 7 days" value={n(t.guestPreviews7d)} />
          </section>

          <section className="flex flex-col gap-4" aria-labelledby="testers-h">
            <h2 id="testers-h" className="font-display text-2xl font-semibold">Tester plans</h2>
            <p>
              Give a family a free Readli Family plan so they can try kids profiles before payments are on. The tester signs in and names
              their family first, then shows up here. Only tester plans and families with no plan are listed.{" "}
              {otherPlans > 0 && (
                <>
                  {otherPlans} {otherPlans === 1 ? "family has" : "families have"} a paid, complimentary, gift or trial plan instead; see them on{" "}
                  <Link href="/admin/users" className="underline underline-offset-4">Accounts</Link>, and cancel complimentary ones on{" "}
                  <Link href="/admin/complimentary" className="underline underline-offset-4">Complimentary memberships</Link>.
                </>
              )}
            </p>
            <form className="flex flex-wrap gap-2" role="search">
              <label htmlFor="q" className="sr-only">Find a family</label>
              <input
                id="q"
                name="q"
                defaultValue={q}
                placeholder="Family name or owner email"
                className="min-w-0 flex-1 rounded-2xl bg-surface px-4 py-3 ring-2 ring-ink/15"
              />
              <button className={buttonSecondary}>Find</button>
            </form>
            {families.length === 0 ? (
              <p className="text-muted">{q ? "No tester family matches that." : "No tester plans yet."}</p>
            ) : (
              <ul className="flex flex-col gap-3" data-testid="admin-families">
                {families.map((f) => (
                  <FamilyRow key={f.id} family={f} q={q} />
                ))}
              </ul>
            )}
          </section>

          {storytellers.length > 0 && (
            <section className="flex flex-col gap-4" aria-labelledby="storytellers-h" data-testid="admin-storyteller-families">
              <h2 id="storytellers-h" className="font-display text-2xl font-semibold">Storytellers with an empty family</h2>
              <p>
                These grown-ups read for another family on a free Readli Voice account, but were sent through family setup and named a family
                of their own. It has no kids and no plan. Removing it leaves their account, their voice and the family they read for alone.
              </p>
              <ul className="flex flex-col gap-3">
                {storytellers.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-surface p-4 ring-2 ring-ink/10">
                    <div className="min-w-0">
                      <p className="font-semibold">{f.name}</p>
                      <p className="break-all text-sm text-muted">{f.ownerEmail ?? "Owner email unknown"}</p>
                      <p className="text-sm">Storyteller for {f.storytellerFor!.join(", ")} · since {day(f.createdAt)}</p>
                    </div>
                    <RemoveEmpty family={f} q={q} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </AdultPage>
  );
}

function FamilyRow({ family: f, q }: { family: AdminFamily; q: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-surface p-4 ring-2 ring-ink/10">
      <div className="min-w-0">
        <p className="font-semibold">
          <Link href={`/admin/families/${f.id}`} className="underline underline-offset-4">
            {f.name}
          </Link>
        </p>
        <p className="break-all text-sm text-muted">{f.ownerEmail ?? "Owner email unknown"}</p>
        <p className="text-sm">
          {f.members} grown-up{f.members === 1 ? "" : "s"}, {f.kids} kid{f.kids === 1 ? "" : "s"} · since {day(f.createdAt)} ·{" "}
          {f.plan ? `${SOURCE[f.plan.source] ?? f.plan.source} plan${f.plan.endsAt ? ` until ${day(f.plan.endsAt)}` : ""}` : "No plan"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
      {f.empty && <RemoveEmpty family={f} q={q} />}
      {!f.plan ? (
        <form action={grantTesterPlanAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="householdId" value={f.id} />
          <input type="hidden" name="name" value={f.name} />
          <input type="hidden" name="q" value={q} />
          <label className="sr-only" htmlFor={`days-${f.id}`}>Plan length</label>
          <select id={`days-${f.id}`} name="days" defaultValue="30" className="rounded-2xl bg-surface px-3 py-3 ring-2 ring-ink/15">
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="none">Until I end it</option>
          </select>
          <button className={buttonPrimary}>Give Family plan</button>
        </form>
      ) : f.plan.source === "tester" ? (
        <form action={endTesterPlanAction}>
          <input type="hidden" name="entitlementId" value={f.plan.id} />
          <input type="hidden" name="name" value={f.name} />
          <input type="hidden" name="q" value={q} />
          <button className={buttonSecondary}>End tester plan</button>
        </form>
      ) : null}
      </div>
    </li>
  );
}

function RemoveEmpty({ family: f, q }: { family: AdminFamily; q: string }) {
  return (
    <form action={removeEmptyFamilyAction}>
      <input type="hidden" name="householdId" value={f.id} />
      <input type="hidden" name="q" value={q} />
      <button className={buttonSecondary} aria-label={`Remove the empty family ${f.name}`}>
        Remove empty family
      </button>
    </form>
  );
}
