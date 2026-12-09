import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { after, NextResponse } from "next/server";
import { checkoutRequest, checkoutReturn, deferredStart } from "@/lib/billing/checkout";
import { IN_APP_PURCHASE_MESSAGE, fromAndroidApp } from "@/lib/android/in-app";
import { billingConfig, customerForMode } from "@/lib/billing/config";
import { StripeApi, StripeError } from "@/lib/billing/stripe-api";
import { slotItemFor } from "@/lib/billing/catalog";
import { effectivePlan } from "@/lib/billing/price-settings";
import { accountDb } from "@/lib/family/account-store";
import { jsonBody, withFamily } from "@/lib/family/http";
import { activeEntitlement } from "@/lib/family/permissions";
import { guardianHousehold, isPlanOwner } from "@/lib/family/service";
import { requireFullSignIn } from "@/lib/family/session";
import { carriedInvitationToken, invitationContext } from "@/lib/invitations/context";
import { landingFor, track } from "@/lib/invitations/server";
import { fail } from "@/lib/server/http";
import { rewardsVisible } from "@/lib/rewards/rewards";
import { attributeReferral, friendFreeMonth, REFERRAL_COOKIE } from "@/lib/rewards/server";
import { referralTrialEnd } from "@/lib/billing/checkout";
import { attributionFrom, attributionMetadata, eventIdFrom, sendCapiEvent } from "@/lib/server/meta-capi";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Starts a Stripe Checkout for Readli Family ({ item: "family_monthly" | "family_annual", extraSlots })
 * or a credit pack ({ item: "credit_pack:<id>" }) and returns its URL. A Family checkout may name the
 * storyteller invitation (invitationId) that brought the household in, and from: "signup" (or "start",
 * the new-signup welcome) to come back to setup instead of Plan and billing. With that invitation, returnPath "/v/<token>/connect" comes back
 * to the storyteller's guided steps instead. Answers 404 while payments are off. Plans and credits are
 * granted from the webhook, never from here. Unless the browser opted out, Meta hears InitiateCheckout
 * (sharing metaEventId with the pixel), and the browser's ad details ride in the session's metadata so
 * the webhook can report the purchase. Give a month, get a month: a new family that came in through a
 * friend's referral link gets its first month free (Stripe starts charging a month later).
 */
