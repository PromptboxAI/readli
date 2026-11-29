"use client";

import { useState } from "react";
import { buttonPrimary } from "@/components/brand/buttons";
import { PREVIEW_ENDED_EVENT } from "./offer-ids";
import { PlayButton } from "./PlayButton";

type RecipientEvent = "audio_completed" | "family_cta" | "connect_cta";

/** Notes a step on the invitation page. Best effort: a lost event never blocks the recipient. */
export function recipientEvent(token: string, event: RecipientEvent) {
  return fetch("/api/invitations/event", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, event }), keepalive: true }).catch(() => undefined);
}

/**
 * The invitation page's Play button: plays the approved preview with no account, and notes a listen to the end.
 * The moment the story ends is the emotional peak (Kevin, 2026-11-29), so that's when the plan offer appears
 * right under the player, instead of waiting further down the page.
 */
export function RecipientPlay({ token, label, name, offerId }: { token: string; label: string; name?: string; offerId?: string }) {
  const [ended, setEnded] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <PlayButton
        large
        label={label}
        endpoint="/api/invitations/play"
        body={{ token }}
        testId="play-preview"
        onEnded={() => {
          void recipientEvent(token, "audio_completed");
          setEnded(true);
          window.dispatchEvent(new Event(PREVIEW_ENDED_EVENT));
        }}
      />
      {ended && name && offerId && (
        <div role="status" className="flex flex-col gap-3 rounded-3xl bg-sunshine px-5 py-4" data-testid="preview-ended-offer">
          <p className="font-display text-xl font-semibold">Want {name} at bedtime every night?</p>
          <p>Start Readli Family and your children can hear {name} read this story, and every classic in the library, whenever they like.</p>
          <a
            href={`#${offerId}`}
            className={`${buttonPrimary} w-full sm:w-fit`}
            data-testid="preview-ended-cta"
            onClick={(e) => {
              const offer = document.getElementById(offerId);
              if (!offer) return;
              e.preventDefault();
              offer.scrollIntoView({ behavior: "smooth", block: "center" });
              offer.querySelector<HTMLElement>("[data-testid=start-family]")?.focus({ preventScroll: true });
            }}
          >
            Keep {name} reading
          </a>
        </div>
      )}
    </div>
  );
}

/** A link on the invitation page that notes which path the recipient chose. */
export function RecipientLink({ token, event, href, className, testId, children }: { token: string; event: RecipientEvent; href: string; className?: string; testId?: string; children: React.ReactNode }) {
  return (
    <a href={href} className={className} data-testid={testId} onClick={() => void recipientEvent(token, event)}>
      {children}
    </a>
  );
}
