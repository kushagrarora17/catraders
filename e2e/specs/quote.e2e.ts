import type { Page } from "@playwright/test";
import { expect, test } from "../test";
import { expectSubmissionRetry, expectVerificationRequired, loseFirstSubmissionResponse, retryableSubmission } from "../helpers";
import { MOCK_URL } from "../env";

type Item = { productId: string; title: string; sku?: string; slug: string; quantity: number };

const castrol: Item = {
  productId: "prod-castrol-edge-5w30-4l",
  title: "Castrol EDGE 5W-30 4L",
  sku: "CAS-EDGE-5W30-4L",
  slug: "castrol-edge-5w30-4l",
  quantity: 2,
};
const prestone: Item = { productId: "prod-prestone-coolant-4l", title: "Prestone Coolant 50/50 4L", slug: "prestone-coolant-4l", quantity: 1 };
const valvoline: Item = { productId: "prod-valvoline-10w40-4l", title: "Valvoline 10W-40 4L", slug: "valvoline-10w40-4l", quantity: 1 };
const gone: Item = { productId: "prod-discontinued", title: "Discontinued Oil", slug: "discontinued", quantity: 1 };

/** Opens the quote page with a pre-filled cart (the persisted Zustand store). */
async function openWithCart(page: Page, items: Item[]) {
  await page.addInitScript((value) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("automotive-quote-basket", value);
      sessionStorage.setItem("seeded", "1");
    }
  }, JSON.stringify({ state: { items }, version: 0 }));
  await page.goto("/quote");
}

async function fillDetails(page: Page) {
  await page.getByLabel("Name", { exact: true }).fill("Jordan Lee");
  await page.getByLabel("Email").fill("kush-claude@agentmail.to");
  await page.getByLabel("Phone").fill("519-555-0101");
  await page.getByLabel("City").fill("Windsor");
  await page.getByLabel("Business name").fill("Lee Auto Repair");
  await page.getByLabel("Notes (optional)").fill("Deliver Monday");
}

async function submitQuote(page: Page) {
  await fillDetails(page);
  await page.getByRole("button", { name: "Submit quote request" }).click();
}

test("shows a limit error when adding more units to a full quote line", async ({ page }) => {
  await page.goto(`/products/${castrol.slug}`);
  const add = page.getByRole("button", { name: "Add to quote" });
  await page.getByRole("spinbutton").fill("10000");
  await add.click();
  await expect(page.getByRole("link", { name: "Added — view quote" })).toBeVisible();
  await page.getByRole("spinbutton").fill("1");
  await add.click();
  await expect(page.getByRole("alert").filter({ hasText: "including units already in your quote" })).toBeVisible();
  await page.goto("/quote");
  await expect(page.getByLabel(`Quantity for ${castrol.title}`)).toHaveValue("10000");
});

test("recovers an oversized saved cart on a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("/api/availability?**", (route) => {
    const ids = new URL(route.request().url()).searchParams.get("ids")?.split(",") ?? [];
    return route.fulfill({ json: { products: ids.map((id) => ({ id, exists: true, inStock: true })) } });
  });
  await openWithCart(page, [
    { ...castrol, quantity: 10_001 },
    ...Array.from({ length: 50 }, (_, i) => ({ ...prestone, title: `Coolant ${i}`, productId: `coolant-${i}` })),
  ]);
  const submit = page.getByRole("button", { name: "Submit quote request" });
  await expect(page.getByText("Remove products until your quote has 50 or fewer.")).toBeVisible();
  await expect(submit).toBeDisabled();
  await page.getByRole("row", { name: /Coolant 49/ }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Remove products until your quote has 50 or fewer.")).toBeHidden();
  await expect(submit).toBeDisabled();
  await page.getByLabel(`Quantity for ${castrol.title}`).fill("10000");
  await expect(submit).toBeEnabled();
});

