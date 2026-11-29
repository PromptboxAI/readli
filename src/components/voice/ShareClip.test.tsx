import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShareClip } from "./ShareClip";

vi.mock("./render-clip", () => ({ canMakeClips: vi.fn(() => false), makeClip: vi.fn() }));
import { canMakeClips } from "./render-clip";

const content = { name: "Nana", title: "The Tale of Peter Rabbit", coverUrl: null };

afterEach(cleanup);

describe("ShareClip", () => {
  it("asks for a passage first when the storyteller hasn't chosen one", () => {
    render(<ShareClip previewId={null} content={null} />);
    expect(screen.getByRole("link", { name: "Choose a passage" }).getAttribute("href")).toBe("/voice/invite?step=story");
    expect(screen.queryByTestId("share-clip-make")).toBeNull();
  });

  it("says so when the browser can't make videos", () => {
    vi.mocked(canMakeClips).mockReturnValue(false);
    render(<ShareClip previewId="p1" content={content} />);
    expect(screen.getByText(/can't make videos/)).toBeTruthy();
    expect(screen.queryByTestId("share-clip-make")).toBeNull();
  });

  it("offers to make the clip of the owner's own reading", () => {
    vi.mocked(canMakeClips).mockReturnValue(true);
    render(<ShareClip previewId="p1" content={content} />);
    expect(screen.getByTestId("share-clip-make")).toBeTruthy();
    expect(screen.getByText(/Only you can make clips of your voice/)).toBeTruthy();
  });
});
