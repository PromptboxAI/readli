// @vitest-environment node
import { describe, expect, it } from "vitest";
import { billingChange, cancellationChange, invitationBilling, referralPayment } from "./events";

const sub = (over: Record<string, unknown> = {}) => ({
  id: "sub_1",
  customer: "cus_1",
  status: "active",
  start_date: 1_760_000_000,
  current_period_end: 1_762_592_000,
  cancel_at_period_end: false,
  cancel_at: null,
  ended_at: null,
  metadata: { household_id: "h1" },
  items: {
    data: [
      { price: { lookup_key: "readli_family_monthly_1999" }, quantity: 1 },
      { price: { lookup_key: "readli_extra_slot_599" }, quantity: 2 },
    ],
  },
  ...over,
});
const event = (type: string, object: Record<string, unknown>) => ({ type, data: { object } });

describe("billingChange", () => {
  it("starts Readli Family with the extra slots bought at checkout", () => {
    expect(billingChange(event("customer.subscription.created", sub()))).toEqual({
      kind: "subscription",
      householdId: "h1",
      subscriptionRef: "sub_1",
      customerRef: "cus_1",
      status: "active",
      extraNarratorSlots: 2,
      startsAt: "2025-10-09T08:53:20.000Z",
      endsAt: null,
    });
  });

  it("starts a plan lined up to follow a family gift on the day the gift ends", () => {
    const after = sub({ status: "trialing", metadata: { household_id: "h1", starts_after: "2027-01-25T12:00:00.000Z" } });
    expect(billingChange(event("customer.subscription.created", after))).toMatchObject({ startsAt: "2027-01-25T12:00:00.000Z" });
    const past = sub({ metadata: { household_id: "h1", starts_after: "2020-01-01T00:00:00.000Z" } });
    expect(billingChange(event("customer.subscription.updated", past))).toMatchObject({ startsAt: "2025-10-09T08:53:20.000Z" });
  });

  it("keeps the plan through a trial or a retried card", () => {
    for (const status of ["trialing", "past_due"]) {
      expect(billingChange(event("customer.subscription.updated", sub({ status })))).toMatchObject({ status: "active" });
    }
  });

  it("ends the plan at period end when the family cancels, and right away when Stripe ends it", () => {
    expect(billingChange(event("customer.subscription.updated", sub({ cancel_at_period_end: true })))).toMatchObject({
      status: "active",
      endsAt: new Date(1_762_592_000 * 1000).toISOString(),
    });
    expect(billingChange(event("customer.subscription.deleted", sub({ status: "canceled", ended_at: 1_761_000_000 })))).toMatchObject({
      status: "canceled",
      endsAt: new Date(1_761_000_000 * 1000).toISOString(),
    });
    expect(billingChange(event("customer.subscription.updated", sub({ status: "unpaid" })))).toMatchObject({ status: "canceled" });
  });

  it("links the household to its Stripe customer after checkout", () => {
    expect(billingChange(event("checkout.session.completed", { customer: "cus_9", client_reference_id: "h2", metadata: {} }))).toEqual({
      kind: "customer",
      householdId: "h2",
      customerRef: "cus_9",
    });
  });

  it("grants a paid credit pack once, with the credits recorded at checkout", () => {
    const paid = { mode: "payment", payment_status: "paid", payment_intent: "pi_1", customer: null, metadata: { household_id: "h1", adult_id: "u1", item: "credit_pack:pack-small", credits: "20" } };
    expect(billingChange(event("checkout.session.completed", paid))).toEqual({
      kind: "credit_pack",
      householdId: "h1",
      customerRef: null,
      adultId: "u1",
      packId: "pack-small",
      credits: 20,
      paymentRef: "pi_1",
    });
    expect(billingChange(event("checkout.session.completed", { ...paid, payment_status: "unpaid" })).kind).toBe("ignore");
    expect(billingChange(event("checkout.session.completed", { ...paid, metadata: { ...paid.metadata, credits: "x" } })).kind).toBe("ignore");
  });

  it("ignores events it can't tie to a household, and ones Readli doesn't use", () => {
    expect(billingChange(event("customer.subscription.created", sub({ metadata: {} }))).kind).toBe("ignore");
    expect(billingChange(event("invoice.created", { id: "in_1" })).kind).toBe("ignore");
    expect(billingChange({ type: "customer.subscription.created" }).kind).toBe("ignore");
  });
});

