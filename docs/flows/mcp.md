# MCP flows

Sources: `src/app/api/mcp/`, `src/server/mcp/`, `src/app/oauth/`, `src/server/oauth/` and `scripts/manage-mcp-operator.ts`. Every endpoint returns 503 until `MCP_JWT_SECRET` is set.

- [Connect a client](#connect-a-client)
- [Who may sign in](#who-may-sign-in)
- [Refresh a token](#refresh-a-token)
- [Manage operators](#manage-operators)
- [Tool call](#tool-call)
- [Tools and where they write](#tools-and-where-they-write)
- [Show or hide a product or review](#show-or-hide-a-product-or-review)
- [Import products from CSV](#import-products-from-csv)

## Connect a client

```mermaid
sequenceDiagram
  actor O as Operator
  participant C as MCP client
  participant W as Website
  participant DB as PostgreSQL
  participant P as Google or Microsoft

  C->>W: Call /api/mcp without a token
  W-->>C: 401 with the OAuth metadata address
  C->>W: Read /.well-known metadata
  C->>W: POST /oauth/register
  W->>DB: Save the client
  C->>O: Open /oauth/authorize with a PKCE challenge
  W->>W: Check client, redirect address, resource and scope
  O->>W: Continue with Google or Microsoft
  W->>DB: Save a 10 minute login state
  W-->>O: Redirect to the provider with a signed cookie
  O->>P: Sign in
  P-->>W: /oauth/callback with a code
  W->>DB: Use up the login state
  W->>P: Exchange the code, verify the ID token
  W->>DB: Look up the operator allowlist
  alt Not an enabled operator
    W-->>O: 403
  else Allowed
    W->>DB: Save a 5 minute, single-use code
    W-->>C: Redirect back with the code
    C->>W: POST /oauth/token with the PKCE verifier
    W->>DB: Recheck the operator, use up the code
    W-->>C: Access token (1 hour) and refresh token (30 days)
  end
```

## Who may sign in

```mermaid
flowchart TD
  A(["Verified provider identity"]) --> P{"Provider"}
  P -->|"Google"| G{"Email verified and an<br/>enabled operator?"}
  G -->|"no"| NO(["403"])
  G -->|"yes"| D{"Gmail address, or Workspace<br/>domain matches?"}
  D -->|"yes"| OK(["Signed in"])
  D -->|"no"| B{"Issuer and subject<br/>bound to the operator?"}
  B -->|"yes"| OK
  B -->|"no"| NO
  P -->|"Microsoft"| M{"Issuer and subject bound<br/>to an enabled operator?"}
  M -->|"yes"| OK
  M -->|"no"| EN(["403 showing the issuer and subject,<br/>so an admin can bind them"])
```

## Refresh a token

```mermaid
flowchart TD
  A(["POST /oauth/token with a refresh token"]) --> C{"Known client and<br/>valid refresh token?"}
  C -->|"no"| E(["401 or 400: connect again"])
  C -->|"yes"| O{"Operator enabled with<br/>an unchanged revision?"}
  O -->|"no"| REV(["401: access revoked"])
  O -->|"database unavailable"| E503(["503"])
  O -->|"yes"| R["Replace the refresh token,<br/>the old one stops working"]
  R --> OK(["New access and refresh tokens"])
```

## Manage operators

```mermaid
flowchart LR
  A(["Admin runs bun run mcp:operator<br/>with the admin database URL"]) --> C{"Command"}
  C -->|"enroll"| T[("mcp_operators")]
  C -->|"bind-google, bind-microsoft"| T
  C -->|"revoke, restore"| T
  C -->|"list"| L(["Print the operators"])
  T --> R["Database trigger sets a new revision"]
  R --> X(["Existing tokens of that operator stop working"])
```

## Tool call

The operator is checked against the database on every request.

```mermaid
flowchart TD
  A(["Request to /api/mcp"]) --> O{"Origin allowed or absent?"}
  O -->|"no"| E403(["Rejected"])
  O -->|"yes"| T{"Token valid for this resource<br/>and operator still active?"}
  T -->|"no"| E401(["401: client signs in again"])
  T -->|"yes"| K{"Tool type"}
  K -->|"read-only"| R["Read from Sanity or PostgreSQL"] --> OK(["Result"])
  K -->|"write"| AU{"Audit rows saved<br/>as started?"}
  AU -->|"no"| STOP(["Fail: no change was made"])
  AU -->|"yes"| W["Validate and write"]
  W --> S{"Succeeded?"}
  S -->|"no"| F["Audit as failed"] --> ERR(["Error message"])
  S -->|"yes, Sanity content"| C["Refresh the storefront cache through<br/>/api/internal/revalidate"]
  S -->|"yes, request status"| D
  C -->|"refreshed"| D["Audit as completed"]
  C -->|"failed"| WARN["Add a cache warning: do not repeat the write"] --> D
  D --> OK
```

## Tools and where they write

```mermaid
flowchart LR
  subgraph read ["Read-only tools"]
    R1["search_products, get_product,<br/>get_taxonomy"]
    R2["list_reviews"]
    R3["get_service_area"]
    R4["list_requests, get_request"]
  end
  subgraph write ["Write tools, audited"]
    W1["create_product, update_product, set_stock,<br/>set_visibility, import_products_csv"]
    W2["upsert_category, upsert_attribute,<br/>upsert_attribute_value"]
    W3["upsert_review, set_visibility"]
    W4["update_service_area"]
    W5["update_request_status"]
  end
  S[("Sanity")]
  P[("PostgreSQL")]
  S --> R1 & R2 & R3
  P --> R4
  W1 & W2 & W3 & W4 --> S
  W5 --> P
  W1 & W2 -.->|"refresh"| T1["automotive-products"]
  W3 -.->|"refresh"| T2["automotive-testimonials"]
  W4 -.->|"refresh"| T3["automotive-service-area"]
```

## Show or hide a product or review

Nothing is deleted: hidden content is kept as a draft.

```mermaid
flowchart TD
  A(["set_visibility"]) --> F{"Automotive product or<br/>review found?"}
  F -->|"no"| E(["Error"])
  F -->|"yes"| S{"Already in that state?"}
  S -->|"yes"| N(["No change"])
  S -->|"no, show"| P["Publish the draft"]
  S -->|"no, hide"| D["Keep the newest version as a draft,<br/>unpublish it"]
  P & D --> R["Refresh the storefront cache"] --> OK(["Done"])
```

## Import products from CSV

```mermaid
flowchart TD
  A(["import_products_csv"]) --> V{"Readable, has a sku column<br/>and 1 to 500 rows?"}
  V -->|"no"| E(["Error"])
  V -->|"yes"| L["Load taxonomy and products with these SKUs"]
  L --> P["Plan each row"]
  P --> P1["create: new SKU"] & P2["update: changed cells only"] & P3["unchanged"] & P4["error: row skipped"]
  P1 & P2 & P3 & P4 --> D{"dryRun? (default yes)"}
  D -->|"yes"| REP(["Report only, nothing written"])
  D -->|"no"| I["Upload images from public https links<br/>(a failed image skips its row)"]
  I --> T["Write all valid rows, plus missing attribute values<br/>if requested, in one transaction"]
  T --> C["Refresh the storefront cache"]
  C --> REP2(["Report what was written"])
```
