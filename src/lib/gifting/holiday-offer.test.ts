import { describe, expect, it } from "vitest";
import { holidayOfferActive, offerBonusSlots, offerDaysLeft, offerDeadlineCopy } from "./holiday-offer";

describe("holiday offer", () => {
  it("runs through the end of December 21 in New York", () => {
    expect(holidayOfferActive(new Date("2026-11-28T12:00:00Z"))).toBe(false);
    expect(holidayOfferActive(new Date("2026-11-29T12:00:00Z"))).toBe(true);
    expect(holidayOfferActive(new Date("2026-12-22T04:59:00Z"))).toBe(true); // 11:59 p.m. Dec 21 in New York
    expect(holidayOfferActive(new Date("2026-12-22T05:00:00Z"))).toBe(false);
  });

  it("gives the extra storyteller to whole-year gifts only", () => {
    const at = new Date("2026-12-10T15:00:00Z");
    expect(offerBonusSlots("annual", at)).toBe(1);
    expect(offerBonusSlots("monthly", at)).toBe(0);
    expect(offerBonusSlots("annual", new Date("2026-12-23T15:00:00Z"))).toBe(0);
  });

  it("counts down to the deadline", () => {
    expect(offerDaysLeft(new Date("2026-12-16T15:00:00Z"))).toBe(6);
    expect(offerDeadlineCopy(new Date("2026-12-16T15:00:00Z"))).toBe("Ends December 21 · 6 days left");
    expect(offerDeadlineCopy(new Date("2026-12-20T15:00:00Z"))).toBe("Ends tomorrow night");
    expect(offerDeadlineCopy(new Date("2026-12-21T15:00:00Z"))).toBe("Ends tonight");
    expect(offerDeadlineCopy(new Date("2026-12-22T15:00:00Z"))).toBeNull();
  });
});
