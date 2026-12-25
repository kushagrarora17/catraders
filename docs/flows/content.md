# Content flows

Sources: `studio/`, `src/app/api/webhooks/`, `src/server/content-review/`, `workers/content-review/` and `scripts/publish-landing-pages.ts`. Changes made through MCP: [MCP flows](mcp.md).

- [Publish in Studio and refresh the site](#publish-in-studio-and-refresh-the-site)
- [AI content review](#ai-content-review)
- [Publish category and city guides](#publish-category-and-city-guides)
- [Bulk catalog scripts](#bulk-catalog-scripts)

## Publish in Studio and refresh the site

```mermaid
flowchart TD
  A(["Editor publishes in Sanity Studio"]) --> S[("Sanity")]
  S --> W["Signed webhook: POST /api/webhooks/sanity"]
  W --> SIG{"Signature valid?"}
  SIG -->|"no"| E(["401, or 500 if no secret is set"])
  SIG -->|"yes"| T{"Document type"}
  T -->|"product, category, attribute, attributeValue"| C["Expire automotive-products"]
  T -->|"testimonial"| R["Expire automotive-testimonials"]
  T -->|"serviceArea, serviceAreaLandingPage"| V["Expire automotive-service-area"]
  T -->|"anything else"| N(["No change"])
  C & R & V --> NEXT(["The next visitor gets fresh content"])
```

## AI content review

Reviews never change the catalog or block publishing.

```mermaid
flowchart TD
  A(["Editor saves a draft or publishes a product,<br/>category, attribute or value"]) --> W["Signed webhook:<br/>POST /api/webhooks/content-review"]
  W --> EN{"Reviews enabled and<br/>signature and event valid?"}
  EN -->|"no"| X(["Not queued"])
  EN -->|"yes"| Q[("Azure queue, 60 second delay")]
  Q --> WK["Azure Function worker takes the job"]
  WK --> TYPE{"Is it a product?"}
  TYPE -->|"no: category, attribute or value"| FAN["Queue every affected product"] --> Q
  TYPE -->|"yes"| IDLE{"Unchanged for 60 seconds?"}
  IDLE -->|"no"| Q
  IDLE -->|"yes"| CLAIM{"Same content already reviewed,<br/>or review in progress?"}
  CLAIM -->|"yes"| DONE(["Nothing to do"])
  CLAIM -->|"no"| RES["Azure AI Foundry: research<br/>manufacturer sources on the web"]
  RES --> REV["Azure AI Foundry: review the text"]
  REV --> VAL["Check findings against content and sources,<br/>downgrade unproven claims to unverified"]
  VAL --> LAT{"Content changed meanwhile?"}
  LAT -->|"no"| SAVE["Save the findings"] --> TAB(["Studio shows them in the AI review tab"])
  LAT -->|"yes"| OUT["Mark outdated and queue again"] --> Q
  RES & REV & VAL -.->|"error"| FAIL["Mark failed in Studio"]
  FAIL -->|"up to 4 attempts in total"| Q
  FAIL -->|"after the last attempt"| POISON(["Poison queue"])
```

## Publish category and city guides

```mermaid
flowchart TD
  A(["Run scripts/publish-landing-pages.ts"]) --> L["Load top-level categories,<br/>service cities and existing guides"]
  L --> V{"Cities set, categories match<br/>and guides complete?"}
  V -->|"no"| E(["Stop with an error"])
  V -->|"yes"| P["Plan: skip pages with a draft, and existing<br/>pages unless --update-existing"]
  P --> D{"--apply given?"}
  D -->|"no"| DRY(["Dry run: print the summary"])
  D -->|"yes"| W["Write the guides to Sanity"]
  W --> R["Refresh catalog and service-area caches"]
  R --> OK(["Pages are live"])
```

## Bulk catalog scripts

```mermaid
flowchart LR
  A(["bun run seed"]) --> S1["Create sample documents<br/>whose slug is missing"] --> S[("Sanity")]
  B(["bun run upload-products"]) --> D{"UPLOAD_WRITE=1?"}
  D -->|"no"| DRY(["Validate and show changes"])
  D -->|"yes"| S2["Create or replace the<br/>wholesale catalog"] --> S
```
