# Storefront flows

Sources: `src/app/(automotive)/`, `src/features/catalog/`, `src/features/landing/`, `src/features/seo/` and `src/proxy.ts`.

- [Customer journey](#customer-journey)
- [Search and filter the catalog](#search-and-filter-the-catalog)
- [Product page](#product-page)
- [Landing page](#landing-page)
- [Category and city guides](#category-and-city-guides)
- [Markdown for AI agents](#markdown-for-ai-agents)
- [Sitemap and robots](#sitemap-and-robots)

## Customer journey

```mermaid
flowchart LR
  HOME["Landing page<br/>/"] --> LIST["Catalog<br/>/products"]
  HOME --> CAT["Category guide<br/>/categories/slug"]
  HOME --> CITY["City guide<br/>/service-areas/slug"]
  HOME --> INQ["Inquiry form<br/>on the landing page"]
  CITY --> CAT
  CAT --> LIST
  CAT --> PROD
  LIST --> PROD["Product page<br/>/products/slug"]
  PROD --> ADD["Add to quote"]
  ADD --> QUOTE["Quote list<br/>/quote"]
  QUOTE --> RFQ(["RFQ reference"])
  INQ --> INQR(["INQ reference"])
```

Quote and inquiry details: [lead flows](leads.md).

## Search and filter the catalog

Values of one attribute are combined with OR, different attributes with AND.

```mermaid
flowchart TD
  A(["Visitor opens /products, searches,<br/>filters or changes page"]) --> URL["Selections travel in the URL:<br/>q, category, available, page, attribute slugs"]
  URL --> P["Parse and clean the parameters<br/>(invalid values are dropped)"]
  P --> F["Fetch in parallel"]
  F --> F1["Category"] & F2["24 products of this page"] & F3["Filter facets with counts"] & F4["Total count"]
  F1 & F2 & F3 & F4 --> C{"In the Next.js data cache?"}
  C -->|"yes"| R
  C -->|"no"| S[("Sanity, published automotive content")] --> R{"Unknown category, or an<br/>empty page after page 1?"}
  R -->|"yes"| NF(["404"])
  R -->|"no"| E{"Any products?"}
  E -->|"yes"| GRID(["Grid with filters and pagination"])
  E -->|"no"| NONE(["No products match these filters"])
```

## Product page

Generated on the first visit, then served from cache until the catalog changes. See [cache refresh](content.md#publish-in-studio-and-refresh-the-site).

```mermaid
flowchart TD
  A(["Visitor opens /products/slug"]) --> C{"Page cached?"}
  C -->|"yes"| SHOW
  C -->|"no"| G["Load the product from Sanity"]
  G --> X{"Published automotive<br/>product found?"}
  X -->|"no"| NF(["404"])
  X -->|"yes"| B["Build images or fallback artwork, stock badge,<br/>attributes, FAQs and structured data"]
  B --> SHOW["Show the product"]
  SHOW --> Q(["Add to quote, even when out of stock"])
```

## Landing page

```mermaid
flowchart LR
  A(["Visitor opens /"]) --> S["Hero with category links,<br/>Why us and Brands"]
  A --> T{"Valid published reviews?"}
  T -->|"yes"| T1["Testimonials"]
  T -->|"no"| T2["Section hidden"]
  A --> V{"Service area with cities?"}
  V -->|"yes"| V1["Service area section with city links"]
  V -->|"no"| V2["Section hidden"]
  V -->|"yes"| F1["Inquiry form: city drop-down plus Others"]
  V -->|"no"| F2["Inquiry form: city text field"]
```

## Category and city guides

```mermaid
flowchart TD
  A(["Visitor opens /categories/slug<br/>or /service-areas/slug"]) --> Q{"Guide complete?<br/>heading, introduction, SEO fields,<br/>3 sections and 4 FAQs"}
  Q -->|"no"| NF(["404, and left out of links and sitemap"])
  Q -->|"yes, category"| C{"Top-level automotive category?"}
  Q -->|"yes, city"| S{"City in the service area list?"}
  C -->|"no"| NF
  S -->|"no"| NF
  C -->|"yes"| CP(["Guide with brands, up to 8 products,<br/>subcategories and city links"])
  S -->|"yes"| SP(["Guide with structured data,<br/>category links and other cities"])
```

## Markdown for AI agents

`src/proxy.ts` handles `/`, `/products`, `/categories`, `/service-areas` and `/quote`.

```mermaid
flowchart TD
  A(["GET or HEAD request"]) --> M{"Accept header prefers<br/>text/markdown over HTML?"}
  M -->|"no"| H(["Normal HTML page"])
  M -->|"yes"| F["Fetch the same page as HTML<br/>from the site's own origin"]
  F --> OK{"HTML returned<br/>within 20 seconds?"}
  OK -->|"no"| H
  OK -->|"yes"| T["Remove navigation, header, footer and scripts,<br/>convert to markdown"]
  T --> R(["text/markdown response, not cached"])
```

## Sitemap and robots

```mermaid
flowchart LR
  S[("Sanity")] --> P["Published products"] & C["Complete category guides"] & L["Complete city guides"]
  P & C & L --> X["/sitemap.xml"]
  FIX["Home and /products"] --> X
  X --> R["/robots.txt points to the sitemap and<br/>disallows /api, /cdn-cgi, /oauth and /quote"]
```
