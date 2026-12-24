import { expect, test } from "../test";
import { MOCK_URL } from "../env";
import { mockDoc, resetContent, sendWebhook } from "../helpers";
import { CATEGORY_TREE } from "../../studio/scripts/catalog/taxonomy";
import type { CategoryNode } from "../../studio/scripts/catalog/types";
import type { APIRequestContext, Locator, Page } from "@playwright/test";

const unknown = {
  title:
    "Future automotive supplies with a very long category label that must fit within the same square as every other product illustration",
  slug: "future-supplies",
};
const categories = [...CATEGORY_TREE, unknown];

async function seedFallbacks(request: APIRequestContext) {
  const template = await mockDoc(request, "prod-castrol-edge-5w30-4l");
  const docs: Record<string, unknown>[] = [];
  const samples = categories.map((root, index) => {
    let leaf = root;
    function visit(category: CategoryNode, parent?: string, level = 1) {
      docs.push({
        _id: `fallback-category-${category.slug}`,
        _type: "category",
        vertical: "automotive",
        title: category.title,
        slug: { _type: "slug", current: category.slug },
        level,
        ...(parent ? { parent: { _type: "reference", _ref: parent } } : {}),
      });
      leaf = category;
      if (category.children?.[0])
        visit(
          category.children[0],
          `fallback-category-${category.slug}`,
          level + 1,
        );
    }
    visit(root);
    const slug = `fallback-verification-${root.slug}`;
    const doc = {
      ...template,
      _id: `prod-${slug}`,
      title: `Fallback verification ${root.title}`,
      slug: { _type: "slug", current: slug },
      category: { _type: "reference", _ref: `fallback-category-${leaf.slug}` },
      images:
        index % 3 === 0
          ? null
          : index % 3 === 1
            ? []
            : [{ _type: "image", _key: "missing-asset" }],
    };
    docs.push(doc);
    return {
      slug,
      title: doc.title,
      label: leaf.title,
      variant: root === unknown ? "generic" : root.slug,
    };
  });
  const response = await request.post(
    `${MOCK_URL}/v2026-09-01/data/mutate/production`,
    {
      data: { mutations: docs.map((doc) => ({ createOrReplace: doc })) },
    },
  );
  expect(response.ok()).toBe(true);
  await sendWebhook(request, JSON.stringify({ _type: "product" }));
  return samples;
}

async function expectSquare(fallback: Locator) {
  await expect(fallback).toBeVisible();
  const box = await fallback.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.width - box!.height)).toBeLessThanOrEqual(1);
  await expect(fallback.locator("svg")).toHaveAttribute("aria-hidden", "true");
  await expect(
    fallback.getByText("Photo coming soon", { exact: true }),
  ).toBeVisible();
}

async function expectNoOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

for (const width of [1440, 390]) {
  test(`category fallbacks on cards and details at ${width}px`, async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 1000 });
    try {
      const samples = await seedFallbacks(request);
      await page.goto("/products?q=Fallback");
      await expect(page.locator("[data-product-fallback]")).toHaveCount(
        samples.length,
      );
      for (const sample of samples) {
        const card = page
          .locator("article")
          .filter({
            has: page.getByRole("link", { name: sample.title, exact: true }),
          });
        const fallback = card.locator(
          `[data-product-fallback="${sample.variant}"]`,
        );
        await expectSquare(fallback);
        await expect(
          fallback.getByText(sample.label, { exact: true }),
        ).toBeVisible();
        await expect(card.getByRole("img")).toHaveCount(0);
        await testInfo.attach(`card-${sample.variant}-${width}`, {
          body: await fallback.screenshot(),
          contentType: "image/png",
        });
      }
      await expectNoOverflow(page);
      await testInfo.attach(`catalog-${width}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });

      for (const sample of samples) {
        await page.goto(`/products/${sample.slug}`);
        const fallback = page.locator(
          `[data-product-fallback="${sample.variant}"]`,
        );
        await expectSquare(fallback);
        await expect(
          fallback.getByText(sample.label, { exact: true }),
        ).toBeVisible();
        await expectNoOverflow(page);
        await testInfo.attach(`detail-${sample.variant}-${width}`, {
          body: await fallback.screenshot(),
          contentType: "image/png",
        });
      }
    } finally {
      await resetContent(request);
    }
  });
  test(`uploaded photos suppress fallback artwork at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/products");
    const card = page
      .locator("article")
      .filter({ hasText: "Castrol EDGE 5W-30 4L" });
    await expect(
      card.getByRole("img", { name: "Castrol EDGE bottle" }),
    ).toBeVisible();
    await expect(card.locator("[data-product-fallback]")).toHaveCount(0);
    await expectNoOverflow(page);
    await testInfo.attach(`uploaded-photo-card-${width}`, {
      body: await card.screenshot(),
      contentType: "image/png",
    });
    await card
      .getByRole("link", { name: "Castrol EDGE 5W-30 4L", exact: true })
      .click();
    await expect(page.locator("article img")).toHaveAttribute(
      "alt",
      "Castrol EDGE bottle",
    );
    // The listing stays mounted but hidden after the navigation.
    await expect(page.locator("[data-product-fallback]").filter({ visible: true })).toHaveCount(0);
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute(
      "content",
      "Castrol EDGE bottle",
    );
    await expectNoOverflow(page);
    await testInfo.attach(`uploaded-photo-detail-${width}`, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  });
}
