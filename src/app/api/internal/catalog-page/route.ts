import type { NextRequest } from "next/server";
import { getCategory, getProductCount } from "@/features/catalog/api";
import { type CatalogFilters, parseCatalogFilters, parseCatalogPage, PRODUCTS_PER_PAGE } from "@/features/catalog/filters";

const categoryExists = async (slug: string | null) => !slug || !!(await getCategory(slug));

/** The first page always exists; without products it says so. */
const pageExists = async (filters: CatalogFilters, page: number) =>
  page === 1 || (await getProductCount(filters)) > (page - 1) * PRODUCTS_PER_PAGE;

/**
 * GET /api/internal/catalog-page?<catalog query> — 204 if /products has that page, else 404.
 * src/proxy.ts asks before the page starts streaming; the answer comes from the catalog cache.
 */
export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams;
  const params = Object.fromEntries([...new Set(query.keys())].map((key) => [key, query.getAll(key)]));
  const filters = parseCatalogFilters(params);
  const exists = await Promise.all([categoryExists(filters.category), pageExists(filters, parseCatalogPage(params))]);
  return new Response(null, { status: exists.every(Boolean) ? 204 : 404 });
}
