import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { StripeApi } from "@/lib/billing/stripe-api";
import { applyRewardMonths, attributeReferral, ensureReferralCode, friendFreeMonth, newReferralCode, normalizeReferralCode, recordReferralPayment, referralLink, rewardsState } from "./server";

type Row = Record<string, unknown>;

/** Enough of the Supabase query builder for the rewards queries. */
function fakeDb(tables: Record<string, Row[]> = {}, rpc: (name: string, args: Row) => unknown = () => null) {
  const calls: { name: string; args: Row }[] = [];
  const t = (name: string) => (tables[name] ??= []);
  const from = (name: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let insert: Row | null = null;
    const q = {
      select: () => q,
      order: () => q,
      limit: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
      is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
      in: (k: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[k])), q),
      insert: (row: Row) => ((insert = row), q),
      then: (resolve: (v: unknown) => void) => {
        if (insert) {
          t(name).push(insert);
          return resolve({ data: null, error: null });
        }
        resolve({ data: t(name).filter((r) => filters.every((f) => f(r))), error: null });
      },
    };
    return q;
  };
  const db = { from, rpc: async (name: string, args: Row) => (calls.push({ name, args }), { data: rpc(name, args), error: null }) };
  return { db: db as unknown as SupabaseClient, tables, calls };
}

describe("Readli Rewards for real accounts", () => {
  it("make readable referral codes and links", () => {
    expect(newReferralCode()).toMatch(/^[a-z0-9]{8}$/);
    expect(normalizeReferralCode(" ABCdef12 ")).toBe("abcdef12");
    expect(normalizeReferralCode("bad code!")).toBeNull();
    expect(referralLink("https://readli.ai/", "abcdef12")).toBe("https://readli.ai/r/abcdef12");
  });

  it("give each grown-up one referral code", async () => {
    const { db, tables } = fakeDb();
    const first = await ensureReferralCode(db, "u1");
    expect(await ensureReferralCode(db, "u1")).toBe(first);
    expect(tables.referral_codes).toHaveLength(1);
  });

  it("leave attribution and paid months to the database", async () => {
    const { db, calls } = fakeDb({}, (name) => (name === "attribute_referral" ? "attributed" : "grant1"));
    expect(await attributeReferral(db, "nope!", "u2")).toBe("unknown_code");
    expect(calls).toHaveLength(0);
    expect(await attributeReferral(db, "ABCDEF12", "u2")).toBe("attributed");
    expect(await recordReferralPayment(db, "h2", "in_1")).toBe("grant1");
    expect(calls).toEqual([
      { name: "attribute_referral", args: { p_code: "abcdef12", p_user: "u2" } },
      { name: "record_referral_payment", args: { p_household: "h2", p_invoice: "in_1" } },
    ]);
  });

  it("show real progress, pending referrals and free months", async () => {
    const now = new Date("2026-10-11T12:00:00Z");
    const { db } = fakeDb({
      household_members: [{ household_id: "h1", user_id: "u1", role: "guardian", removed_at: null }],
      child_profiles: [{ id: "c1", household_id: "h1" }],
      child_favorites: [{ child_id: "c1", book_slug: "b" }],
      household_invitations: [{ id: "i1", household_id: "h1" }],
      referrals: [
        { referrer_household_id: "h1", qualified_at: "2026-09-01", rejected_reason: null },
        { referrer_household_id: "h1", qualified_at: null, rejected_reason: null },
        { referrer_household_id: "h1", qualified_at: null, rejected_reason: "circular" },
      ],
      reward_grants: [
        { household_id: "h1", granted_at: "2026-09-01T00:00:00Z", applied_at: null },
        { household_id: "h1", granted_at: "2025-01-01T00:00:00Z", applied_at: "2025-02-01T00:00:00Z" },
      ],
    });
    const s = await rewardsState(db, "u1", now);
    expect([...s.completed].sort()).toEqual(["family_account", "family_library", "invite_storyteller", "referral"]);
    expect(s).toMatchObject({ pendingReferrals: 1, monthsEarned12: 1, monthsBanked: 1, monthsApplied: 1 });
  });

  it("show an empty path before the grown-up has a family", async () => {
    const { db } = fakeDb();
    const s = await rewardsState(db, "u9");
    expect(s.completed.size).toBe(0);
    expect(s.monthsBanked).toBe(0);
  });
});

