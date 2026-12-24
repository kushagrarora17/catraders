import { expect, test } from "../test";

test("home page renders", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

// A sandboxed optimizer that fails to start still answers 200, with the original PNG.
test("images are optimized to WebP", async ({ page, request }) => {
  await page.goto("/");
  const src = await page.getByRole("img", { name: "Mobil" }).first().getAttribute("src");
  expect(src).toContain("/_next/image?");

  const response = await request.get(src!, { headers: { accept: "image/avif,image/webp,*/*" } });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/webp");
});
