import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CATEGORY_TREE } from "../../../../studio/scripts/catalog/taxonomy";
import { CategoryArtwork, categoryArtwork } from "./category-artwork";
import { ProductImageFallback } from "./ProductImageFallback";

test("every catalog root has distinct category artwork", () => {
  const rendered = CATEGORY_TREE.map(({ slug }) => {
    const variant = categoryArtwork(slug);
    expect(slug).toBe(variant);
    return renderToStaticMarkup(createElement(CategoryArtwork, { variant }));
  });
  expect(new Set(rendered).size).toBe(CATEGORY_TREE.length);
});

test("legacy engine oil categories share the engine oil illustration", () => {
  expect(categoryArtwork("engine-oil")).toBe("engine-oils");
});

test("unknown and missing categories use generic artwork", () => {
  for (const slug of [
    undefined,
    null,
    "",
    "future-category",
    "constructor",
    "__proto__",
  ]) {
    expect(categoryArtwork(slug)).toBe("generic");
  }
});

test("fallback labels stay readable while artwork is decorative", () => {
  const html = renderToStaticMarkup(
    createElement(ProductImageFallback, { category: "Oil Filters", categoryRootSlug: "filters" }),
  );
  expect(html).toContain('data-product-fallback="filters"');
  expect(html).toContain('aria-hidden="true"');
  expect(html).toContain("Oil Filters");
  expect(html).toContain("Photo coming soon");
  expect(html).not.toContain("<img");
  expect(
    renderToStaticMarkup(createElement(ProductImageFallback, { category: "   " })),
  ).toContain("Automotive supplies");
});
