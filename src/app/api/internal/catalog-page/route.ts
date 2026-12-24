import type { NextRequest } from "next/server";
import { getCategory, getProductCount } from "@/features/catalog/api";
import { type CatalogFilters, parseCatalogFilters, parseCatalogPage, PRODUCTS_PER_PAGE } from "@/features/catalog/filters";

const categoryExists = async (slug: string | null) => !slug || !!(await getCategory(slug));

const pageExists = async (filters: CatalogFilters, page: number) =>
  page === 1 || (await getProductCount(filters)) > (page - 1) * PRODUCTS_PER_PAGE;

export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams;
  const params = Object.fromEntries([...new Set(query.keys())].map((key) => [key, query.getAll(key)]));
  const filters = parseCatalogFilters(params);
  const exists = await Promise.all([categoryExists(filters.category), pageExists(filters, parseCatalogPage(params))]);
  return new Response(null, { status: exists.every(Boolean) ? 204 : 404 });
}