/** The invitation id from the request, only when that invitation was accepted into this household. */
async function acceptedInvitation(db: SupabaseClient, householdId: string, id: unknown): Promise<string | null> {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db.from("voice_invitations").select("id").eq("id", id).eq("household_id", householdId).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/**
 * The invitation this browser carried in from a storyteller's invitation page, while it's still open: a new
 * signup goes through the welcome and checks out before the storyteller is connected (setup connects them once
 * the plan is on), so the payment is still credited to the invitation that brought the family in.
 */
async function carriedOpenInvitation(): Promise<string | null> {
  const token = await carriedInvitationToken();
  const ctx = token ? invitationContext() : null;
  const landing = token && ctx ? await landingFor(ctx.db, ctx.secret, token).catch(() => null) : null;
  return landing && (landing.status === "pending" || landing.status === "opened") ? landing.id : null;
}

/**
 * Links this family to the friend whose referral link the grown-up came in through (first link wins),
 * then says whether it gets its first month free. Never stops a checkout: a failure just means no free month.
 */
async function referralFreeMonth(db: SupabaseClient, householdId: string, userId: string): Promise<boolean> {
  if (!rewardsVisible()) return false;
  try {
    const code = (await cookies()).get(REFERRAL_COOKIE)?.value;
    if (code) await attributeReferral(db, code, userId);
    return await friendFreeMonth(db, householdId);
  } catch (err) {
    console.error("referral free month check failed", err);
    return false;
  }
}

export async function POST(req: Request) {
  if (fromAndroidApp(req)) return fail(403, "in_app_purchase", IN_APP_PURCHASE_MESSAGE);
  const config = billingConfig();
  if (config.mode === "off") return fail(404, "not_found", "Not found.");
  const body = await jsonBody(req);
  return withFamily(async ({ store, actor, session }) => {
    const householdId = await guardianHousehold(store, actor);
    if (!householdId || actor.kind !== "adult") return fail(403, "not_guardian", "Only a parent or guardian can buy Readli Family or credits.");
    await requireFullSignIn(session);
    const db = accountDb();
    if (!db || !session.account) return fail(503, "no_account", "Sign in with a Readli account to check out.");

    const state = await store.read();
    if (!isPlanOwner(state, actor.adultId, householdId)) return fail(403, "not_owner", "Only the parent who manages your family's plan can buy Readli Family or credits.");
    const plan = await effectivePlan(db, store.plan);
    const request = checkoutRequest(plan, activeEntitlement(state, householdId), String(body.item ?? ""), body.extraSlots);
    if (!request.ok) return fail(request.status, request.code, request.message);

    const { data: saved } = await db.from("billing_customers").select("customer_ref, livemode").eq("household_id", householdId).maybeSingle();
    const customerRef = customerForMode(saved, config.mode);
    const origin = new URL(req.url).origin;
    const invitationId = request.mode === "subscription" ? ((await acceptedInvitation(db, householdId, body.invitationId)) ?? (await carriedOpenInvitation())) : null;
    const metadata = {
      household_id: householdId,
      adult_id: actor.adultId,
      item: request.mode === "subscription" ? request.plan.id : request.pack.id,
      // The credits paid for, so a later admin change to the packs can't change what this purchase grants.
      ...(request.mode === "payment" ? { credits: String(request.pack.credits ?? 0) } : {}),
      // The storyteller invitation that brought this family in, so the webhook credits its payment.
      ...(invitationId ? { invitation_id: invitationId } : {}),
    };
    const deferred = request.mode === "subscription" ? deferredStart(request.startsAfter) : {};
    const friendMonth = request.mode === "subscription" && !deferred.metadata ? await referralFreeMonth(db, householdId, session.account.id) : false;
    const freeMonth = friendMonth ? referralTrialEnd() : null;
    const fromSignup = request.mode === "subscription" && body.from === "signup";
    const fromStart = request.mode === "subscription" && body.from === "start";
    const fromTry = fromSignup && body.fromTry === true ? { cleanUp: body.cleanUp === true } : null;
    const back = checkoutReturn(origin, { fromSignup, fromStart, fromTry, invitationId, returnPath: body.returnPath });
    const attribution = attributionFrom(req);
    const stripe = new StripeApi(config);
    try {
      const lineItems =
        request.mode === "subscription"
          ? [
              { price: await stripe.priceFor(request.plan), quantity: 1 },
              ...(request.extraSlots ? [{ price: await stripe.priceFor(slotItemFor(plan, request.plan.interval === "year" ? "year" : "month")), quantity: request.extraSlots }] : []),
            ]
          : [{ price: await stripe.priceFor(request.pack), quantity: 1 }];
      const checkout = await stripe.createCheckoutSession({
        mode: request.mode,
        line_items: lineItems,
        client_reference_id: householdId,
        customer: customerRef,
        customer_email: customerRef ? undefined : (session.account.email ?? undefined),
        metadata: { ...metadata, ...attributionMetadata(attribution) },
        ...(request.mode === "subscription"
          ? {
              subscription_data: {
                metadata: { ...metadata, ...deferred.metadata, ...(freeMonth ? { referral_free_month: "1" } : {}) },
                trial_end: freeMonth ?? deferred.trial_end,
              },
            }
          : { payment_intent_data: { metadata } }),
        success_url: back.success,
        cancel_url: back.cancel,
      });
      if (invitationId) await track(db, "invite_checkout_started", { invitation_id: invitationId, household_id: householdId, item: metadata.item }, actor.adultId);
      if (attribution) {
        const cents =
          request.mode === "subscription"
            ? request.plan.amountCents + (request.extraSlots ? slotItemFor(plan, request.plan.interval === "year" ? "year" : "month").amountCents * request.extraSlots : 0)
            : request.pack.amountCents;
        const email = session.account.email;
        after(() =>
          sendCapiEvent({
            name: "InitiateCheckout",
            eventId: eventIdFrom(body.metaEventId) ?? `checkout_${checkout.id}`,
            attribution,
            email,
            externalId: actor.adultId,
            customData: { value: cents / 100, currency: "USD", content_name: metadata.item },
          }),
        );
      }
      return NextResponse.json({ url: checkout.url });
    } catch (err) {
      if (err instanceof StripeError) return fail(502, "stripe_error", "Checkout couldn't start. Please try again.");
      throw err;
    }
  });
}
