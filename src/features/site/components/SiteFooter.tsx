import { cacheLife } from "next/cache";
import Link from "next/link";
import { getLandingLinks } from "@/features/catalog/api";
import { getTestimonials } from "@/features/landing/api";
import { Container } from "@/components/ui/container";
import { BUSINESS_NAME, PARENT_COMPANY_NAME, DESCRIPTION, EMAIL, PHONE_DISPLAY, PHONE_E164 } from "../contact";
import { categoryHref, getNavLinks, pagePrefetch, PRODUCT_LINKS, CONTACT_HREF } from "../nav";
import { Logo } from "./Logo";

const linkClass = "text-sm text-muted-foreground transition-colors hover:text-highlight";

async function getCopyrightYear() {
  "use cache";
  cacheLife("max");
  return new Date().getFullYear();
}

export async function SiteFooter() {
  const [links, testimonials, year] = await Promise.all([getLandingLinks(), getTestimonials(), getCopyrightYear()]);
  return (
    <footer className="border-t-3 border-primary bg-background">
      <Container className="grid gap-10 py-14 md:grid-cols-4">
        <div className="flex max-w-md flex-col gap-4 md:col-span-2">
          <Logo withMark={false} />
          <p className="text-sm text-muted-foreground">A {PARENT_COMPANY_NAME} company.</p>
          <p className="text-sm leading-relaxed text-muted-foreground">{DESCRIPTION}</p>
        </div>
        <nav aria-labelledby="footer-quick-links">
          <h2 id="footer-quick-links" className="mb-4 text-sm font-bold uppercase tracking-label text-foreground">
            Quick Links
          </h2>
          <ul className="flex flex-col gap-2.5">
            {getNavLinks(testimonials.length > 0).map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={linkClass}>
                  {link.footerLabel}
                </Link>
              </li>
            ))}
            <li>
              <Link href={CONTACT_HREF} className={linkClass}>
                Contact Us
              </Link>
            </li>
          </ul>
        </nav>
        <nav aria-labelledby="footer-products">
          <h2 id="footer-products" className="mb-4 text-sm font-bold uppercase tracking-label text-foreground">
            Products
          </h2>
          <ul className="flex flex-col gap-2.5">
            {PRODUCT_LINKS.map(({ label, slug }) => {
              const href = categoryHref(slug, links.categories);
              return (
                <li key={slug}>
                  <Link href={href} prefetch={pagePrefetch(href)} className={linkClass}>
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </Container>
      <div className="border-t border-border">
        <Container className="flex flex-col gap-3 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {year} <span className="text-highlight">{BUSINESS_NAME}</span>. All rights reserved.
            B2B Wholesale Only.
          </p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <a href={`tel:${PHONE_E164}`} className={linkClass}>
              {PHONE_DISPLAY}
            </a>
            <a href={`mailto:${EMAIL}`} className={linkClass}>
              {EMAIL}
            </a>
          </p>
        </Container>
      </div>
    </footer>
  );
}