for (const edited of [false, true]) test(`retries a ${edited ? "revised" : "matching"} quote after losing the saved response`, async ({ page, request }) => {
  const attempts = await loseFirstSubmissionResponse(page, "/api/quotes");
  await openWithCart(page, [castrol]);
  await submitQuote(page);
  await expect(page.locator("form").getByRole("alert")).toContainText("Network error");
  const submit = page.getByRole("button", { name: "Submit quote request" });
  await expect(submit).toBeEnabled();
  const token = page.locator('[name="cf-turnstile-response"]');
  await expect(token).toHaveValue("e2e-quote");
  await token.evaluate((input: HTMLInputElement) => { input.value = "e2e-quote-refreshed"; });
  if (edited) await page.getByLabel(`Quantity for ${castrol.title}`).fill("7");
  await submit.click();
  await expect(page.getByText(/Your quote request RFQ-.* has been submitted/)).toBeVisible();

  const reference = expectSubmissionRetry(attempts, edited, /^RFQ-\d{4}-\d{5}$/);
  await expect(page.getByText(reference, { exact: true })).toBeVisible();
  await expect.poll(async () => {
    const emails = await (await request.get(`${MOCK_URL}/__emails`)).json() as unknown[];
    return emails.map((email) => JSON.stringify(email)).filter((email) => email.includes(reference));
  }).toEqual(Array(2).fill(expect.stringContaining(`× ${edited ? 7 : 2}`)));
});

test("empty quote links back to the catalog", async ({ page }) => {
  await page.goto("/quote");
  await expect(page.getByText("Your quote is empty.")).toBeVisible();
  await page.getByRole("link", { name: "Browse products" }).click();
  await expect(page).toHaveURL(/\/products$/);
});

test("edits quantities, removes items and submits a quote", async ({ page }) => {
  await openWithCart(page, [castrol, prestone]);

  await expect(page.getByRole("link", { name: "Quote list (2)" })).toBeVisible();
  const qty = page.getByLabel("Quantity for Castrol EDGE 5W-30 4L");
  await qty.fill("5");
  await expect(qty).toHaveValue("5");
  await expect(page.getByRole("row", { name: /Prestone/ })).toContainText("—");

  await page.getByRole("row", { name: /Prestone/ }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("row", { name: /Prestone/ })).toHaveCount(0);

  // Client-side validation first.
  await page.getByRole("button", { name: "Submit quote request" }).click();
  await expect(page.getByText("Name is required")).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveAttribute("aria-invalid", "true");

  await submitQuote(page);
  await expect(page.getByText(/Your quote request RFQ-\d{4}-\d{5} has been submitted/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Quote list", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Continue browsing" }).click();
  await expect(page).toHaveURL(/\/products$/);
});

test("marks out-of-stock products and blocks ones that disappeared", async ({ page }) => {
  await openWithCart(page, [castrol, valvoline, gone]);

  await expect(page.getByRole("row", { name: /Valvoline/ })).toContainText("(out of stock)");
  await expect(page.getByRole("row", { name: /Castrol/ })).not.toContainText("(out of stock)");
  await expect(page.getByText("— No longer available, please remove")).toBeVisible();
  await expect(page.getByText("Remove unavailable products before submitting.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit quote request" })).toBeDisabled();

  await page.getByRole("row", { name: /Discontinued/ }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("button", { name: "Submit quote request" })).toBeEnabled();
});

test("handles products removed before submission", async ({ page }) => {
  // The availability check passes, but the product is gone by the time the quote is submitted.
  await page.route("**/api/availability?**", (route) =>
    route.fulfill({ json: { products: [{ id: gone.productId, exists: true, inStock: true }] } }),
  );
  await openWithCart(page, [gone]);
  await fillDetails(page);
  await page.getByRole("button", { name: "Submit quote request" }).click();

  await expect(page.locator("form").getByRole("alert")).toContainText("Some products are no longer available");
  await expect(page.getByText("— No longer available, please remove")).toBeVisible();
});

