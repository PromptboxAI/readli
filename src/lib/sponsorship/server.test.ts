import { describe, expect, it } from "vitest";
import type { StripeApi } from "@/lib/billing/stripe-api";
import { fakeEmailDb } from "@/lib/email/fake-db.test-util";
import { ProviderRefCipher } from "@/lib/server/provider-ref";
import { giveRequest } from "./rules";
import { applySponsorshipChange, askForCredits, cancelGift, changeDelivery, offerPlace, rebalanceCredits, refundGift, removeFamily, resendFromCard, resendInvitation, runSponsorships, startGift, undoRemoval, type SponsorshipContext } from "./server";

const SECRET = "test-secret-for-sponsorships-0123456789";
const BOUGHT = new Date("2026-11-28T15:00:00.000Z");

type Row = Record<string, unknown>;
type Call = [string, ...unknown[]];

function fakeStripe() {
  const calls: Call[] = [];
  const api = {
    priceFor: async (item: { lookupKey: string }) => (calls.push(["price", item.lookupKey]), `price_${item.lookupKey}`),
    createCheckoutSession: async (p: Row) => (calls.push(["checkout", p]), { id: "cs_1", url: "https://checkout.stripe.test/cs_1" }),
    invoicePayment: async (id: string) => (calls.push(["invoice", id]), "pi_from_invoice"),
    getPaymentIntent: async (id: string) => (calls.push(["pi", id]), { id, payment_method: "pm_1", customer: "cus_1" }),
    createSubscription: async (p: Row, key: string) => (calls.push(["subscribe", p, key]), { id: "sub_1", status: "trialing" }),
    updateSubscription: async (id: string, p: Row) => (calls.push(["update", id, p]), { id, status: "trialing" }),
    getSubscription: async (id: string) => (calls.push(["subscription", id]), { id, status: "active", latest_invoice: "in_2" }),
    cancelSubscription: async (id: string) => (calls.push(["cancel", id]), { id, status: "canceled" }),
    refundPayment: async (pi: string, _m: Row, key: string) => (calls.push(["refund", pi, key]), { id: "re_1", status: "succeeded" }),
  };
  return { stripe: api as unknown as StripeApi, calls };
}

function setup(now = BOUGHT) {
  const synced: string[] = [];
  const { db, tables } = fakeEmailDb({}, {}, (name, args) => {
    if (name === "sync_sponsorship") synced.push(args.p_sponsorship as string);
    return null;
  });
  const { stripe, calls } = fakeStripe();
  const clock = { now };
  const ctx: SponsorshipContext = { db, stripe, secret: SECRET, base: "https://readli.test", livemode: false, now: () => clock.now };
  return { ctx, tables, calls, synced, clock };
}

const give = (over: Row = {}) =>
  giveRequest(
    {
      plan: "monthly",
      deliverOn: "2026-12-25",
      timeZone: "America/New_York",
      giverName: "Grandma Ruth",
      recipients: [
        { name: "Michael and Sarah", email: "m@example.com", shareVoice: true },
        { name: "Anna and Joe", email: "a@example.com", shareVoice: false },
      ],
      voiceConsent: true,
      ...over,
    },
    BOUGHT,
  );

async function paidGift(over: Row = {}) {
  const env = setup();
  const { sponsorshipId } = await startGift(env.ctx, { id: "ruth", email: "ruth@example.com" }, give(over));
  await applySponsorshipChange(env.ctx, { kind: "paid", sponsorshipId, customerRef: "cus_1", paymentRef: "pi_1" });
  const sp = () => env.tables.sponsorships!.find((r) => r.id === sponsorshipId)!;
  return { ...env, id: sponsorshipId, sp };
}

