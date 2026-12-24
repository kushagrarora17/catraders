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

export function categoryHref(slug: string, published: { slug: string }[]) {
  return published.some((category) => category.slug === slug) ? (`/categories/${slug}` as const) : (`/products?category=${slug}` as const);
}

export function pagePrefetch(href: string) {
  return href.startsWith("/products?") ? undefined : true;
}
