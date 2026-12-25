# Analytics flows

Sources: `src/lib/{analytics,useFormAnalytics}.ts`, `src/instrumentation*.ts`, `src/server/{analytics,form-analytics,error-analytics,metrics-snapshot}.ts` and `scripts/azure-metrics.ts`. Definitions and dashboard: [metrics](../metrics.md).

- [Where events come from](#where-events-come-from)
- [Form funnel](#form-funnel)
- [Hourly metrics snapshot](#hourly-metrics-snapshot)

## Where events come from

PostHog capture is off on localhost and when no project token is set. Google Analytics runs only on `caelitelube.com`.

```mermaid
flowchart LR
  subgraph browser ["Browser"]
    B0["Exceptions"]
    B1["Page views"]
    B2["Form funnel events"]
    B3["generate_lead"]
  end
  subgraph server ["Website server"]
    S1["Accepted leads"]
    S2["Lead status changes"]
    S3["Server starts and errors"]
    S4["MCP write audit"]
    S5["Hourly snapshot"]
  end
  subgraph actions ["GitHub Actions"]
    A1["Web deployment completed"]
    A2["Hourly Azure metrics"]
  end
  B0 & B1 & B2 --> PH[("PostHog")]
  S1 & S2 & S3 & S4 & S5 --> PH
  A1 & A2 --> PH
  B1 & B3 --> GA[("Google Analytics")]
```

## Form funnel

The same events cover the quote and inquiry forms.

```mermaid
flowchart TD
  V["form_viewed<br/>form scrolls into view"] --> S["form_started<br/>first change"]
  S --> A["form_submit_attempted"]
  A --> R{"Accepted by the server?"}
  R -->|"no"| F["form_submit_failed<br/>validation, verification, network or server"]
  F --> A
  R -->|"yes, new lead"| L["Server sends form_submitted, plus<br/>quote_item_requested per product"]
  R -->|"yes, new lead"| G["Browser sends generate_lead<br/>to Google Analytics"]
  L --> ST["lead_status_changed<br/>when staff update the lead"]
```

## Hourly metrics snapshot

Started by the [metrics snapshot workflow](ci.md#metrics-snapshot).

```mermaid
flowchart TD
  A(["POST /api/cron/metrics-snapshot"]) --> K{"x-cron-secret correct?"}
  K -->|"no"| E(["401, or 500 if no secret is set"])
  K -->|"yes"| D["Count leads by status and age<br/>in PostgreSQL, without test leads"]
  K -->|"yes"| S["Count AI reviews by status in Sanity"]
  D & S --> C["Add a health check result for each source"]
  C --> P["Send everything to PostHog"]
  P --> OK{"Both reads and<br/>the send succeeded?"}
  OK -->|"yes"| R200(["200"])
  OK -->|"no"| R502(["502"])
```
