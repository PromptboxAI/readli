import { expect, test } from "@playwright/test";

test("homepage follows the design brief order with six books under the demo", async ({ page }, info) => {
  await page.goto("/");
  const all = await page.locator("main h2").allInnerTexts();
  // In the Christmas season (Nov 1 to Dec 25) the Christmas shelf comes first, right after the hero.
  const seasonal = await page.getByTestId("home-christmas-shelf").count();
  if (seasonal) expect(all[0]).toContain("Night Before Christmas");
  const headings = seasonal ? all.slice(1) : all;
  expect(headings.slice(0, 2)).toEqual(["Hear your voice tell a story.", "Pick a story to hear in your voice"]);
  expect(headings).toEqual(
    expect.arrayContaining(["How Readli Family Works", "One voice. Every grandchild. No distance between them.", "Start a family library"]),
  );
  expect(headings).not.toContain("Safe for families by design");
  expect(headings).not.toContain("Your book buddy, at rest and listening");

  const books = page.getByTestId("demo-books").getByRole("article");
  await expect(books).toHaveCount(6);

  // Testimonials sit right above the closing sign-up buttons.
  expect(headings.indexOf("Start a family library") - headings.indexOf("What families are saying")).toBe(1);

  // Family tree: hidden on phones; elsewhere explorable without signing up, nothing is sent.
  const phone = (page.viewportSize()?.width ?? 1000) < 640;
  if (phone) {
    await expect(page.getByTestId("home-family-circles")).toBeHidden();
  } else {
    const tree = page.getByTestId("family-tree");
    await expect(tree.getByRole("button", { name: "List", exact: true })).toHaveAttribute("aria-pressed", "false");
    await tree.getByRole("button", { name: /Grandpa Joe/ }).click();
    const profile = page.getByRole("region", { name: "Grandpa Joe's profile" });
    await profile.getByRole("button", { name: "Invite to record" }).click();
    await expect(profile).toContainText("nothing was sent");
    await tree.getByRole("button", { name: "List", exact: true }).click();
    await expect(tree.getByRole("list", { name: "Example family members" }).getByRole("button")).toHaveCount(8);
    await tree.getByRole("button", { name: "Tree", exact: true }).click();
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Confirm no image is broken by fetching each one, rather than waiting for the browser to load
  // lazy images, which a headless run doesn't reliably start and made this check flaky.
  const broken = await page.evaluate(async () => {
    const srcs = [...new Set([...document.images].map((img) => img.currentSrc || img.src).filter(Boolean))];
    const results = await Promise.all(
      srcs.map(async (src) => {
        const res = await fetch(src).catch(() => null);
        return res?.ok && (res.headers.get("content-type") ?? "").startsWith("image/") ? null : src;
      }),
    );
    return results.filter((src) => src !== null);
  });
  expect(broken).toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `e2e/screenshots/home-${info.project.name}.png`, fullPage: true });
});

