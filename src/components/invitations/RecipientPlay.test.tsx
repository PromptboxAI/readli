import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FamilyOffer } from "./FamilyOffer";
import { RecipientPlay } from "./RecipientPlay";
import { FAMILY_OFFER_ID } from "./offer-ids";

class FakeAudio {
  static last: FakeAudio | null = null;
  onended: (() => void) | null = null;
  constructor(public src: string) {
    FakeAudio.last = this;
  }
  play() {
    return Promise.resolve();
  }
  pause() {}
}

beforeEach(() => {
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => new Response(JSON.stringify(url === "/api/invitations/play" ? { url: "https://audio.example/preview.mp3" } : {}), { status: 200 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  render(
    <>
      <RecipientPlay token="tok" label="Hear Grandma read Peter Rabbit" name="Grandma" offerId={FAMILY_OFFER_ID} />
      <FamilyOffer token="tok" name="Grandma" monthly="$9.99" annual="$99" monthlyCredits={100} savingsPercent={17} startHref="/v/tok/start" laterHref="/v/tok/start" />
    </>,
  );
}

describe("invitation preview end", () => {
  it("shows the plan prompt only once the story plays to the end", async () => {
    renderPage();
    expect(screen.queryByTestId("preview-ended-offer")).toBeNull();
    expect(screen.getByRole("heading", { name: "New to Readli Family?" })).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByTestId("play-preview"));
    });
    expect(screen.queryByTestId("preview-ended-offer")).toBeNull();

    act(() => FakeAudio.last!.onended!());
    expect(screen.getByTestId("preview-ended-offer").textContent).toContain("Want Grandma at bedtime every night?");
    expect(screen.getByRole("heading", { name: "Keep Grandma reading every night" })).toBeTruthy();
    expect(screen.getByTestId("preview-ended-cta").getAttribute("href")).toBe(`#${FAMILY_OFFER_ID}`);
    expect(vi.mocked(fetch).mock.calls.some(([url, init]) => url === "/api/invitations/event" && String(init?.body).includes("audio_completed"))).toBe(true);
  });
});
