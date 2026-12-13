import { test, expect } from "@playwright/test";

test("home page renders auth and theme shortcut", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Nightiex Reader")).toBeVisible();
  await expect(page.getByRole("button", { name: /light|dark/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /sign in|register/i })).toBeVisible();
});