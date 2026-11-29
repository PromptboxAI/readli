import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ChristmasShelf } from "./ChristmasShelf";

afterEach(cleanup);

describe("ChristmasShelf", () => {
  it("shows the Christmas stories during the gift season, featured book first", () => {
    render(<ChristmasShelf at={new Date("2026-12-10T18:00:00Z")} />);
    expect(screen.getByTestId("home-christmas-shelf")).toBeTruthy();
    const covers = screen.getAllByRole("img").map((img) => img.getAttribute("alt") ?? "");
    expect(covers[0]).toContain("'Twas the Night Before Christmas");
    expect(covers.some((alt) => alt.includes("The Tailor of Gloucester"))).toBe(true);
    expect(screen.getByTestId("christmas-shelf-cta").getAttribute("href")).toBe("/bedtime-stories/christmas-stories");
  });

  it("is hidden outside the season", () => {
    const { container } = render(<ChristmasShelf at={new Date("2027-01-15T18:00:00Z")} />);
    expect(container.innerHTML).toBe("");
  });
});
