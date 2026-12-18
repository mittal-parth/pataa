/** Public product tour and the handoff to the Owner's private dashboard. */
import { expect, test } from "@playwright/test";

test("presents the walk and sign-in links across screen sizes", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("Stop explaining your address.");
  await expect(page.locator(".hero-copy p")).toHaveText("Pataa’s AI voice assistant gives your delivery driver context-aware directions over the phone, so you don’t have to.");
  await expect(page.getByText("Account", { exact: true })).toHaveCount(0);
  for (const [width, height] of [[320, 568], [375, 667], [414, 896], [768, 1024], [820, 820], [844, 390], [1024, 768], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.locator(".delivery-hero")).toHaveCSS("min-height", height + "px");
    await expect(page.getByRole("banner").getByRole("link", { name: "Pataa home" })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("banner").getByRole("link")).toHaveCount(1);
    const street = width / height <= 2 / 3 ? "rain-tree-mobile.webp"
      : width / height <= 5 / 4 ? "rain-tree-tablet.webp" : "rain-tree.webp";
    await expect.poll(() => page.locator(".delivery-scene").evaluate((image: HTMLImageElement) =>
      image.naturalWidth > 0 && image.currentSrc.split("/").pop())).toBe(street);
    await expect(page.getByRole("link", { name: "Get started" })).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".scooter img")).toBeInViewport({ ratio: .99 });
  }
  await expect(page.locator(".delivery-hero picture")).toHaveCSS("opacity", "1");
  await expect(page.locator(".delivery-scene")).toHaveCSS("filter", "none");
  await expect(page.locator("#why")).toContainText("the landmarks in your video and your spoken directions");
  await page.getByRole("heading", { name: "Where should the driver meet you?" }).scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: /Record the walk/ }).click();
  await expect(page.getByText("Recording", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Guide a driver/ }).click();
  await expect(page.getByRole("img", { name: /A ready route/ })).toBeVisible();
  await expect(page.getByText(/enter their phone number and tap Start call/)).toBeVisible();
  await expect(page.getByText(/11 Indian languages/)).toBeVisible();
  await expect(page.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/mittal-parth/pataa");
  await page.getByText("Does my driver need the app?").click();
  await expect(page.getByText(/Pataa calls the phone number/)).toBeVisible();
  for (const name of ["Get started", "Sign in to Pataa"]) {
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("href", "/sign-in");
  }
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("starts the sample only on request and follows the speaker", async ({ page }) => {
  const liveCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/dashboard/browser-call")) liveCalls.push(request.method());
  });
  await page.goto("/");
  const clip = page.locator("audio");
  const caption = page.locator(".call-caption");
  const scene = page.locator(".driver-view [role=img]");
  await expect(page.getByText("Sample call · Sarvam voices")).toBeVisible();
  await expect(page.getByText(/finds that spot on your recorded walk/)).toBeVisible();
  await expect(clip).toHaveJSProperty("paused", true);
  await page.getByRole("link", { name: "Hear a call" }).click();
  await expect(page).toHaveURL(/#sample-call$/);
  await expect(caption).toContainText("closed shops");
  await expect(clip).toHaveJSProperty("paused", false);
  await page.getByRole("button", { name: "Pause sample call" }).click();
  await expect(clip).toHaveJSProperty("paused", true);
  expect(await clip.evaluate((audio: HTMLAudioElement) => audio.duration)).toBeCloseTo(37.5, 1);
  await page.getByRole("button", { name: "Gate 2" }).click();
  await expect(scene).toHaveAccessibleName(/security guard/);
  await expect(caption).toContainText("black gate");
  await page.getByLabel("Caption language").selectOption("hi");
  await expect(caption).toContainText("काला गेट");
  await expect(clip).toHaveJSProperty("paused", true);
  await page.getByLabel("Caption language").selectOption("en");
  await page.getByText("Transcript", { exact: true }).click();
  await page.getByRole("button", { name: /Press 4/ }).click();
  await expect(caption).toContainText("fourth floor");
  await expect(scene).toHaveAccessibleName(/reception desk/);
  await expect(page.locator(".call-speaker strong")).toHaveText("Pataa");
  await clip.evaluate((audio: HTMLAudioElement) => { audio.currentTime = audio.duration - .5; });
  await expect(scene).toHaveAccessibleName(/lift landing/);
  await expect(caption).toContainText("wait by the lift");
  await page.getByRole("button", { name: "Play sample call" }).click();
  await page.getByRole("button", { name: "Replay sample call" }).click();
  await expect(caption).toContainText("closed shops");
  await expect(scene).toHaveAccessibleName(/Airport Road/);
  expect(liveCalls).toEqual([]);
});

test("lets a visitor preview a stop before playing on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#sample-call");
  const play = page.getByRole("button", { name: "Play sample call" });
  await expect(play).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Gate 2" }).click();
  await expect(page.locator("audio")).toHaveJSProperty("paused", true);
  await expect(page.locator(".call-caption")).toContainText("black gate");
  await play.click();
  await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(9.4);
  await page.locator("audio").evaluate((a: HTMLAudioElement) => { a.currentTime = 16.2; });
  await expect(page.getByRole("button", { name: "Lobby" })).toHaveAttribute("aria-current", "step");
  await expect(page.locator(".call-caption")).toContainText("inside now");
});

test("follows all three steps in both scroll directions on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Pataa home" })).toBeInViewport();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next step" })).toHaveCount(0);
  const chapters = page.locator(".tour-chapters li");
  const previews = ["Save your place", "Record the walk", "Guide a driver"];
  await expect(chapters).toHaveCount(3);
  for (const index of [0, 1, 2, 1, 0]) {
    const chapter = chapters.nth(index);
    await chapter.evaluate((item) => item.scrollIntoView({ block: "center" }));
    await expect(chapter.locator("h2")).toBeInViewport();
    await expect(page.locator(".tour-screen")).toHaveAccessibleName(previews[index]);
    await expect(page.locator(".tour-screen")).toBeInViewport({ ratio: .99 });
  }
});

test("keeps the street light on a dark device and lets mobile visitors explore", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".landing")).toHaveCSS("color-scheme", "light");
  await expect(page.getByRole("button", { name: "Switch theme" })).toHaveCount(0);
  await page.getByRole("button", { name: "Give the scooter a nudge" }).click();
  await expect(page.getByText("Beep beep!")).toBeVisible();
  await page.getByRole("button", { name: "Pet the delivery cat" }).click();
  await expect(page.getByText("Purr…")).toBeVisible();
  await page.getByRole("link", { name: "Sign in to Pataa" }).click();
  await expect(page.locator("html")).toHaveClass("dark");
  await expect(page.getByRole("button", { name: "Switch theme" })).toBeVisible();
});
