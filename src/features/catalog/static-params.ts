export const NO_CONTENT_SLUG = "__none__";

export function prerenderedSlug(entries: { slug: string }[]) {
  return [{ slug: entries[0]?.slug ?? NO_CONTENT_SLUG }];
}
