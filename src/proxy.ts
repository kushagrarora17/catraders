import { NextRequest, NextResponse } from "next/server";
import TurndownService from "turndown";
import { NO_CONTENT_SLUG } from "@/features/catalog/static-params";
import { getSiteUrl } from "@/features/site/url";

function quality(accept: string, type: string) {
  const range = accept.split(",").find((part) => part.split(";")[0].trim().toLowerCase() === type);
  if (!range) return 0;
  const q = range.match(/;\s*q\s*=\s*([\d.]+)/i);
  return q ? Number(q[1]) : 1;
}

function varyOnAccept(headers: Headers) {
  const vary = headers.get("Vary");
  if (!vary?.split(",").some((value) => ["accept", "*"].includes(value.trim().toLowerCase()))) {
    headers.set("Vary", vary ? `${vary}, Accept` : "Accept");
  }
}

const acceptedTypes = (request: NextRequest) => request.headers.get("Accept") ?? "";

function requestsMarkdown(request: NextRequest, accept: string) {
  const markdownQuality = quality(accept, "text/markdown");
  return ["GET", "HEAD"].includes(request.method) && !request.headers.has("RSC") && markdownQuality > 0 && markdownQuality >= quality(accept, "text/html");
}

const isHtml = (response: Response) => response.ok && response.headers.get("Content-Type")?.includes("text/html");

const checkedCatalogQuery = ({ pathname, searchParams }: NextRequest["nextUrl"]) =>
  pathname === "/products" && ["category", "page"].some((name) => searchParams.has(name));

const loopbackPort = () => process.env.PORT || "3000";

/**
 * Unknown categories and out-of-range pages must answer 404. With Cache Components the page can't do
 * that itself: its response has started with a 200 by the time it reads the query.
 */
async function missingCatalogPage(url: NextRequest["nextUrl"]) {
  if (!checkedCatalogQuery(url)) return false;
  try {
    const response = await fetch(`http://127.0.0.1:${loopbackPort()}/api/internal/catalog-page${url.search}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    return response.status === 404;
  } catch {
    // The page still renders its not-found UI with a noindex tag.
    return false;
  }
}

export async function proxy(request: NextRequest) {
  if (await missingCatalogPage(request.nextUrl)) {
    // A product page without a product shows the 404 inside the site's header and footer.
    return NextResponse.rewrite(new URL(`/products/${NO_CONTENT_SLUG}`, request.url), {
      status: 404,
      // The same URL works once the category or page exists.
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  return negotiatedPage(request);
}

async function negotiatedPage(request: NextRequest) {
  const next = NextResponse.next();
  varyOnAccept(next.headers);
  const accept = acceptedTypes(request);
  if (!requestsMarkdown(request, accept)) return next;

  // Fetch only the configured origin, with HTML negotiation to avoid re-entering conversion.
  const url = new URL(getSiteUrl());
  url.pathname = request.nextUrl.pathname;
  url.search = request.nextUrl.search;
  let html: Response;
  try {
    html = await fetch(url, {
      headers: { Accept: "text/html" },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return next;
  }
  if (!isHtml(html)) return next;

  return markdownResponse(request, html);
}

async function markdownResponse(request: NextRequest, html: Response) {
  const converter = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
  converter.remove(["script", "style", "nav", "header", "footer"]);
  const markdown = converter.turndown(await html.text());
  const headers = new Headers(html.headers);
  for (const name of ["Content-Length", "Content-Encoding", "Content-Range", "Transfer-Encoding", "ETag", "Last-Modified"]) {
    headers.delete(name);
  }
  headers.set("Content-Type", "text/markdown; charset=utf-8");
  headers.set("Cache-Control", "private, no-store");
  varyOnAccept(headers);
  return new NextResponse(request.method === "HEAD" ? null : markdown, { status: html.status, headers });
}

export const config = {
  matcher: ["/", "/products/:path*", "/categories/:path*", "/service-areas/:path*", "/quote"],
};