describe("give a month, get a month", () => {
  it("gives the first month free only to a referred family that never subscribed", async () => {
    const referred = { referrals: [{ id: "r1", referred_household_id: "h2", rejected_reason: null }] };
    expect(await friendFreeMonth(fakeDb({ ...referred }).db, "h2")).toBe(true);
    expect(await friendFreeMonth(fakeDb({ ...referred, household_entitlements: [{ id: "e1", household_id: "h2", source: "subscription" }] }).db, "h2")).toBe(false);
    expect(await friendFreeMonth(fakeDb({ referrals: [{ id: "r1", referred_household_id: "h2", rejected_reason: "circular" }] }).db, "h2")).toBe(false);
    expect(await friendFreeMonth(fakeDb().db, "h2")).toBe(false);
  });

  function grantsDb(grants: Row[], plans: Row[]) {
    const updates: Row[] = [];
    const from = (name: string) => {
      const filters: ((r: Row) => boolean)[] = [];
      let patch: Row | null = null;
      const rows = () => (name === "reward_grants" ? grants : plans).filter((r) => filters.every((f) => f(r)));
      const q = {
        select: () => q,
        order: () => q,
        limit: () => q,
        not: () => q,
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
        update: (p: Row) => ((patch = p), q),
        then: (resolve: (v: unknown) => void) => {
          if (patch) {
            for (const r of rows()) {
              Object.assign(r, patch);
              updates.push({ id: r.id, ...patch });
            }
            return resolve({ data: null, error: null });
          }
          resolve({ data: rows(), error: null });
        },
      };
      return q;
    };
    return { db: { from } as unknown as SupabaseClient, updates };
  }

  function fakeStripe(sub: Record<string, unknown>) {
    const pauses: { id: string; until: number; key: string }[] = [];
    const stripe = {
      getSubscription: async () => ({ ...sub }),
      pauseBillingUntil: async (id: string, until: number, key: string) => {
        pauses.push({ id, until, key });
        sub.trial_end = until;
        return sub;
      },
    };
    return { stripe: stripe as unknown as StripeApi, pauses };
  }

  const activePlan = [{ household_id: "h1", source: "subscription", status: "active", provider_subscription_ref: "sub_1" }];
  const periodEnd = Date.parse("2027-01-15T00:00:00Z") / 1000;

  it("adds each earned month to the referrer's plan, one month after what's paid for", async () => {
    const grants = [
      { id: "g1", household_id: "h1", applied_at: null },
      { id: "g2", household_id: "h1", applied_at: null },
    ];
    const { db, updates } = grantsDb(grants, activePlan);
    const { stripe, pauses } = fakeStripe({ id: "sub_1", status: "active", current_period_end: periodEnd });
    expect(await applyRewardMonths(db, stripe, "h1")).toBe(2);
    expect(pauses).toEqual([
      { id: "sub_1", until: Date.parse("2027-02-15T00:00:00Z") / 1000, key: "readli-referral-month-g1" },
      { id: "sub_1", until: Date.parse("2027-03-15T00:00:00Z") / 1000, key: "readli-referral-month-g2" },
    ]);
    expect(updates.map((u) => u.id)).toEqual(["g1", "g2"]);
    expect(grants.every((g) => g.applied_at)).toBe(true);
  });

  it("keeps a month banked without an active plan, or when the plan is set to cancel", async () => {
    const grant = () => [{ id: "g1", household_id: "h1", applied_at: null }];
    const none = grantsDb(grant(), []);
    expect(await applyRewardMonths(none.db, fakeStripe({ status: "active", current_period_end: periodEnd }).stripe, "h1")).toBe(0);
    const canceling = grantsDb(grant(), activePlan);
    const s = fakeStripe({ status: "active", current_period_end: periodEnd, cancel_at_period_end: true });
    expect(await applyRewardMonths(canceling.db, s.stripe, "h1")).toBe(0);
    expect(s.pauses).toHaveLength(0);
    expect(canceling.updates).toHaveLength(0);
  });
});