describe("buying a gift", () => {
  it("monthly: a Checkout subscription that charges the first month now and renews a month after delivery", async () => {
    const { ctx, tables, calls } = setup();
    await startGift(ctx, { id: "ruth", email: "ruth@example.com" }, give());
    const checkout = calls.find((c) => c[0] === "checkout")![1] as Row;
    expect(checkout.mode).toBe("subscription");
    expect(checkout.line_items).toEqual([
      { price: "price_readli_sponsored_family_monthly_1999", quantity: 1 },
      { price: "price_readli_sponsored_family_first_month_1999", quantity: 1 },
    ]);
    expect(checkout.subscription_data).toMatchObject({ trial_end: Date.parse("2027-01-25T12:00:00.000Z") / 1000, metadata: { readli_kind: "sponsorship" } });
    expect(checkout.payment_intent_data).toBeUndefined();
    expect(checkout.customer_creation).toBeUndefined();
    // Managed Payments rejects custom_text.
    expect(checkout.custom_text).toBeUndefined();
    expect(calls).toContainEqual(["price", "readli_sponsored_family_first_month_1999"]);
    expect(tables.sponsorships![0]).toMatchObject({ status: "awaiting_payment", plan: "monthly", price_cents: 1999, deliver_at: "2026-12-25T12:00:00.000Z" });
    expect(tables.sponsorship_seats!.map((s) => [s.seat, s.share_voice, s.credit_share])).toEqual([
      [1, true, 20],
      [2, false, 20],
    ]);
    expect(tables.consent_receipts![0]).toMatchObject({ user_id: "ruth", purpose: "sponsored_voice_share" });
    // Addresses are kept encrypted, never in the clear.
    expect(JSON.stringify(tables.sponsorship_invitations)).not.toContain("m@example.com");
  });

  it("one family gets all 40 credits", async () => {
    const { ctx, tables } = setup();
    await startGift(ctx, { id: "ruth", email: "ruth@example.com" }, give({ recipients: [{ name: "Michael and Sarah", email: "m@example.com", shareVoice: true }] }));
    expect(tables.sponsorship_seats!.map((s) => [s.seat, s.credit_share])).toEqual([[1, 40]]);
  });

  it("the year saves no card, so it can't renew", async () => {
    const { ctx, calls } = setup();
    await startGift(ctx, { id: "ruth", email: null }, give({ plan: "annual" }));
    const checkout = calls.find((c) => c[0] === "checkout")![1] as { payment_intent_data: Row; custom_text?: unknown };
    expect(checkout.payment_intent_data.setup_future_usage).toBeUndefined();
    expect(checkout.custom_text).toBeUndefined();
  });

  it("holiday offer: a whole year bought by December 21 gives each family a 3rd storyteller; monthly doesn't", async () => {
    const annual = setup(new Date("2026-12-10T15:00:00.000Z"));
    await startGift(annual.ctx, { id: "ruth", email: "ruth@example.com" }, give({ plan: "annual" }));
    expect(annual.tables.sponsorships![0]!.bonus_narrator_slots).toBe(1);

    const monthly = setup(new Date("2026-12-10T15:00:00.000Z"));
    await startGift(monthly.ctx, { id: "ruth", email: "ruth@example.com" }, give());
    expect(monthly.tables.sponsorships![0]!.bonus_narrator_slots).toBeUndefined();

    const late = setup(new Date("2026-12-22T15:00:00.000Z"));
    await startGift(late.ctx, { id: "ruth", email: "ruth@example.com" }, give({ plan: "annual" }));
    expect(late.tables.sponsorships![0]!.bonus_narrator_slots).toBeUndefined();
  });

  it("monthly: once paid, waits for delivery with its first charge a month after it", async () => {
    const { sp, calls } = await paidGift();
    expect(sp()).toMatchObject({ status: "scheduled", provider_payment_ref: "pi_1", provider_subscription_ref: "sub_1" });
    expect(sp().delivered_at).toBeUndefined();
    const [, params, key] = calls.find((c) => c[0] === "subscribe")!;
    expect(params).toMatchObject({ customer: "cus_1", default_payment_method: "pm_1", trial_end: Date.parse("2027-01-25T12:00:00.000Z") / 1000, metadata: { readli_kind: "sponsorship" } });
    expect(key).toBe(`sponsorship-renewals-${sp().id}`);
  });

  it("monthly paid through its checkout keeps that subscription and finds the payment on its invoice", async () => {
    const { ctx, tables, calls } = setup();
    const { sponsorshipId } = await startGift(ctx, { id: "ruth", email: "ruth@example.com" }, give());
    await applySponsorshipChange(ctx, { kind: "paid", sponsorshipId, customerRef: "cus_1", paymentRef: null, subscriptionRef: "sub_cs", invoiceRef: "in_1" });
    expect(tables.sponsorships![0]).toMatchObject({ status: "scheduled", provider_payment_ref: "pi_from_invoice", provider_subscription_ref: "sub_cs" });
    expect(calls).toContainEqual(["invoice", "in_1"]);
    expect(calls.some((c) => c[0] === "subscribe")).toBe(false);
    // The checkout's own first invoice arrives as paid, but delivery decides the paid month.
    await applySponsorshipChange(ctx, { kind: "renewed", sponsorshipId, paidThrough: "2027-01-25T12:00:00.000Z" });
    expect(tables.sponsorships![0]!.paid_through).toBeUndefined();
  });

  it("a repeated payment event changes nothing", async () => {
    const { ctx, id, calls } = await paidGift();
    await applySponsorshipChange(ctx, { kind: "paid", sponsorshipId: id, customerRef: "cus_1", paymentRef: "pi_1" });
    expect(calls.filter((c) => c[0] === "subscribe")).toHaveLength(1);
  });
});

