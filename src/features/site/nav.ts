export const NAV_LINKS = [
  { href: "/#why", label: "Why Us", footerLabel: "Why CA EliteLube" },
  { href: "/#catalog", label: "Catalog", footerLabel: "Product Catalog" },
  { href: "/#testimonials", label: "Testimonials", footerLabel: "Testimonials" },
] as const;

export function getNavLinks(hasTestimonials: boolean) {
  return NAV_LINKS.filter((link) => hasTestimonials || link.href !== "/#testimonials");
}

export const CONTACT_HREF = "/#contact";

export const PRODUCT_LINKS = [
  { label: "Engine Oils", slug: "engine-oils" },
  { label: "Transmission Fluids", slug: "transmission-fluids" },
  { label: "Coolants", slug: "coolants" },
  { label: "Filters", slug: "filters" },
  { label: "Additives & Chemicals", slug: "additives-chemicals" },
  { label: "Shop Supplies", slug: "shop-supplies" },
] as const;

/** The category's landing page if it is published, otherwise the filtered catalog. */
export function categoryHref(slug: string, published: { slug: string }[]) {
  return published.some((category) => category.slug === slug) ? (`/categories/${slug}` as const) : (`/products?category=${slug}` as const);
}

/**
 * `prefetch` value for a link to a product, category or service-area page. By default a link only
 * loads the App Shell its route shares; those pages are static, so load the whole page instead.
 * Filtered catalog links keep the default because each one would render on the server.
 */
export function pagePrefetch(href: string) {
  return href.startsWith("/products?") ? undefined : true;
}
