# Lead flows

Sources: `src/features/quote-cart/`, `src/features/inquiry/`, `src/app/api/{quotes,inquiries,availability}/`, `src/server/{quotes,inquiries,email,leads}/` and `src/server/form-abuse.ts`.

- [Build a quote list](#build-a-quote-list)
- [Quote cart states](#quote-cart-states)
- [Submit a quote request](#submit-a-quote-request)
- [Submit an inquiry](#submit-an-inquiry)
- [Spam and abuse checks](#spam-and-abuse-checks)
- [Lead emails](#lead-emails)
- [Daily lead digest](#daily-lead-digest)
- [Lead status](#lead-status)

## Build a quote list

The list lives in the browser's localStorage under `automotive-quote-basket`.

```mermaid
flowchart TD
  A(["Add to quote on a product page"]) --> L{"Within 50 products and<br/>10,000 units per product?"}
  L -->|"no"| ERR["Show the limit message"]
  L -->|"yes"| SAVE["Save in the browser, adding to<br/>the quantity already there"]
  SAVE --> Q["Open /quote"]
  Q --> AV["GET /api/availability for the products"]
  AV --> X{"Every product still exists?"}
  X -->|"no"| REM["Mark it, block submit until removed"]
  X -->|"yes"| FORM(["Fill in details and submit"])
  REM --> FORM
  AV -.->|"out of stock"| OOS["Labelled only, can still be quoted"]
  AV -.->|"check failed"| FORM
```

## Quote cart states

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Empty
  Empty --> Ready: add product
  Ready --> Empty: remove last
  Ready --> Blocked: issue found
  Blocked --> Ready: issues fixed
  Blocked --> Empty: remove last
  Ready --> Submitting: submit
  Submitting --> Ready: failed
  Submitting --> Blocked: product missing
  Submitting --> Submitted: accepted
  Submitted --> Empty: leave page
```

| State | Meaning |
| --- | --- |
| Empty | No products in the list |
| Ready | Products can be added, removed or changed, and the form can be submitted. Out-of-stock products are fine |
| Blocked | Submit is disabled: a product no longer exists, there are over 50 products, or a quantity is invalid |
| Submitting | Details and Turnstile passed in the browser, waiting for the server. A rejection, server error or network error returns to Ready |
| Submitted | The RFQ reference is shown and the list is cleared |

Only the product list is saved in the browser, so a reload or later visit starts in Empty, Ready or Blocked. Details: [UI state and persistence](ui-state.md).

## Submit a quote request

```mermaid
sequenceDiagram
  actor C as Customer
  participant B as Quote form
  participant API as POST /api/quotes
  participant S as Sanity
  participant DB as PostgreSQL
  participant M as Email and PostHog

  C->>B: Submit
  B->>B: Validate fields, require Turnstile token
  B->>API: Quote, token and Idempotency-Key
  API->>API: Rate limits, validation, Turnstile check
  alt Rejected
    API-->>B: 400, 403, 413 or 429 with a message
  else Accepted
    API->>S: Load the products, uncached
    alt A product no longer exists
      API-->>B: 400 UNKNOWN_PRODUCTS, product marked unavailable
    else All products exist
      API->>DB: Save request and items in one transaction
      alt Same Idempotency-Key was saved before
        DB-->>API: Original reference
        API-->>B: 200, no second email
      else New request
        DB-->>API: RFQ reference
        API-->>B: 201 with the reference
        API-)M: After the response: lead emails and lead events
      end
      B->>C: Show the reference and clear the list
    end
  end
```

Titles, SKUs and specifications come from Sanity, not from the browser. An unexpected error returns 500 and is reported to PostHog.

## Submit an inquiry

```mermaid
flowchart TD
  A(["Visitor submits the landing-page form"]) --> V{"Fields valid and<br/>Turnstile completed?"}
  V -->|"no"| FIX["Show errors, focus the first field"] --> A
  V -->|"yes"| P["POST /api/inquiries with an Idempotency-Key"]
  P --> L{"Attempt limit, body size<br/>and JSON fine?"}
  L -->|"no"| REJ(["429, 413 or 400 with a message"])
  L -->|"yes"| H{"Hidden honeypot field filled?"}
  H -->|"yes"| FAKE(["Pretend success, store nothing"])
  H -->|"no"| S{"Validation, Turnstile and<br/>submission limits pass?"}
  S -->|"no"| REJ2(["400, 403 or 429 with a message"])
  S -->|"yes"| D{"Key already saved?"}
  D -->|"yes"| OLD(["200 with the original reference"])
  D -->|"no"| SAVE[("Save in inquiries")]
  SAVE --> OK(["201 with the INQ reference"])
  OK -.->|"after the response"| MAIL["Lead emails and lead events"]
```

## Spam and abuse checks

Shared by both forms, held in memory per app instance. The honeypot applies to inquiries only.

```mermaid
flowchart TD
  A(["Form request"]) --> R1{"Under 60 attempts per minute<br/>across both forms?"}
  R1 -->|"no"| E429(["429 with Retry-After"])
  R1 -->|"yes"| SZ{"Body within limit?<br/>quote 100,000, inquiry 20,000 characters"}
  SZ -->|"no"| E413(["413"])
  SZ -->|"yes"| J{"Valid JSON?"}
  J -->|"no"| E400(["400"])
  J -->|"yes"| HP{"Inquiry honeypot filled?"}
  HP -->|"yes"| FAKE(["Fake success"])
  HP -->|"no"| Z{"Schema valid?"}
  Z -->|"no"| E400
  Z -->|"yes"| T{"Cloudflare Turnstile confirms token,<br/>action and hostname?"}
  T -->|"no"| E403(["403"])
  T -->|"yes"| R2{"In 15 minutes: under 3 for this email<br/>and under 30 in total?"}
  R2 -->|"no"| E429
  R2 -->|"yes"| OK(["Store the lead"])
```

## Lead emails

Sent through Azure Communication Services after the response. The lead is already saved, so an email failure never loses it.

```mermaid
flowchart TD
  A(["New quote or inquiry saved"]) --> C{"Email configured?"}
  C -->|"no"| LOG["Log [email] Failed with the reference"]
  C -->|"yes"| S["Send the customer receipt and, if an internal<br/>address is set, the internal notice"]
  S --> F{"Any failed?"}
  F -->|"yes"| R["Retry the failed ones once"]
  R --> F2{"Still failing?"}
  F -->|"no"| I{"Internal address set?"}
  F2 -->|"no"| I
  F2 -->|"yes"| I2{"Internal address set?"}
  I -->|"yes"| OK(["Done"])
  I -->|"no"| LOG
  I2 -->|"no"| LOG
  I2 -->|"yes"| AL["Email an alert to the internal address"]
  AL -->|"alert failed"| LOG
```

## Daily lead digest

Started by the [lead digest workflow](ci.md#lead-digest).

```mermaid
flowchart TD
  A(["POST /api/cron/lead-digest"]) --> K{"x-cron-secret correct?"}
  K -->|"no"| E401(["401, or 500 if no secret is set"])
  K -->|"yes"| C{"Email and internal<br/>address configured?"}
  C -->|"no"| E503(["503"])
  C -->|"yes"| L{"Got the database lock?"}
  L -->|"no"| RUN(["200, already running"])
  L -->|"yes"| W["Read leads since the last digest,<br/>or the last 24 hours on the first run"]
  W --> S{"Email accepted?<br/>(sent even with zero leads)"}
  S -->|"no"| E502(["502, next run covers the same leads"])
  S -->|"yes"| CUR["Move the cursor forward"] --> OK(["200"])
```

## Lead status

Staff change the status through the MCP tool `update_request_status`. It accepts any status in any order and does not email the customer. This is the intended path:

```mermaid
stateDiagram-v2
  [*] --> pending: form submitted
  pending --> under_review
  under_review --> quoted
  quoted --> closed
  pending --> rejected
  under_review --> rejected
  quoted --> rejected
  closed --> [*]
  rejected --> [*]
```