test("shows server validation and network errors", async ({ page }) => {
  let calls = 0;
  await page.route("/api/quotes", (route) =>
    ++calls === 1
      ? route.fulfill({
          status: 400,
          json: {
            success: false,
            error: "VALIDATION_FAILED",
            message: "Please correct the highlighted fields.",
            issues: [
              { path: "customer.city", message: "Enter your city" },
              { path: "notes", message: "Too long" },
              { path: "items", message: "Each product may only appear once" },
            ],
          },
        })
      : route.abort(),
  );
  await openWithCart(page, [castrol]);
  await submitQuote(page);
  await expect(page.locator("form").getByRole("alert")).toContainText("Each product may only appear once");
  await expect(page.getByText("Enter your city")).toBeVisible();
  await expect(page.getByText("Too long")).toBeVisible();

  await page.getByRole("button", { name: "Submit quote request" }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("Network error. Please try again.");
});

test("a failing availability check doesn't block the cart", async ({ page }) => {
  await page.route("**/api/availability?**", (route) => route.fulfill({ status: 500, body: "boom" }));
  await openWithCart(page, [castrol]);
  await expect(page.getByRole("button", { name: "Submit quote request" })).toBeEnabled();
});

for (const status of [429, 503]) test(`requires verification and preserves the submission key when retrying after ${status}`, async ({ page }) => {
  const keys = await retryableSubmission(page, "/api/quotes", status);
  await openWithCart(page, [castrol]);
  await fillDetails(page);
  const token = page.locator('[name="cf-turnstile-response"]');
  await expect(token).toHaveValue("e2e-quote");
  await token.evaluate((input: HTMLInputElement) => { input.value = ""; });
  const submit = page.getByRole("button", { name: "Submit quote request" });
  await expectVerificationRequired(page, submit);
  expect(keys).toHaveLength(0);

  await token.evaluate((input: HTMLInputElement) => { input.value = "e2e-quote"; });
  await submit.click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("Please retry.");
  await expect(submit).toBeEnabled();
  await expect(token).toHaveValue("e2e-quote");
  await submit.click();
  await expect(page.getByText(/Your quote request RFQ-\d{4}-\d{5} has been submitted/)).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});

// Next keeps recent pages mounted but hidden, so what one visit left behind must not show on the next.
test("a submitted quote doesn't hide the next one", async ({ page }) => {
  await openWithCart(page, [castrol]);
  await submitQuote(page);
  await expect(page.getByText(/Your quote request RFQ-\d{4}-\d{5} has been submitted/)).toBeVisible();

  await page.getByRole("link", { name: "Continue browsing" }).click();
  await page.getByRole("link", { name: prestone.title, exact: true }).click();
  await page.getByRole("button", { name: "Add to quote" }).click();
  await page.getByRole("link", { name: "Added — view quote" }).click();
  await expect(page.getByLabel(`Quantity for ${prestone.title}`)).toBeVisible();
  await expect(page.getByText(/Your quote request RFQ-/).filter({ visible: true })).toHaveCount(0);

  await page.goBack();
  await expect(page.getByRole("button", { name: "Add to quote" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Added — view quote" }).filter({ visible: true })).toHaveCount(0);
});

test("a quote confirmed after leaving doesn't hide products added since", async ({ page }) => {
  let respond = () => {};
  const held = new Promise<void>((resolve) => (respond = resolve));
  await page.route("**/api/quotes", async (route) => {
    await held;
    await route.continue();
  });
  await openWithCart(page, [castrol]);
  await submitQuote(page);
  await page.getByRole("link", { name: castrol.title, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/products/${castrol.slug}$`));

  const response = page.waitForResponse("**/api/quotes");
  respond();
  await response;
  await expect(page.getByRole("link", { name: "Quote list", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add to quote" }).click();
  await page.getByRole("link", { name: "Added — view quote" }).click();
  await expect(page.getByLabel(`Quantity for ${castrol.title}`)).toBeVisible();
});