describe("delivery", () => {
  it("nothing goes out before the day, then access starts and invitations are sent", async () => {
    const { ctx, sp, tables, clock } = await paidGift();
    expect((await runSponsorships(ctx)).delivered).toBe(0);
    expect(tables.email_outbox ?? []).toHaveLength(0);

    clock.now = new Date("2026-12-25T12:02:00.000Z");
    expect((await runSponsorships(ctx)).delivered).toBe(1);
    expect(sp()).toMatchObject({ status: "active", starts_at: "2026-12-25T12:00:00.000Z", paid_through: "2027-01-25T12:00:00.000Z" });
    const sent = tables.email_outbox!.map((e) => e.email_id).sort();
    expect(sent).toEqual(["S1", "S1", "S2"]);
    expect(tables.email_outbox!.find((e) => e.email_id === "S1")!.subject).toBe("Grandma Ruth gave your family Readli");
    expect((await runSponsorships(ctx)).delivered).toBe(0);
  });

  it("a gift sent right away arrives as soon as it's paid", async () => {
    const { sp } = await paidGift({ deliverOn: "now" });
    expect(sp()).toMatchObject({ status: "active", starts_at: BOUGHT.toISOString(), paid_through: "2026-12-28T15:00:00.000Z" });
  });

  it("sends the families' invitations straight away instead of waiting for the hourly email run", async () => {
    const env = setup();
    const sent: string[][] = [];
    env.ctx.sendNow = async (ids) => sent.push(ids);
    const { sponsorshipId } = await startGift(env.ctx, { id: "ruth", email: "ruth@example.com" }, give({ deliverOn: "now" }));
    await applySponsorshipChange(env.ctx, { kind: "paid", sponsorshipId, customerRef: "cus_1", paymentRef: "pi_1" });
    const invites = env.tables.email_outbox!.filter((e) => e.email_id === "S1").map((e) => e.id);
    expect(sent.flat().sort()).toEqual(invites.sort());
  });

  it("moving the day before delivery moves the first renewal too", async () => {
    const { ctx, id, calls } = await paidGift();
    await changeDelivery(ctx, "ruth", id, "2026-12-24", "America/New_York");
    expect(calls.find((c) => c[0] === "update")).toEqual(["update", "sub_1", { trial_end: Date.parse("2027-01-24T12:00:00.000Z") / 1000, proration_behavior: "none" }]);
  });
});

