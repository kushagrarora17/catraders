import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";
import { SEO_CITY_QUERY } from "@/features/seo/queries";
import type { SEO_CITY_QUERY_RESULT } from "@/sanity/types";
import { client } from "@/sanity/client";
import type { SERVICE_AREA_QUERY_RESULT, TESTIMONIALS_QUERY_RESULT } from "@/sanity/types";
import { SERVICE_AREA_QUERY, TESTIMONIALS_QUERY } from "./queries";

/** Kept until the tag expires it. The query and its parameters are the cache key. */
async function cachedFetch<T>(tag: string, query: string, params: Record<string, unknown> = {}): Promise<T> {
  "use cache";
  cacheLife("max");
  cacheTag(tag);
  return client.fetch<T>(query, params);
}

const testimonialSchema = z.object({
  name: z.string().trim().min(1),
  quote: z.string().trim().min(1),
  role: z.string().nullish(),
  city: z.string().nullish(),
  rating: z.number().int().min(1).max(5),
});

/** Cache tag for landing-page reviews; revalidated by the Sanity webhook. */
export const TESTIMONIALS_TAG = "automotive-testimonials";

export async function getTestimonials() {
  const testimonials = await cachedFetch<TESTIMONIALS_QUERY_RESULT>(TESTIMONIALS_TAG, TESTIMONIALS_QUERY);
  return testimonials.filter((review) => testimonialSchema.safeParse(review).success);
}

/** Cache tag for the service-area section; revalidated by the Sanity webhook. */
export const SERVICE_AREA_TAG = "automotive-service-area";

export function getServiceArea() {
  return cachedFetch<SERVICE_AREA_QUERY_RESULT>(SERVICE_AREA_TAG, SERVICE_AREA_QUERY);
}

export function getCityLanding(slug: string) {
  return cachedFetch<SEO_CITY_QUERY_RESULT>(SERVICE_AREA_TAG, SEO_CITY_QUERY, { slug });
}
