import { expect, test } from "@playwright/test";

test("switches and remembers the theme on a phone", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Pataa" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass("light");
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await page.goto("/sign-in?preview=1");
  await expect(page.getByLabel("Email", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  const googleButton = page.getByRole("button", { name: "Sign in with Google" });
  await expect(googleButton.locator("img")).toHaveAttribute("src", "/google-g.png");
  await expect(googleButton).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(googleButton).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Switch theme" }).click();
  await expect(page.locator("html")).toHaveClass("dark");
  await expect(googleButton).toHaveCSS("background-color", "rgb(19, 19, 20)");
  await page.reload();
  await expect(page.locator("html")).toHaveClass("dark");
});