describe("canceling", () => {
  it("before delivery: full refund, the waiting subscription is canceled, no invitation goes out", async () => {
    const { ctx, id, sp, calls, tables, clock } = await paidGift();
    const outcome = await cancelGift(ctx, "ruth", id);
    expect(outcome.kind).toBe("refund_before_delivery");
    expect(calls).toContainEqual(["cancel", "sub_1"]);
    expect(calls).toContainEqual(["refund", "pi_1", `sponsorship-refund-${id}`]);
    expect(sp()).toMatchObject({ status: "refunded", refund_state: "pending" });
    expect(tables.sponsorship_seats!.every((s) => s.status === "canceled")).toBe(true);
    clock.now = new Date("2026-12-26T00:00:00.000Z");
    expect((await runSponsorships(ctx)).delivered).toBe(0);
    expect(tables.email_outbox ?? []).toHaveLength(0);
  });

  it("only the sponsor can cancel", async () => {
    const { ctx, id } = await paidGift();
    await expect(cancelGift(ctx, "someone-else", id)).rejects.toMatchObject({ status: 404 });
  });

  it("monthly after delivery: renewals stop and the paid month runs out", async () => {
    const { ctx, id, sp, calls, clock } = await paidGift();
    clock.now = new Date("2026-12-25T13:00:00.000Z");
    await runSponsorships(ctx);
    const outcome = await cancelGift(ctx, "ruth", id);
    expect(outcome.kind).toBe("stop_renewal");
    expect(calls.find((c) => c[0] === "update")).toEqual(["update", "sub_1", { cancel_at_period_end: true }]);
    expect(sp()).toMatchObject({ status: "canceling", ends_at: "2027-01-25T12:00:00.000Z" });
  });
});

