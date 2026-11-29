import { expect, test } from "@playwright/test";

test("serves the dashboard manifest and app icons", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ name: "Pataa", start_url: "/", display: "standalone" });
  expect(manifest.icons).toHaveLength(2);

  for (const { src } of manifest.icons) {
    const icon = await request.get(src);
    expect(icon.ok()).toBe(true);
    expect(icon.headers()["content-type"]).toContain("image/png");
  }
});

test("signs in with the hosted development account and opens the local dashboard", async ({ page }) => {
  test.skip(process.env.PATAA_TEST_HOSTED_AUTH !== "1", "Requires the hosted development account");
  const email = process.env.BINDU_DEV_EMAIL;
  const password = process.env.BINDU_DEV_PASS;
  if (!email || !password) throw new Error("Set BINDU_DEV_EMAIL and BINDU_DEV_PASS to run this test.");

  await page.goto("/");
  try {
    await expect(page).toHaveURL(/\/sign-in$/);
    try {
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
    } catch {
      throw new Error("Could not fill the development sign-in form.");
    }
    await page.getByRole("button", { name: "Sign in with email" }).click();
    await expect(page.getByRole("heading", { name: "Places" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Places" })).toBeVisible();
    await page.getByText("Sample Route · Diamond District", { exact: true }).click();
    await expect(page.getByText("Fourth-floor lift landing", { exact: true })).toBeVisible();
  } finally {
    const account = page.getByText("Account", { exact: true });
    if (await account.isVisible()) {
      await account.click();
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(/\/sign-in$/);
    }
  }
});