describe("invitationBilling", () => {
  it("credits the invitation named at checkout with the trial, then the first payment", () => {
    const meta = { household_id: "h1", invitation_id: "inv_1" };
    expect(invitationBilling(event("customer.subscription.created", sub({ status: "trialing", metadata: meta })))).toEqual({ householdId: "h1", invitationId: "inv_1", kind: "trial" });
    expect(invitationBilling(event("customer.subscription.updated", sub({ metadata: meta })))).toEqual({ householdId: "h1", invitationId: "inv_1", kind: "paid" });
  });

  it("falls back to the household when checkout named no invitation", () => {
    expect(invitationBilling(event("customer.subscription.created", sub()))).toEqual({ householdId: "h1", invitationId: null, kind: "paid" });
  });

  it("ignores ended, unpaid and non-subscription events", () => {
    expect(invitationBilling(event("customer.subscription.deleted", sub({ status: "canceled" })))).toBeNull();
    expect(invitationBilling(event("customer.subscription.updated", sub({ status: "past_due" })))).toBeNull();
    expect(invitationBilling(event("customer.subscription.updated", sub({ metadata: {} })))).toBeNull();
    expect(invitationBilling(event("checkout.session.completed", { metadata: { household_id: "h1" }, customer: "cus_1" }))).toBeNull();
  });
});

describe("cancellationChange", () => {
  const iso = (s: number) => new Date(s * 1000).toISOString();

  it("records a scheduled cancel with Stripe's survey answer", () => {
    const obj = sub({ cancel_at_period_end: true, canceled_at: 1_761_000_000, cancellation_details: { reason: "cancellation_requested", feedback: "too_expensive", comment: "  Too pricey for us  " } });
    expect(cancellationChange(event("customer.subscription.updated", obj))).toEqual({
      kind: "canceled",
      householdId: "h1",
      subscriptionRef: "sub_1",
      reason: "cancellation_requested",
      feedback: "too_expensive",
      comment: "Too pricey for us",
      requestedAt: iso(1_761_000_000),
      endsAt: iso(1_762_592_000),
    });
  });

  it("marks a failed-payment cancel as involuntary and drops unknown values", () => {
    const obj = sub({ status: "canceled", ended_at: 1_762_000_000, canceled_at: 1_762_000_000, cancellation_details: { reason: "payment_failed", feedback: "made_up" } });
    expect(cancellationChange(event("customer.subscription.deleted", obj))).toMatchObject({ kind: "canceled", reason: "payment_failed", feedback: null, comment: null, endsAt: iso(1_762_000_000) });
  });

  it("notices a scheduled cancel being turned off, and ignores sponsorships and unrelated events", () => {
    expect(cancellationChange(event("customer.subscription.updated", sub()))).toEqual({ kind: "withdrawn", subscriptionRef: "sub_1" });
    expect(cancellationChange(event("customer.subscription.updated", sub({ metadata: { household_id: "h1", readli_kind: "sponsorship" }, cancel_at_period_end: true })))).toBeNull();
    expect(cancellationChange(event("invoice.paid", sub()))).toBeNull();
    expect(cancellationChange(event("customer.subscription.updated", sub({ metadata: {} })))).toBeNull();
  });
});

describe("referral payments (give a month, get a month)", () => {
  const invoice = (over: Record<string, unknown> = {}) => ({
    type: "invoice.paid",
    data: { object: { id: "in_1", amount_paid: 1299, parent: { subscription_details: { subscription: "sub_1", metadata: { household_id: "h1" } } }, ...over } },
  });

  it("count a subscription invoice the family actually paid", () => {
    expect(referralPayment(invoice())).toEqual({ householdId: "h1", invoiceRef: "in_1" });
    expect(referralPayment(invoice({ parent: undefined, subscription: "sub_1", subscription_details: { metadata: { household_id: "h1" } } }))).toEqual({ householdId: "h1", invoiceRef: "in_1" });
  });

  it("never count a free month, other events or sponsorships", () => {
    expect(referralPayment(invoice({ amount_paid: 0 }))).toBeNull();
    expect(referralPayment({ ...invoice(), type: "invoice.created" })).toBeNull();
    expect(referralPayment(invoice({ parent: { subscription_details: { subscription: "sub_1", metadata: { readli_kind: "sponsorship", household_id: "h1" } } } }))).toBeNull();
    expect(referralPayment(invoice({ parent: {} }))).toBeNull();
  });
});