describe("refunds after delivery", () => {
  async function joined(over: Row = {}) {
    const env = await paidGift(over);
    env.clock.now = new Date("2026-12-25T13:00:00.000Z");
    await runSponsorships(env.ctx);
    Object.assign(env.tables.sponsorship_seats!.find((s) => s.seat === 1)!, { status: "active", household_id: "home-m" });
    env.tables.household_members = [{ household_id: "home-m", user_id: "sarah", role: "guardian", removed_at: null }];
    return env;
  }

  it("monthly: refunds the month just paid, ends the gift now and tells the family that joined", async () => {
    const { ctx, id, sp, calls, tables, synced, clock } = await joined();
    clock.now = new Date("2027-02-03T10:00:00.000Z");
    await applySponsorshipChange(ctx, { kind: "renewed", sponsorshipId: id, paidThrough: "2027-02-25T12:00:00.000Z" });
    const before = tables.email_outbox!.length;
    expect(await refundGift(ctx, "ruth", id)).toEqual({ cents: 1999 });
    expect(calls).toContainEqual(["invoice", "in_2"]);
    expect(calls).toContainEqual(["refund", "pi_from_invoice", `sponsorship-refund-${id}-pi_from_invoice`]);
    expect(calls).toContainEqual(["cancel", "sub_1"]);
    expect(sp()).toMatchObject({ status: "refunded", refund_state: "refunded", ends_at: "2027-02-03T10:00:00.000Z" });
    expect(synced).toContain(id);
    const added = tables.email_outbox!.slice(before);
    expect(added.map((e) => [e.email_id, e.recipient_user_id])).toEqual([["S8", "sarah"]]);
    // The family that never joined can't join a gift that ended.
    expect(tables.sponsorship_seats!.find((s) => s.seat === 2)!.status).toBe("canceled");
    await expect(refundGift(ctx, "ruth", id)).rejects.toMatchObject({ status: 409 });
  });

  it("the year: a full refund for 30 days after it arrives, then support", async () => {
    const early = await joined({ plan: "annual" });
    early.clock.now = new Date("2027-01-20T10:00:00.000Z");
    expect(await refundGift(early.ctx, "ruth", early.id)).toEqual({ cents: 17999 });
    expect(early.calls).toContainEqual(["refund", "pi_1", `sponsorship-refund-${early.id}-pi_1`]);
    expect(early.sp().status).toBe("refunded");

    const late = await joined({ plan: "annual" });
    late.clock.now = new Date("2027-01-25T13:00:00.000Z");
    await expect(refundGift(late.ctx, "ruth", late.id)).rejects.toMatchObject({ status: 409, code: "not_refundable" });
    expect(late.calls.some((c) => c[0] === "refund")).toBe(false);
    expect(late.sp().status).toBe("active");
  });

  it("only the sponsor can ask", async () => {
    const { ctx, id } = await joined();
    await expect(refundGift(ctx, "sarah", id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("renewals", () => {
  it("a failed card keeps families listening and emails only the sponsor", async () => {
    const { ctx, id, sp, tables, clock } = await paidGift();
    clock.now = new Date("2026-12-25T13:00:00.000Z");
    await runSponsorships(ctx);
    const before = tables.email_outbox!.length;
    clock.now = new Date("2027-01-25T13:00:00.000Z");
    await applySponsorshipChange(ctx, { kind: "renewal_failed", sponsorshipId: id });
    expect(sp().status).toBe("past_due");
    const added = tables.email_outbox!.slice(before);
    expect(added.map((e) => [e.email_id, e.recipient_user_id])).toEqual([["S3", "ruth"]]);
    await applySponsorshipChange(ctx, { kind: "renewed", sponsorshipId: id, paidThrough: "2027-02-25T12:00:00.000Z" });
    expect(sp()).toMatchObject({ status: "active", paid_through: "2027-02-25T12:00:00.000Z" });
  });

  it("when retries run out the gift ends for both families", async () => {
    const { ctx, id, sp, synced, clock } = await paidGift();
    clock.now = new Date("2026-12-25T13:00:00.000Z");
    await runSponsorships(ctx);
    await applySponsorshipChange(ctx, { kind: "subscription", sponsorshipId: id, subscriptionRef: "sub_1", state: "ended", paidThrough: null, endsAt: "2027-02-08T00:00:00.000Z" });
    expect(sp()).toMatchObject({ status: "ended", ends_at: "2027-02-08T00:00:00.000Z" });
    expect(synced).toContain(id);
  });

  it("a dispute ends coverage at once", async () => {
    const { ctx, sp, clock } = await paidGift();
    clock.now = new Date("2026-12-25T13:00:00.000Z");
    await runSponsorships(ctx);
    await applySponsorshipChange(ctx, { kind: "disputed", paymentRef: "pi_1" });
    expect(sp()).toMatchObject({ status: "ended", ends_at: "2026-12-25T13:00:00.000Z" });
  });

  it("ignores events for a gift this database doesn't know", async () => {
    const { ctx } = setup();
    await expect(applySponsorshipChange(ctx, { kind: "paid", sponsorshipId: "elsewhere", customerRef: null, paymentRef: "pi_9" })).resolves.toBeUndefined();
  });
});

describe("the prepaid year", () => {
  it("ends on its own after a year, with notices to the sponsor first", async () => {
    const { ctx, sp, tables, clock } = await paidGift({ plan: "annual" });
    clock.now = new Date("2026-12-25T13:00:00.000Z");
    await runSponsorships(ctx);
    expect(sp()).toMatchObject({ status: "active", paid_through: "2027-12-25T12:00:00.000Z" });
    clock.now = new Date("2027-11-30T00:00:00.000Z");
    await runSponsorships(ctx);
    // No family has joined in this test, so only the sponsor's year-end notice goes out.
    expect(tables.email_outbox!.filter((e) => e.email_id === "S4").map((e) => e.dedupe_key)).toEqual([`S4:${sp().id}:30`]);
    clock.now = new Date("2027-12-25T13:00:00.000Z");
    const report = await runSponsorships(ctx);
    expect(report.ended).toBe(1);
    expect(sp()).toMatchObject({ status: "ended", ends_at: "2027-12-25T12:00:00.000Z" });
  });
});

describe("families and credits", () => {
  async function delivered() {
    const env = await paidGift();
    env.clock.now = new Date("2026-12-25T13:00:00.000Z");
    await runSponsorships(env.ctx);
    // Michael and Sarah join.
    const seat = env.tables.sponsorship_seats!.find((s) => s.seat === 1)!;
    Object.assign(seat, { status: "active", household_id: "home-m", created_at: "2026-11-28T15:00:00.000Z" });
    env.tables.sponsorship_seats!.find((s) => s.seat === 2)!.created_at = "2026-11-28T15:00:00.000Z";
    env.tables.household_members = [{ household_id: "home-m", user_id: "sarah", role: "guardian", removed_at: null }];
    return env;
  }

  it("removing a family needs confirming and takes effect at the end of the gift month", async () => {
    const { ctx, id, tables, synced, clock } = await delivered();
    clock.now = new Date("2027-01-10T00:00:00.000Z");
    await expect(removeFamily(ctx, "ruth", id, 1, false)).rejects.toMatchObject({ code: "confirm_required" });
    const { accessUntil } = await removeFamily(ctx, "ruth", id, 1, true);
    expect(accessUntil.toISOString()).toBe("2027-01-25T12:00:00.000Z");
    expect(tables.sponsorship_seats!.find((s) => s.seat === 1)).toMatchObject({ status: "removal_scheduled", access_until: "2027-01-25T12:00:00.000Z" });
    expect(synced).toContain(id);
    const notice = tables.email_outbox!.find((e) => e.email_id === "S5")!;
    expect(notice).toMatchObject({ recipient_user_id: "sarah", household_id: "home-m" });
    expect(notice.body).toContain("wraps up on Jan 24, 2027.");

    await undoRemoval(ctx, "ruth", id, 1);
    expect(tables.sponsorship_seats!.find((s) => s.seat === 1)).toMatchObject({ status: "active", access_until: null });
  });

  it("a family that never joined is withdrawn at once and the place can go to another family, twice a year at most", async () => {
    const { ctx, id, tables, clock } = await delivered();
    clock.now = new Date("2027-01-10T00:00:00.000Z");
    await removeFamily(ctx, "ruth", id, 2, true);
    expect(tables.sponsorship_seats!.find((s) => s.seat === 2)!.status).toBe("canceled");
    await offerPlace(ctx, "ruth", id, 2, { name: "Lee family", email: "lee@example.com", shareVoice: true });
    const fresh = tables.sponsorship_seats!.filter((s) => s.seat === 2 && s.status === "invited");
    expect(fresh).toHaveLength(1);
    expect(tables.email_outbox!.filter((e) => e.email_id === "S1")).toHaveLength(3);
    await expect(offerPlace(ctx, "ruth", id, 2, { name: "X", email: "x@example.com", shareVoice: false })).rejects.toMatchObject({ code: "place_taken" });

    // Two changes already in this year: a third is refused.
    for (const s of tables.sponsorship_seats!) if (s.seat === 2) Object.assign(s, { status: "canceled", created_at: "2027-01-05T00:00:00.000Z" });
    await expect(offerPlace(ctx, "ruth", id, 2, { name: "X", email: "x@example.com", shareVoice: false })).rejects.toMatchObject({ code: "too_many_changes" });
  });

  it("a family that had the whole gift keeps it to the end of the month when a second family is offered a place, and hears first", async () => {
    const { ctx, id, tables, clock } = await delivered();
    clock.now = new Date("2027-01-10T00:00:00.000Z");
    await removeFamily(ctx, "ruth", id, 2, true);
    // The family that stays gets the whole gift straight away, since the other never joined.
    expect(tables.sponsorship_seats!.find((s) => s.seat === 1)).toMatchObject({ credit_share: 40, next_credit_share: null });

    await offerPlace(ctx, "ruth", id, 2, { name: "Lee family", email: "lee@example.com", shareVoice: false });
    expect(tables.sponsorship_seats!.find((s) => s.seat === 1)).toMatchObject({ credit_share: 40, next_credit_share: 20, next_credits_from: "2027-01-25T12:00:00.000Z" });
    expect(tables.sponsorship_seats!.find((s) => s.seat === 2 && s.status === "invited")).toMatchObject({ credit_share: 20 });
    const notice = tables.email_outbox!.find((e) => e.email_id === "S7")!;
    expect(notice).toMatchObject({ recipient_user_id: "sarah", household_id: "home-m" });
    expect(notice.body).toContain("Another family is joining this gift");
    expect(notice.body).toContain("your family has 20 story credits a month");
  });

  it("when a joined family leaves, the other gets the whole gift from the day they go, and undoing it takes that back", async () => {
    const { ctx, id, tables, clock } = await delivered();
    const two = tables.sponsorship_seats!.find((s) => s.seat === 2)!;
    Object.assign(two, { status: "active", household_id: "home-a" });
    clock.now = new Date("2027-01-10T00:00:00.000Z");
    await removeFamily(ctx, "ruth", id, 2, true);
    expect(tables.sponsorship_seats!.find((s) => s.seat === 1)).toMatchObject({ credit_share: 20, next_credit_share: 40, next_credits_from: "2027-01-25T12:00:00.000Z" });
    await undoRemoval(ctx, "ruth", id, 2);
    expect(tables.sponsorship_seats!.find((s) => s.seat === 1)).toMatchObject({ credit_share: 20, next_credit_share: null, next_credits_from: null });
  });

  it("the sponsor can send a family's invitation again, but not too often", async () => {
    const { ctx, id, tables, clock } = await delivered();
    await expect(resendInvitation(ctx, "ruth", id, 1)).rejects.toMatchObject({ code: "already_joined" });
    await expect(resendInvitation(ctx, "ruth", id, 2)).rejects.toMatchObject({ code: "resend_soon" });
    clock.now = new Date("2026-12-25T13:30:00.000Z");
    await resendInvitation(ctx, "ruth", id, 2);
    expect(tables.email_outbox!.filter((e) => e.email_id === "S1")).toHaveLength(3);
    await expect(resendInvitation(ctx, "ruth", id, 2)).rejects.toMatchObject({ code: "resend_soon" });
  });

  it("the printed card's page can resend the invitation to the giver's address, under the same limits", async () => {
    const { ctx, id, tables, clock } = await delivered();
    await expect(resendFromCard(ctx, id, 1)).rejects.toMatchObject({ code: "already_joined" });
    await expect(resendFromCard(ctx, id, 2)).rejects.toMatchObject({ code: "resend_soon" });
    clock.now = new Date("2026-12-25T13:30:00.000Z");
    const before = tables.email_outbox!.filter((e) => e.email_id === "S1");
    await resendFromCard(ctx, id, 2);
    const sent = tables.email_outbox!.filter((e) => e.email_id === "S1");
    expect(sent).toHaveLength(before.length + 1);
    const to = (e: Row) => new ProviderRefCipher(SECRET).decrypt(e.to_email_encrypted as string);
    expect(to(sent.at(-1)!)).toBe(to(before.at(-1)!));
  });

  it("a new credit split starts next gift month and leaves this month alone", async () => {
    const { ctx, id, tables, clock } = await delivered();
    clock.now = new Date("2027-01-10T00:00:00.000Z");
    await expect(rebalanceCredits(ctx, "ruth", id, { 1: 30, 2: 5 })).rejects.toMatchObject({ code: "bad_split" });
    const { from } = await rebalanceCredits(ctx, "ruth", id, { 1: 25, 2: 15 });
    expect(from?.toISOString()).toBe("2027-01-25T12:00:00.000Z");
    expect(tables.sponsorship_seats!.map((s) => [s.seat, s.credit_share, s.next_credit_share])).toEqual([
      [1, 20, 25],
      [2, 20, 15],
    ]);
    clock.now = new Date("2027-01-26T00:00:00.000Z");
    await runSponsorships(ctx);
    expect(tables.sponsorship_seats!.find((s) => s.seat === 1)).toMatchObject({ credit_share: 25, next_credit_share: null });
  });

  it("tells the family before their credit share changes", async () => {
    const { ctx, id, tables, clock } = await delivered();
    clock.now = new Date("2027-01-10T00:00:00.000Z");
    await rebalanceCredits(ctx, "ruth", id, { 1: 25, 2: 15 });
    const notice = tables.email_outbox!.find((e) => e.email_id === "S7")!;
    expect(notice).toMatchObject({ recipient_user_id: "sarah", household_id: "home-m" });
    expect(notice.subject).toContain("Jan 25, 2027");
    expect(notice.body).toContain("your family has 25 story credits a month");
  });

  it("a family can ask for more once a gift month, naming only the family", async () => {
    const { ctx, tables, clock } = await delivered();
    clock.now = new Date("2027-01-10T00:00:00.000Z");
    expect(await askForCredits(ctx, "home-m", "sarah")).toEqual({ asked: true });
    expect(await askForCredits(ctx, "home-m", "sarah")).toEqual({ asked: false });
    const ask = tables.email_outbox!.filter((e) => e.email_id === "S6");
    expect(ask).toHaveLength(1);
    expect(ask[0]).toMatchObject({ recipient_user_id: "ruth", subject: "Michael and Sarah would love a few more story credits" });
    await expect(askForCredits(ctx, "home-x", "x")).rejects.toMatchObject({ code: "no_gift" });
  });
});
