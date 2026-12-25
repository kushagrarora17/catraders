# Flow diagrams

Mermaid diagrams of every feature and GitHub Actions workflow, drawn from the code. GitHub renders them in place. Update the matching diagram in the same PR as a flow change.

| File | Covers |
| --- | --- |
| [Storefront](storefront.md) | Customer journey, catalog search, product, landing, category and city pages, markdown for agents, sitemap |
| [Leads](leads.md) | Quote list and cart states, quote request, inquiry, abuse checks, emails, daily digest, lead status |
| [UI state](ui-state.md) | Where UI state lives, quote store, saving and restoring the cart, forms, catalog filters |
| [Content](content.md) | Studio publishing and cache refresh, AI content review, guides, bulk scripts |
| [MCP](mcp.md) | OAuth sign-in, operators, tool calls, visibility, CSV import |
| [Analytics](analytics.md) | Event sources, form funnel, hourly snapshot |
| [CI and operations](ci.md) | All 12 workflows and what triggers what |

## System overview

```mermaid
flowchart LR
  CUST(["Customer"]) --> WEB["Next.js website<br/>Azure Web App"]
  ED(["Editor"]) --> STU["Sanity Studio<br/>Netlify"]
  OP(["Operator with an AI client"]) -->|"MCP and OAuth"| WEB
  STU --> SAN[("Sanity content")]
  WEB <--> SAN
  SAN -->|"webhooks"| WEB
  WEB <--> PG[("PostgreSQL<br/>leads, OAuth, audit")]
  WEB --> MAIL["Azure Communication Services<br/>email"]
  WEB --> Q[("Azure queue")] --> FN["Content review worker<br/>Azure Function"]
  FN --> AI["Azure AI Foundry"]
  FN <--> SAN
  WEB --> PH[("PostHog")]
  GH["GitHub Actions"] -->|"deploys and schedules"| WEB
  GH -->|"deploys"| STU
  GH -->|"deploys"| FN
```

Shapes: rounded boxes are starts, ends or people, diamonds are decisions, cylinders are stored data. Dotted arrows are side effects or optional paths.
