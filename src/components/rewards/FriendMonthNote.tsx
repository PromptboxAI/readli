import { cookies } from "next/headers";
import { accountDb } from "@/lib/family/account-store";
import { rewardsVisible } from "@/lib/rewards/rewards";
import { normalizeReferralCode, REFERRAL_COOKIE } from "@/lib/rewards/server";

/**
 * Give a month, get a month: tells a grown-up who came in through a friend's referral link that their
 * first month of Readli Family is free. Renders nothing without a real referral code. Whether the family
 * qualifies (new to Readli Family) is settled at checkout.
 */
export async function FriendMonthNote() {
  if (!rewardsVisible()) return null;
  const code = normalizeReferralCode((await cookies()).get(REFERRAL_COOKIE)?.value);
  const db = accountDb();
  if (!code || !db) return null;
  const { data } = await db.from("referral_codes").select("code").eq("code", code).maybeSingle();
  if (!data) return null;
  return (
    <p data-testid="friend-month-note" className="rounded-2xl bg-mint p-4 text-lg ring-2 ring-ink/10">
      <span aria-hidden="true">🎁 </span>
      <strong className="font-display font-semibold">A friend gave you a free month.</strong> New to Readli Family? Your first month is on us, and you
      won&apos;t be charged until it ends. Cancel before then and you pay nothing.
    </p>
  );
}
