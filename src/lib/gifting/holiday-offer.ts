import type { SponsorPlan } from "@/lib/sponsorship/rules";

/**
 * Holiday 2026 offer (Kevin, 2026-11-29): "Gift a year, get a 3rd storyteller free". A whole-year Readli
 * Family gift bought by the end of December 21 (Readli's time zone, America/New_York) gives every family
 * on it room for two storytellers of their own besides the giver, instead of one, for the whole gift.
 * It protects the price instead of discounting it. Monthly gifts don't get it.
 *
 * The sponsorship row records the bonus when the gift is saved (sponsorships.bonus_narrator_slots), and
 * accepting the gift gives the family's plan that many extra included storyteller places.
 */
export const HOLIDAY_OFFER = {
  id: "holiday-2026-third-storyteller",
  /** First moment the offer is on. */
  startsAt: new Date("2026-11-29T05:00:00Z"),
  /** The end of December 21, 2026 in America/New_York (EST, UTC-5). */
  endsAt: new Date("2026-12-22T05:00:00Z"),
  plan: "annual" as SponsorPlan,
  bonusNarratorSlots: 1,
  headline: "Gift a year, get a 3rd storyteller free",
  deadlineLabel: "December 21",
} as const;

export function holidayOfferActive(at: Date = new Date()): boolean {
  return at >= HOLIDAY_OFFER.startsAt && at < HOLIDAY_OFFER.endsAt;
}

/** Extra storyteller places each family on a gift bought now gets. */
export function offerBonusSlots(plan: SponsorPlan, at: Date = new Date()): number {
  return plan === HOLIDAY_OFFER.plan && holidayOfferActive(at) ? HOLIDAY_OFFER.bonusNarratorSlots : 0;
}

/** Whole days left to buy, counting today: 1 on the last day. Null once the offer is over. */
export function offerDaysLeft(at: Date = new Date()): number | null {
  if (!holidayOfferActive(at)) return null;
  return Math.max(1, Math.ceil((HOLIDAY_OFFER.endsAt.getTime() - at.getTime()) / 86_400_000));
}

/** "Ends today", "Ends tomorrow", or "Ends December 21 · 5 days left". */
export function offerDeadlineCopy(at: Date = new Date()): string | null {
  const days = offerDaysLeft(at);
  if (days === null) return null;
  if (days === 1) return "Ends tonight";
  if (days === 2) return "Ends tomorrow night";
  return `Ends ${HOLIDAY_OFFER.deadlineLabel} · ${days} days left`;
}

/** What the gift form and gift page show while the offer runs. */
export function giftOffer(at: Date = new Date()): { headline: string; deadline: string } | null {
  const deadline = offerDeadlineCopy(at);
  return deadline ? { headline: HOLIDAY_OFFER.headline, deadline } : null;
}
