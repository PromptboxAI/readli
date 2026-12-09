import { after, NextResponse } from "next/server";
import { applyBillingChange, recordCancellation, recordRevenue } from "@/lib/billing/apply";
import { billingConfig } from "@/lib/billing/config";
import { billingChange, cancellationChange, invitationBilling, referralPayment } from "@/lib/billing/events";
import { revenueRows } from "@/lib/billing/revenue";
import { verifyStripeSignature } from "@/lib/billing/stripe-signature";
import { deliverEmails } from "@/lib/email/send";
import { accountDb } from "@/lib/family/account-store";
import { invitationSecret, recordInvitationBilling } from "@/lib/invitations/server";
import { fail } from "@/lib/server/http";
import { sendCapiEvent, stripeConversion } from "@/lib/server/meta-capi";
import { SITE_URL } from "@/lib/seo/site";
import { StripeApi } from "@/lib/billing/stripe-api";
import { isSponsorshipEvent, sponsorshipChange } from "@/lib/sponsorship/events";
import { applySponsorshipChange } from "@/lib/sponsorship/server";
import { applyRewardMonths, hasBankedRewardMonths, recordReferralPayment, rewardHousehold } from "@/lib/rewards/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface StripeEvent {
  id: string;
  type: string;
  livemode: boolean;
  created?: number;
  data?: { object?: Record<string, unknown> };
}

/**
 * Stripe webhook. While payments are off it answers 404 as if it didn't exist. When on, it accepts
 * only correctly signed events whose mode matches ours, stores each event once and applies it once:
 * subscription events start, update or end the household's Readli Family plan, and paid invoices,
 * one-time payments and refunds are recorded for the admin finance report, and a trial or first
 * payment is credited to the storyteller invitation that brought the family in, and a cancel's reason is
 * saved for the growth report. A completed checkout
 * is reported to Meta (Subscribe or Purchase) once, when it was started from a browser that didn't opt
 * out. Sponsorship events (readli_kind=sponsorship, and disputes) go to their own branch and never touch a
 * household's own plan. Give a month, get a month: a referred household's first paid invoice earns the
 * friend who referred it a free month, which goes on that friend's plan straight away (or once they have
 * an active plan). A failed apply is recorded and answered with a 500, so Stripe retries it.
 */
export async function POST(req: Request) {
  const config = billingConfig();
  if (config.mode === "off" || !config.webhookSecret) return fail(404, "not_found", "Not found.");

  const payload = await req.text();
  if (!verifyStripeSignature(payload, req.headers.get("stripe-signature"), config.webhookSecret)) {
    return fail(400, "bad_signature", "Signature check failed.");
  }
  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return fail(400, "bad_payload", "Not JSON.");
  }
  if (typeof event?.id !== "string" || typeof event.type !== "string") return fail(400, "bad_payload", "Not a Stripe event.");
  if (event.livemode !== (config.mode === "live")) return fail(400, "wrong_mode", "Event mode doesn't match payments mode.");

  const db = accountDb();
  if (!db) return fail(503, "no_database", "Payments storage isn't configured.");
  const { error } = await db
    .from("payment_events")
    .upsert(
      { provider: "stripe", event_ref: event.id, type: event.type, livemode: event.livemode, payload: event },
      { onConflict: "provider,event_ref", ignoreDuplicates: true },
    );
  // A 5xx makes Stripe retry, which is what we want if storage hiccups.
  if (error) return fail(500, "store_failed", "Couldn't record the event.");
  const { data: stored } = await db.from("payment_events").select("id, processed_at").eq("provider", "stripe").eq("event_ref", event.id).maybeSingle();
  if (!stored) return fail(500, "store_failed", "Couldn't record the event.");
  if (stored.processed_at) return NextResponse.json({ received: true, duplicate: true });

  let earnedFor: string | null = null;
  try {
    if (isSponsorshipEvent(event) || event.type === "charge.dispute.created") {
      const secret = invitationSecret();
      if (!secret) throw new Error("sponsorship events need the invitation secret");
      await applySponsorshipChange({ db, stripe: new StripeApi(config), secret, base: SITE_URL, livemode: event.livemode, sendNow: (ids) => deliverEmails(db, ids) }, sponsorshipChange(event));
    } else {
      await applyBillingChange(db, billingChange(event), event.livemode);
    }
    await recordRevenue(db, revenueRows(event));
    // Counted once per invoice, so a retried event never counts a payment twice.
    const paid = referralPayment(event);
    const grant = paid ? await recordReferralPayment(db, paid.householdId, paid.invoiceRef) : null;
    if (grant) earnedFor = await rewardHousehold(db, grant);
  } catch (err) {
    await db.from("payment_events").update({ error: String(err instanceof Error ? err.message : err).slice(0, 500) }).eq("id", stored.id);
    return fail(500, "apply_failed", "Couldn't apply the event.");
  }
  // The invite funnel is reporting only: a failure here never makes Stripe retry a plan change.
  const funnel = invitationBilling(event);
  if (funnel) await recordInvitationBilling(db, funnel).catch(() => undefined);
  // So are cancel reasons, for the admin growth report.
  await recordCancellation(db, cancellationChange(event), event.livemode).catch((err) => console.error("cancellation not recorded", err));
  // Free months go on the friend's plan now, or wait for the next time their plan changes. Never makes Stripe retry.
  await addRewardMonths(db, config, event, earnedFor).catch((err) => console.error("reward month not added", err));
  await db.from("payment_events").update({ processed_at: new Date().toISOString(), error: null }).eq("id", stored.id);
  // Only the first successful processing gets here, so Meta hears each checkout once.
  const conversion = stripeConversion(event);
  if (conversion) after(() => sendCapiEvent(conversion));
  return NextResponse.json({ received: true, duplicate: false });
}

/** Adds earned free months to a plan: the referrer who just earned one, or a household whose plan is active and has months waiting. */
async function addRewardMonths(
  db: NonNullable<ReturnType<typeof accountDb>>,
  config: ReturnType<typeof billingConfig>,
  event: StripeEvent,
  earnedFor: string | null,
): Promise<void> {
  const change = isSponsorshipEvent(event) ? null : billingChange(event);
  const households = new Set<string>();
  if (earnedFor) households.add(earnedFor);
  if (change?.kind === "subscription" && change.status === "active" && (await hasBankedRewardMonths(db, change.householdId))) households.add(change.householdId);
  if (!households.size) return;
  const stripe = new StripeApi(config);
  for (const householdId of households) await applyRewardMonths(db, stripe, householdId);
}
