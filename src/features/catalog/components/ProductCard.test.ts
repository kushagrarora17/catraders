import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PRODUCT_LIST_QUERY_RESULT } from "@/sanity/types";
import { ProductCard } from "./ProductCard";

type Product = PRODUCT_LIST_QUERY_RESULT[number];

const product: Product = {
  _id: "product-1",
  title: "Oil Filter",
  slug: "oil-filter",
  sku: "OF-1",
  inStock: true,
  image: null,
  category: { title: "Filters", slug: "filters" },
  categoryRootSlug: "filters",
  attributeLabels: ["Example brand"],
  brandLabels: null,
};

function renderCard(overrides: Partial<Product> = {}, eager = false) {
  return renderToStaticMarkup(createElement(ProductCard, { product: { ...product, ...overrides }, eager }));
}

test("product cards show fallback artwork when an image asset is absent", () => {
  for (const image of [null, { _type: "image" as const, _key: "image-1" }]) {
    const html = renderCard({ image });
    expect(html).toContain('data-product-fallback="filters"');
    expect(html).not.toContain("<img");
    expect(html).toContain('href="/products/oil-filter"');
    expect(html).toContain("OF-1 · Filters");
    expect(html).toContain("Example brand");
    expect(html).toContain("In stock");
  }
});

test("product images use their alt text and lazy loading by default", () => {
  const image: NonNullable<Product["image"]> = {
    _type: "image",
    _key: "image-1",
    asset: { _type: "reference", _ref: "image-abc123-800x800-jpg" },
    alt: "Front of the filter",
  };
  const html = renderCard({ image });
  expect(html).toContain('alt="Front of the filter"');
  expect(html).toContain('loading="lazy"');
  expect(html).not.toContain("data-product-fallback");
});

test("product images fall back to the title for missing or blank alt text and can load eagerly", () => {
  const image: NonNullable<Product["image"]> = {
    _type: "image",
    _key: "image-1",
    asset: { _type: "reference", _ref: "image-abc123-800x800-jpg" },
  };
  for (const alt of [undefined, "", "   "]) {
    const html = renderCard({ image: { ...image, alt } }, true);
    expect(html).toContain('alt="Oil Filter"');
    expect(html).toContain('loading="eager"');
  }
});
