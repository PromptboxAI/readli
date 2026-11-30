import Image from "next/image";
import Link from "next/link";
import { buttonPrimary, buttonSecondary } from "@/components/brand/buttons";
import { giftSeason } from "@/lib/gifting/season";
import { coverAlt } from "@/lib/library/cover-alt";
import { collectionBooks, collectionHref, getCollection } from "@/lib/library/collections";
import { bookPath } from "@/lib/library/paths";
import { publicLibrary } from "@/lib/library/public";

/**
 * The Christmas stories shelf on the homepage (Kevin, 2026-11-29). Shown only during the gift season
 * (November 1 to December 25), so the homepage goes back to normal on its own on Boxing Day. It sits right
 * after the hero, kept short so the voice demo is still near the top.
 */
export function ChristmasShelf({ at = new Date() }: { at?: Date }) {
  const collection = getCollection("christmas-stories");
  if (!giftSeason(at) || !collection) return null;
  const featured = collection.featured;
  const books = collectionBooks(collection, publicLibrary())
    .filter((b) => b.coverUrl && !b.slug.includes("thanksgiving"))
    .sort((a, b) => Number(b.slug === featured) - Number(a.slug === featured));
  if (books.length === 0) return null;

  return (
    <section aria-labelledby="christmas-heading" className="bg-coral/15" data-testid="home-christmas-shelf">
      <div className="mx-auto grid max-w-6xl items-center gap-6 px-4 py-8 sm:px-6 sm:py-10 lg:grid-cols-[1fr_1.25fr]">
        <div className="flex min-w-0 flex-col items-center gap-4 text-center lg:items-start lg:text-left">
          <p className="text-[13px] font-extrabold uppercase tracking-[0.16em] text-coral-deep">The Christmas shelf</p>
          <h2 id="christmas-heading" className="font-display text-3xl font-semibold sm:text-4xl">
            &lsquo;Twas the Night Before Christmas, in Grandpa&apos;s voice
          </h2>
          <p className="max-w-xl text-lg">
            Classic Christmas stories, read aloud by the people your kids love, even when they&apos;re a long way away this year.
          </p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link href={collectionHref(collection)} className={`${buttonPrimary} w-full whitespace-nowrap sm:w-auto`} data-testid="christmas-shelf-cta">
              Christmas stories
            </Link>
            <Link href="/gifts" className={`${buttonSecondary} w-full whitespace-nowrap sm:w-auto`}>
              Give it as a gift
            </Link>
          </div>
        </div>
        <div className="min-w-0">
          <ul className="flex snap-x gap-4 overflow-x-auto pb-2 lg:justify-center-safe">
            {books.map((book) => (
              <li key={book.slug} className="w-28 shrink-0 snap-start sm:w-32">
                <Link href={bookPath(book.slug)} className="block rounded-xl transition-transform hover:-translate-y-1">
                  <Image
                    src={book.coverUrl!}
                    alt={coverAlt(book)}
                    width={600}
                    height={800}
                    sizes="128px"
                    className="aspect-[3/4] w-full rounded-xl object-cover shadow-[4px_6px_0_rgba(40,53,72,0.18)]"
                  />
                </Link>
              </li>
            ))}
          </ul>
          <div aria-hidden="true" className="-mt-4 h-3.5 rounded-sm bg-wood shadow-[0_6px_0_var(--color-wood-deep)]" />
        </div>
      </div>
    </section>
  );
}
