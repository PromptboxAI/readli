import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { buttonPrimary } from "@/components/brand/buttons";
import { SiteHeader } from "@/components/home/SiteHeader";
import { SamplePlayer } from "@/components/home/SamplePlayer";
import { GIFT_VIDEO } from "@/lib/gifting/landing";
import { giftOffer } from "@/lib/gifting/holiday-offer";
import { publicPageMetadata } from "@/lib/seo/site";
import { sponsorshipContext } from "@/lib/sponsorship/http";

const TITLE = "Give them your voice at bedtime";
const DESCRIPTION = "Record one minute, and your grandkids hear classic storybooks read in your voice, every night of the year.";

export const metadata: Metadata = publicPageMetadata({ title: "Give Readli for Christmas | Readli gifts", description: DESCRIPTION, path: "/gift" });

// Whether gifts are on sale, and the holiday offer, are checked per request.
export const dynamic = "force-dynamic";

/**
 * The gift landing page (Kevin, 2026-11-29): one headline, one 30-second video, one button, for ads,
 * emails and social posts to point at. Everything else about gifts lives on /gifts. Until the video is
 * ready (GIFT_VIDEO), Grandpa Kevin's real sample plays in its place. Gift codes are redeemed on
 * /gift/redeem, linked quietly at the bottom.
 */
export default async function GiftLandingPage() {
  const selling = Boolean(await sponsorshipContext({ newGifts: true }).catch(() => null));
  const offer = selling ? giftOffer() : null;
  const cta = selling ? { href: "/gift/family", label: "Give Readli" } : { href: "/try", label: "Record your voice free" };

  return (
    <>
      <SiteHeader />
      <main className="flex min-h-[calc(100dvh-4rem)] flex-col bg-coral/15">
        <section aria-labelledby="gift-heading" className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center gap-6 px-4 py-10 text-center sm:px-6 sm:py-14">
          {offer && (
            <p className="flex flex-wrap items-center justify-center gap-x-2 rounded-full bg-ink px-4 py-1.5 text-sm font-bold text-white" data-testid="gift-offer">
              <span>{offer.headline}</span>
              <span aria-hidden="true">·</span>
              <span className="text-sunshine">{offer.deadline}</span>
            </p>
          )}
          <h1 id="gift-heading" className="font-display text-4xl leading-[1.08] font-semibold text-balance sm:text-5xl lg:text-[56px]">
            {TITLE}
          </h1>

          <div className="w-full overflow-hidden rounded-[28px] bg-surface shadow-[0_24px_50px_-24px_rgba(40,53,72,0.45)] ring-1 ring-ink/5" data-testid="gift-media">
            {GIFT_VIDEO ? (
              <video
                controls
                playsInline
                preload="metadata"
                poster={GIFT_VIDEO.poster}
                className="aspect-video w-full bg-ink"
                aria-label={GIFT_VIDEO.label}
              >
                <source src={GIFT_VIDEO.src} type="video/mp4" />
                {GIFT_VIDEO.captions && <track kind="captions" src={GIFT_VIDEO.captions} srcLang="en" label="English" default />}
              </video>
            ) : (
              <div className="flex flex-col items-center gap-4 p-5 sm:flex-row sm:p-6 sm:text-left">
                <Image src="/family-voices/grandpa.webp" alt="" width={160} height={160} className="size-28 shrink-0 rounded-full object-cover sm:size-32" />
                <div className="flex w-full min-w-0 flex-col gap-3">
                  <p className="text-lg leading-snug">Grandpa Kevin recorded one minute. Readli read the rest, in his voice.</p>
                  <SamplePlayer title="The Three Billy Goats Gruff" />
                </div>
              </div>
            )}
          </div>

          <Link href={cta.href} className={`${buttonPrimary} w-full text-lg sm:w-auto sm:px-12`} data-testid="gift-cta">
            {cta.label}
          </Link>

          <p className="mt-auto pt-4 text-sm text-ink/75">
            <Link href="/gifts" className="underline underline-offset-4">
              How Readli gifts work
            </Link>
            {" · "}
            <Link href="/gift/redeem" className="underline underline-offset-4" data-testid="gift-redeem-link">
              Have a gift code?
            </Link>
          </p>
        </section>
      </main>
    </>
  );
}