test("footer and company page link every official account in a new tab", async ({ page }) => {
  for (const path of ["/", "/company"]) {
    await page.goto(path);
    const social = page.getByRole("list", { name: "Readli on social media" }).getByRole("link");
    await expect(social).toHaveCount(8);
    for (const link of await social.all()) {
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  }
  await expect(page.getByTestId("official-accounts").getByRole("link")).toHaveCount(8);
  await expect(page.getByRole("link", { name: /LinkedIn/ }).first()).toHaveAttribute("href", "https://www.linkedin.com/company/readli/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("links from the footer open the next page at the top", async ({ page }) => {
  await page.goto("/");
  await page.locator("footer").scrollIntoViewIfNeeded();
  await page.locator("footer").getByRole("link", { name: "Company" }).click();
  await expect(page).toHaveURL(/\/company$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test("header and page links never lead to a missing page", async ({ page, request }) => {
  const hrefs = new Set<string>();
  for (const path of ["/", "/company", "/login", "/privacy", "/terms", "/accessibility", "/parents/safety", "/help", "/help/privacy-and-child-safety", "/help/books-and-listening", "/help/getting-started/what-is-readli"]) {
    await page.goto(path);
    for (const href of await page.locator("header a[href^='/'], main a[href^='/']").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? "/")))
      hrefs.add(href.split("#")[0] || "/");
  }
  for (const href of hrefs) expect((await request.get(href)).status(), href).toBe(200);
});

test("family voices section shows the parent controls illustration and links to safety", async ({ page }, info) => {
  await page.goto("/");
  const section = page.locator("#family-privacy");
  await expect(section.getByRole("heading", { level: 2 })).toHaveText("Your family. Your voices. Your rules.");
  await expect(section.getByRole("img", { name: /Manage voices for Milly/ })).toBeVisible();
  for (const name of ["Mom", "Grandpa", "Aunt Pook", "Uncle Kevin"]) await expect(section.getByText(name, { exact: true })).toBeVisible();
  await expect(section.getByText("Awaiting voice-owner permission")).toBeVisible();
  // Phones skip the three points and use a text link instead of the button.
  const points = section.getByText("Voices are private by default");
  if (info.project.name === "phone") await expect(points).toBeHidden();
  else await expect(points).toBeVisible();
  await section.scrollIntoViewIfNeeded();
  await section.screenshot({ path: `e2e/screenshots/family-voices-${info.project.name}.png` });
  await section.getByRole("link", { name: /Learn about family privacy & safety/ }).click();
  await expect(page).toHaveURL(/\/parents\/safety$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Family privacy & safety");
});

test("privacy page shows every policy section and fits the screen", async ({ page }, info) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy Policy");
  await expect(page.locator("main section h2")).toHaveCount(12);
  await expect(page.getByText("Required publication details")).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `e2e/screenshots/privacy-${info.project.name}.png`, fullPage: true });
});

test("terms explain both voice approvals and accessibility gives a contact", async ({ page }) => {
  await page.goto("/terms");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Terms of Service");
  await expect(page.locator("main section h2")).toHaveCount(16);
  await expect(page.locator("#private-family-voices-and-child-level-approval")).toContainText("two independent permissions");
  await expect(page.getByText("COUNSEL REVIEW REQUIRED")).toHaveCount(0);
  await expect(page.getByText("Pre-publication verification")).toHaveCount(0);

  await page.goto("/accessibility");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Accessibility Statement");
  await expect(page.getByRole("main").getByRole("link", { name: "admin@readli.ai" })).toHaveAttribute("href", "mailto:admin@readli.ai");
  await expect(page.getByText("IMPLEMENTATION CHECK")).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("try your voice shows three steps on desktop and a short pitch on phones", async ({ page }, info) => {
  await page.goto("/");
  const section = page.locator("#try-your-voice");
  // No studio picture: the hero already shows a highlighted story (Kevin, 2026-10-12).
  await expect(section.getByTestId("voice-studio-preview")).toHaveCount(0);
  await expect(page.locator("#try-heading")).toHaveText("Hear your voice tell a story.");
  if (info.project.name === "desktop") {
    await expect(section.getByTestId("demo-steps").getByRole("heading", { level: 3 })).toHaveText(["Confirm it's your voice", "Read a short story", "Hear it in a story"]);
    await expect(section.getByText("deleted within 24 hours")).toBeVisible();
    await section.getByRole("link", { name: /Start recording/ }).click();
  } else {
    await expect(section.getByText("Read a short passage, then hear your voice bring a story to life.")).toBeVisible();
    await expect(section.getByText("No signup required")).toBeVisible();
    await section.getByRole("link", { name: "Try Your Voice Free" }).click();
  }
  await expect(page).toHaveURL(/\/try$/);
});

test("the library section shows six books on desktop and twelve on phones, and links to the library", async ({ page }, info) => {
  await page.goto("/");
  const section = page.locator("#stories");
  await expect(section.getByRole("heading", { level: 2 })).toHaveText("A Whole World of Stories Awaits");
  const phone = info.project.name === "phone";
  await expect(section.getByRole("img")).toHaveCount(phone ? 12 : 6);
  const thumbelina = section.getByRole("link", { name: "Thumbelina" });
  if (phone) await expect(thumbelina).toHaveAttribute("href", "/books/thumbelina");
  else await expect(thumbelina).toBeHidden();
  await expect(section.getByRole("link", { name: "Goldilocks and the Three Bears" })).toHaveAttribute("href", "/books/goldilocks-and-the-three-bears");
  await expect(section.getByRole("link", { name: "Explore the Readli Library" })).toHaveAttribute("href", "/books");
});

test("phone menu closes after tapping a section link", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone menu only");
  await page.goto("/");
  await page.getByText("Menu", { exact: true }).click();
  const menu = page.locator("header details nav");
  await expect(menu).toBeVisible();
  await menu.getByRole("link", { name: "How it Works" }).click();
  await expect(page).toHaveURL(/#how-it-works$/);
  await expect(menu).toBeHidden();
});

test("phone menu closes when tapping outside it", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone menu only");
  await page.goto("/");
  await page.getByText("Menu", { exact: true }).click();
  const menu = page.locator("header details nav");
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 500);
  await expect(menu).toBeHidden();
});

test("the closing section offers Readli Family without a free trial", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("family-plan-line")).toContainText("Readli Family is a monthly or yearly plan you can cancel any time, with a 14-day money-back guarantee.");
  await expect(page.getByTestId("family-plan-line")).not.toContainText("free");
  await expect(page.getByRole("link", { name: "Start your family" }).last()).toHaveAttribute("href", "/signup/family");
});

test("family journey steps through all five screens without autoplay", async ({ page }) => {
  await page.goto("/");
  const section = page.locator("#family-journey");
  await section.scrollIntoViewIfNeeded();
  await expect(section).toContainText("Your voice is ready");
  // Nothing advances on its own.
  await page.waitForTimeout(1500);
  await expect(section).toContainText("Your voice is ready");
  for (const label of ["Invite storytellers", "Sara's invitation", "Prepare narration", "Who reads to you?"]) {
    await section.getByRole("button", { name: /Next/ }).click();
    await expect(section).toContainText(label);
  }
  await expect(section.getByRole("button", { name: /Next/ })).toBeDisabled();
  await expect(section.getByRole("link", { name: "Explore Readli Family" }).first()).toHaveAttribute("href", "/pricing");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
