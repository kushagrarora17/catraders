/** Matches no document, so its page is a 404. */
export const NO_CONTENT_SLUG = "__none__";

/**
 * Cache Components needs one path per dynamic route to check at build time. Every
 * extra path would show build-time content in a new container until the next Sanity webhook.
 */
export function prerenderedSlug(entries: { slug: string }[]) {
  return [{ slug: entries[0]?.slug ?? NO_CONTENT_SLUG }];
}
