# CA Traders — Automotive Marketplace & Quote Engine

**Proprietary — all rights reserved.** This repository is public for viewing and inspection. Commercial and non-commercial reuse, execution, modification, redistribution, and deployment require prior written permission from the applicable copyright owners, subject to the exceptions in [LICENSE](LICENSE). Public visibility does not grant an open-source license. GitHub's platform rights and third-party licenses remain applicable; this notice does not technically prevent cloning or downloading.

A content-driven catalog of automotive fluids (engine oils, coolants, …). The landing page (`/`) markets the wholesale business and takes general inquiries; customers can also browse the catalog, add products to a quote cart and submit a Request for Quote (RFQ). The spec is in [TRD.md](TRD.md).

Planning, delivery, releases, and incident handling follow the [project lifecycle](docs/lifecycle.md). See [CONTRIBUTING.md](CONTRIBUTING.md) for the issue and PR workflow and [SECURITY.md](SECURITY.md) for private vulnerability reporting. [Flow diagrams](docs/flows/README.md) show how each feature and CI job works.

| Layer | Tech |
| --- | --- |
| Web app | Next.js 16 (App Router, `standalone` output), React 19, Tailwind CSS 4 (semantic tokens + CVA) |
| Content | Sanity (standalone Studio in [`studio/`](studio)), project `51ngrb7a`, dataset `production` |
| Quote cart | Zustand + `persist` (localStorage key `automotive-quote-basket`) |
| RFQ + inquiry storage | PostgreSQL (Azure Database for PostgreSQL in prod) via Drizzle ORM |
| Email | Azure Communication Services |
| Tooling | Bun 1.4 (package manager / scripts / tests), Node ≥ 24 (runtime), Podman or Docker |

## Project layout

```
src/
  app/(automotive)/        # automotive route group: theme + pages (/, /products, /products/[slug], /quote)
  app/api/                 # quotes, inquiries, availability, webhooks/sanity, health
  app/{robots,sitemap,opengraph-image}.ts(x)  # SEO metadata routes (use SITE_URL)
  components/ui/           # design-system primitives (Button/buttonVariants, Container, Field, SectionHeading)
  lib/                     # cn() and shared zod helpers
  features/site/           # header, footer, nav, contact constants (phone/email/hours live in contact.ts)
  features/landing/        # landing-page sections, brand logos, JSON-LD
  features/inquiry/        # landing-page inquiry form + zod schema
  features/catalog/        # GROQ queries, cached fetchers, filter parsing, catalog UI
  features/quote-cart/     # Zustand store, zod request schema, cart + form components
  server/db/               # Drizzle schema + pg pool
  server/quotes/           # RFQ service, repository, reference numbers, emails
  server/inquiries/        # inquiry repository + emails
  server/email/            # shared Azure Communication Services sender
  sanity/                  # client, image URLs, generated types (TypeGen)
  styles/themes/           # per-vertical CSS tokens (dark default + [data-surface="light"] sections)
studio/                    # Sanity Studio (own package.json)
drizzle/                   # SQL migrations (generated)
docker/Dockerfile          # multi-stage standalone image
```

## Content model

- **Category**: a three-level tree (L1 → L2 → L3). Each category has an explicit `level`, and L2 and L3 categories point to a `parent` exactly one level above them.
- **Attribute**: a filterable dimension such as Viscosity Grade, Pack Size, Specification or Coolant Technology. Its slug becomes the catalog URL filter key (`/products?viscosity=5w-30`). `allowMultiple` permits several values per product, which suits specs and approvals.
- **Attribute Value**: an allowed value of an attribute (`5W-30`, `4 L`, `API SP`).
- **Product**: `title`, `slug`, `sku`, `category` (a reference), `attributeValues` (references), `inStock`, `images` and `description`. Each pack size is its own product/SKU.
- **Review** (`testimonial`): `quote`, `name`, `role`, `city`, `rating` and `sortOrder`. Shown in the landing-page Testimonials section, which is hidden when there are none.
- **Service area** (`serviceArea`, a singleton): `region`, `description` and `cities`. Drives the landing-page Service Area section (hidden until it exists) and the inquiry form's City drop-down, which lists the cities A–Z with "Others" last for a free-text city. The cities are also the `areaServed` of the landing page's LocalBusiness structured data.
- **Stock**: out-of-stock products stay visible with a badge and can still be quoted. They're marked "(out of stock)" in the quote list and in the quote emails.

Each document carries a `vertical` field (automotive, baby or home). Every web query filters on `vertical == "automotive"`.

## Local development

Prerequisites: Node 24 (`.nvmrc`), Bun 1.4.4, and Podman or Docker.

```bash
bun install
```

```bash
cp .env.example .env.local
```

```bash
bun run db:up
```

```bash
bun run db:migrate
```

```bash
bun run dev
```

`db:up` starts `postgres:17-alpine` as the container `catraders-postgres`. For Docker, set `CONTAINER_CLI=docker`. The site runs at http://localhost:3000.

### Sanity Studio

```bash
cd studio && bun install
```

```bash
bunx sanity login
```

```bash
bun run studio:dev
```

The Studio runs at http://localhost:3333. `sanity login` is a one-time step, and seeding and deploys need it.

To load sample categories, attributes and products (the script is idempotent):

```bash
bun run seed
```

Other Studio tasks, run from `studio/`:

| Command | Purpose |
| --- | --- |
| `bun run deploy` | Sanity hosting CLI; production Studio releases use the Netlify workflow below |
| `bun run deploy-schema` | Deploy the schema to the Content Lake (for MCP/agents) |
| `bun run typegen` | Regenerate `src/sanity/types.ts` after changing schemas or queries |
| `bun run validate` | Validate the schema |

The web app reads Sanity on the server only, so no CORS origin is needed for it.

## Scripts

| Script | What it does |
| --- | --- |
| `bun run dev` / `build` / `start` | Next.js |
| `bun run analyze` | Production build that also writes a bundle report to `.next/diagnostics/analyze`. View it with `bunx serve .next/diagnostics/analyze` |
| `bun run lint` / `typecheck` | ESLint / `tsc` (after `next typegen`) |
| `bun run test` | `bun test` with `.env.local` loaded. The Postgres integration tests run when `DATABASE_URL` is set. |
| `bun run test:e2e` | Playwright end-to-end tests (`e2e/`) against a coverage build of the app (run as the standalone server the Docker image ships), a mock Sanity API and the Postgres in `E2E_DATABASE_URL` (default: the local `db:up` container). Fails under 85% line coverage of `src/`; report in `coverage/e2e/index.html`. First run `bunx playwright install chromium`. |
| `bun run db:up` / `db:down` | Start or stop local Postgres (Podman) |
| `bun run db:generate` | Create a migration from `src/server/db/schema.ts` |
| `bun run db:migrate` | Apply pending migrations to `DATABASE_URL` (`scripts/migrate.ts`; the deploy workflow runs the same command) |
| `bun run studio:dev` / `typegen` / `seed` | Studio shortcuts |

## Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `SANITY_PROJECT_ID` / `SANITY_DATASET` | no | Default to `51ngrb7a` / `production` |
| `SANITY_API_READ_TOKEN` | no | Only needed if the dataset becomes private |
| `SANITY_WEBHOOK_SECRET` | yes | Must match the secret on the Sanity webhook |
| `DATABASE_URL` | yes | For Azure, append `?sslmode=verify-full` |
| `AZURE_COMMUNICATION_CONNECTION_STRING` | prod | If unset, lead mail is not sent and `[email] Failed` is logged with the lead id |
| `EMAIL_SENDER_ADDRESS` | prod | A verified ACS sender, e.g. `DoNotReply@<id>.azurecomm.net` |
| `QUOTE_NOTIFICATION_EMAIL` | prod | Internal inbox for new RFQs, inquiries, send-failure alerts, and the daily digest |
| `TURNSTILE_SECRET_KEY` | prod | Server-side Cloudflare Turnstile verification; missing configuration fails closed in production. Azure references Key Vault secret `turnstile-secret-key` |
| `TURNSTILE_SITE_KEY` | prod | Public widget key, paired with the secret; Terraform sets the production key |
| `CRON_SECRET` | prod | Authenticates `POST /api/cron/lead-digest` and `POST /api/cron/metrics-snapshot` (`x-cron-secret`). Terraform stores it in Key Vault as `cron-secret` and sets this app setting to that reference. The GitHub Actions repository secret `CRON_SECRET` must be the same value |
| `SITE_URL` | prod | Public URL for canonical links, Open Graph, `sitemap.xml` and `robots.txt`. Defaults to `http://localhost:3000` |
| `MCP_JWT_SECRET` | for MCP | At least 32 characters; signs MCP access tokens |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | for MCP | Google OAuth web app credentials |
| `MICROSOFT_OAUTH_CLIENT_ID` / `MICROSOFT_OAUTH_CLIENT_SECRET` | for MCP | Microsoft identity platform credentials |
| `SANITY_API_WRITE_TOKEN` | for MCP | Sanity **Editor** token; the MCP catalog and review tools fail without it |

In Azure, Terraform (`iac/app`) sets these as App Settings. The secrets are Key Vault references. `CRON_SECRET` is the reference to Key Vault secret `cron-secret`, which Terraform generates and does not store in state. After apply, copy that value to the GitHub Actions repository secret `CRON_SECRET` (`terraform output lead_digest` prints the read command). The repository secret and the Key Vault value must match. Do not commit the value. The web app's `DATABASE_URL` is `@Microsoft.KeyVault(SecretUri=https://<vault>.vault.azure.net/secrets/database-url-app)` (role `catraders_app`). Migrations use the admin secret `database-url`. The web app's managed identity resolves the references.

## Caching and revalidation

Catalog reads use `fetch` with `cache: 'force-cache'` and the tag `automotive-products` (see `src/features/catalog/api.ts`). They read from the Sanity API, not the CDN, so a revalidation never re-caches stale CDN data.

- `/` is prerendered at build time, so the build needs network access to Sanity.
- Product pages are generated on their first request and then cached (ISR).
- `/products` renders per request from the cached data.

Create a webhook at [sanity.io/manage](https://www.sanity.io/manage/project/51ngrb7a) → API → Webhooks:

| Setting | Value |
| --- | --- |
| URL | `https://<your-host>/api/webhooks/sanity` |
| Dataset | `production` |
| Trigger on | Create, Update, Delete |
| Filter | `_type in ["product", "category", "attribute", "attributeValue", "testimonial", "serviceArea", "serviceAreaLandingPage"]` |
| Projection | `{_type, vertical}` |
| Secret | Same value as `SANITY_WEBHOOK_SECRET` |

The route checks the `sanity-webhook-signature` HMAC and then calls `revalidateTag(tag, { expire: 0 })`, where `tag` is `automotive-products` for catalog types, `automotive-testimonials` for reviews and `automotive-service-area` for the service area.

> **Scaling out:** Next's data cache is per instance. If the app runs on more than one instance, revalidation only reaches the instance that got the webhook. Before scaling out, configure a shared [`cacheHandler`](https://nextjs.org/docs/app/api-reference/config/next-config-js/incrementalCacheHandlerPath), e.g. Redis.

## API

### Public submission abuse policy (`POST /api/quotes`, `POST /api/inquiries`)

Issue #70 triage: **high impact / P1 / small**. Unbounded public requests can pollute leads and consume transactional email capacity. Dependencies: existing Turnstile configuration, correct `SITE_URL` hostname, and the current single-worker deployment. No new service or database migration is required.

Both routes validate their schemas and verify Turnstile server-side before saving leads or scheduling email. Verification requires success, the matching form action (`quote` or `inquiry`) and the `SITE_URL` hostname; missing production configuration, expired/replayed tokens and verification outages fail closed with `403 VERIFICATION_FAILED`. Unconfigured development bypasses verification. Inquiries also silently discard the hidden `website` honeypot with a synthetic success response; quotes rely on Turnstile. Existing decoded-body limits remain 100,000 characters for quotes and 20,000 for inquiries.

Both routes share these sliding-window limits **per application process** (`src/server/form-abuse.ts`):

| Control | Limit | Charged when |
| --- | --- | --- |
| Attempts | 60 per minute | Before reading the body, including malformed, honeypot and failed verification requests |
| Verified submissions | 30 per 15 minutes | After schema and bot verification, before catalog/database/email work |
| Recipient | 3 per 15 minutes | Same email across either form, trimming whitespace and ignoring case |

These conservative starting limits allow normal requests and a few retries while bounding lead/email work. Verified reservations include idempotent retries, unavailable products and downstream failures; retries still retain existing deduplication semantics. Rejections do not extend the blocked window or consume verified capacity. The recipient queue holds only an HMAC of the normalized email with a random process-local key, expires entries after 15 minutes and is bounded to 30 entries. No IP headers are trusted, so forged forwarding headers cannot bypass the aggregate controls; shared networks do not share a per-IP quota. Email aliases are distinct recipients, but still consume the aggregate quota.

Limits return `429 RATE_LIMITED`, `Cache-Control: no-store`, integer `Retry-After` seconds and a safe wait message, without echoing customer data. Wait that interval and resubmit with fresh Turnstile verification. Both forms preserve input on errors and remount the widget after each request; the quote cart and idempotency key survive retries. A window expires automatically without an operator reset.

**Monitoring and operations:** count `[form-abuse]` logs by `form` and `outcome`: `attempt_limit`, `submission_limit`, `recipient_limit`, `verification_failed`, `honeypot`, `admitted`. These events contain no email, IP, token, body or recipient hash. `admitted` means reserved capacity, not successful persistence; correlate aggregate HTTP 201/200/403/429/5xx counts and existing `[email] Failed` events to assess delivery. Alert on sustained 429s over 5 minutes, a spike in verification failures, or any email failures; investigate Turnstile analytics and provider health before increasing limits. Never add request bodies or customer identifiers to abuse dashboards.

For false positives, let the window expire, offer the existing phone contact, and tune the constants through a reviewed release. For verification failures, check the configured site/secret pair, hostname allowlist and `SITE_URL`, and restore provider connectivity; do not disable production verification. During active abuse, use edge/WAF rules for these two POST paths or temporarily block them while keeping phone contact available. Enable/tune edge controls through the normal infrastructure review process. Restarting a process resets all quotas and is not an abuse mitigation. Multiple workers/instances multiply the limits: deploy an atomic shared limiter or enforced edge quotas **before scaling out**. An attacker can exhaust the shared attempt quota and temporarily delay legitimate users; this application guard is not DDoS protection. Existing body checks buffer the body before rejecting oversize input, so ingress request-size/time limits remain necessary for transport-level attacks.

### `POST /api/quotes`

The request body is the TRD's shape without vehicle `specs`. Items are `{ productId, title, sku?, quantity }`.

- The body is validated with zod (`src/features/quote-cart/schema.ts`).
- Products are re-checked in Sanity: they must exist and be in the automotive vertical. Each item's stock status at submission is kept in its specifications snapshot. Canonical titles and SKUs are stored, not the ones the client sent.
- The request and its items are inserted in one transaction.
- Emails are sent after the response. The customer receipt and the internal notice are each retried once. If either still fails, `QUOTE_NOTIFICATION_EMAIL` gets a short alert with the lead type, public id (`RFQ-…` or `INQ-…`), timestamp, and customer contact. The same path covers landing-page inquiries. If that alert cannot be sent, the server logs `[email] Failed` and the reference number, without the message body or the connection string.

| Status | Meaning |
| --- | --- |
| `201` | `{ success: true, referenceNumber: "RFQ-2026-90214", message }` |
| `400` | `INVALID_JSON`, `VALIDATION_FAILED` (with `issues`) or `UNKNOWN_PRODUCTS` (with `productIds`) |
| `413` | The body is larger than 100 KB |

### Other endpoints

- `GET /api/availability?ids=a,b` returns the current stock status of cart items. The cart uses it to flag items that were removed or went out of stock.
- `POST /api/webhooks/sanity` triggers revalidation (see above).
- `GET /api/health` is the liveness probe.
- `POST /api/cron/lead-digest` emails the daily lead digest. The caller must send header `x-cron-secret` equal to `CRON_SECRET`. The summary covers RFQs and inquiries saved since the previous digest that was actually emailed, or the last 24 hours on the first run. It is sent even when the count is zero.
- `POST /api/cron/metrics-snapshot` sends lead backlog, content review and dependency readings to PostHog, with the same header. It returns 502 if a source or the send fails. See [docs/metrics.md](docs/metrics.md).

## Deployment

Build and run the image locally (works with Podman or Docker):

```bash
podman build -f docker/Dockerfile -t automotive-site .
```

```bash
podman run --rm -p 3000:3000 --env-file .env.local automotive-site
```

Inside a container, `localhost` in `DATABASE_URL` refers to the container itself. Use `host.containers.internal` (Podman) or `host.docker.internal` (Docker) to reach the database on the host.

Azure infrastructure is defined in Terraform under [`iac/`](iac). It covers App Service, ACR, Postgres, Key Vault, Communication Services, Log Analytics and the GitHub OIDC identity. See [iac/README.md](iac/README.md) for first-time setup.

GitHub Actions:

- **`.github/workflows/ci.yml`** runs on pull requests, on pushes to `main`, and on `workflow_dispatch`:
  - lint, typecheck, migrations and tests against a Postgres service, then the build;
  - `bun run analyze`, with client asset sizes per route in the job summary and the interactive report in the `bundle-report` artifact (unzip it and open it with `bunx serve <folder>`);
  - a check that `src/server/db/schema.ts` and the committed migrations agree, so a schema change can't merge without its migration;
  - Studio schema validation, the Studio build, and a check that the committed TypeGen output is current;
  - `terraform fmt` and `validate` for both IaC stacks.
- **`.github/workflows/azure-deploy.yml`** releases `main` after CI has passed for that commit. It logs in to Azure with **OIDC** (no stored secrets), builds the image and pushes it to ACR, **applies pending database migrations**, and only then deploys the image. The image is tagged with the commit SHA CI validated, and the job checks that SHA out.

  PRs start as drafts and are merged manually after checks, review, and explicit owner approval. Auto-merge is disabled for owner and dependency PRs. A merge to `main` starts CI, which calls this reusable workflow after its checks pass and deploys the same validated SHA. If `main` has moved on by the time deploy starts, the older SHA is skipped.

  **Run workflow** on the deploy workflow redeploys the tip of `main` by hand. To put an earlier version back, use **Roll back production** (`.github/workflows/rollback.yml`); see [the runbook](docs/lifecycle.md#roll-back-a-component). Deploys then stay stopped until the `deploy-hold` label is removed from the incident.

  It needs two sets of values from Terraform (see [iac/README.md](iac/README.md)):

  - **`production` environment secrets:** `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`. They're masked in the public logs.
  - **Repository variables:** `AZURE_RESOURCE_GROUP`, `AZURE_WEBAPP_NAME`, `ACR_NAME`, `ACR_LOGIN_SERVER`, plus `AZURE_POSTGRES_SERVER`, `AZURE_KEY_VAULT_NAME` and `AZURE_DATABASE_URL_SECRET` for migrations. The job is skipped until the first four are set, and fails with a clear message if the migration ones are missing.

  Deploy runs for CI on this repository's `main` (a push, or the Dependabot follow-up dispatch) and for a manual run of `refs/heads/main`. Fork pull-request CI never reaches the deploy job, including a fork branch named `main`.

- **`.github/workflows/postgres-firewall-drift.yml`** runs daily and on demand. It compares the web app's possible outbound IPs with the Postgres `webapp-*` firewall rules and fails if they differ. It only reads. See [iac/README.md](iac/README.md).
- **`.github/workflows/lead-digest.yml`** runs daily at 12:30 UTC (07:30 America/Toronto in EST, 08:30 in EDT) and on demand. It POSTs to `SITE_URL` (or `https://<AZURE_WEBAPP_NAME>.azurewebsites.net`) `/api/cron/lead-digest` with the `CRON_SECRET` repository secret. The job is skipped until `SITE_URL` or `AZURE_WEBAPP_NAME` is set, and it fails if `CRON_SECRET` is missing.
- **`.github/workflows/metrics-snapshot.yml`** runs hourly and on demand. It calls `/api/cron/metrics-snapshot` and sends hourly Azure metrics to PostHog with the production OIDC identity. It needs `CRON_SECRET`, `AZURE_RESOURCE_GROUP` and `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`. See [docs/metrics.md](docs/metrics.md).

**Database migrations** run automatically after the image is built and before it is released. An automatic deploy skips steps 1 to 3 when nothing under `drizzle/`, `scripts/migrate.ts` or the deploy workflow changed since the last successful deploy. A manual run always performs them:

1. The workflow reads the admin `DATABASE_URL` from Key Vault secret `database-url` (the deploy identity can read only that secret, not `database-url-app`) and opens a temporary Postgres firewall rule for the runner's IP.
2. `bun run db:migrate` applies pending migrations from `drizzle/`. It retries the first connection for up to five minutes while Azure applies the rule.
3. The rule is removed again, even if the migration failed or the run was cancelled. A rule left behind by a hard-killed run is swept by the next deploy, even one that skips migrations.
4. Only if all of that succeeded does the deploy step run. A failed migration leaves the running site untouched.

After the image is deployed, the workflow waits until `/api/health` reports the commit it deployed, and fails if that never happens. It then requests `https://caelitelube.com/` (`/api/health`, the homepage, `/products`, one category page, and one product page from the sitemap) until each returns 200 in under 3 seconds. A page that stays slower than that does not fail the deploy; a page that never returns 200 does. Always On, the health check path, and `WEBSITE_WARMUP_PATH` are set in Terraform, which is applied by hand, not by CI.

If the content review worker fails its check, the website stays deployed and its delivery record stays usable for rollback, but the run fails in `worker-result` and the next merge deploys again. To retry sooner, use **Re-run all jobs** on that run while its commit is still the tip of `main`; re-running only the failed job repeats the old result.

Rules for writing migrations: they are forward-only and there is no automatic rollback. The previous release keeps serving until the deploy step finishes, so make each migration compatible with the code that is still running (add columns and tables first, remove or rename in a later release). Create them with `bun run db:generate` and commit the result; CI fails if `schema.ts` changed without one. Never edit a migration that has already been applied.

To run migrations by hand (for example to recover a failed deploy), add your IP to `postgres_allowed_ip_ranges`, then from the repo root:

```bash
DATABASE_URL="$(terraform -chdir=iac/app output -raw database_url_command | sh)" bun run db:migrate
```

## MCP server (catalog & RFQ management)

`/api/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) endpoint (streamable HTTP, stateless) that lets Claude manage the catalog and quote pipeline in plain language. Everything runs inside this app; the code is in `src/server/mcp/` (tools) and `src/server/oauth/` (sign-in).

**Tools**

| Area | Tools |
| --- | --- |
| Catalog (read) | `search_products`, `get_product`, `get_taxonomy` |
| Catalog (write) | `create_product`, `update_product`, `set_stock` (bulk, by SKU or id), `set_visibility`, `import_products_csv` |
| Taxonomy | `upsert_category`, `upsert_attribute`, `upsert_attribute_value` |
| Reviews | `list_reviews`, `upsert_review` (and `set_visibility`) |
| Service area | `get_service_area`, `update_service_area` |
| Quotes & inquiries | `list_requests`, `get_request`, `update_request_status` |

- **Writes publish immediately** and expire the catalog cache. There is no draft step. `set_visibility` unpublishes (moves the document to a draft), which is reversible; no tool deletes anything.
- **CSV import** is a dry run by default. Columns: `sku` (required), `title`, `category`, `in_stock`, `description`, `image_url`, plus `attr:<attribute-slug>` columns with `|`-separated values. Rows with errors are skipped; valid rows still apply.
- **Administrative writes are audited** in PostgreSQL before and after each MCP mutation. Audit entries contain operator email, tool name, affected identifiers (including every input SKU for CSV imports), a correlation ID, timestamp and `started`, `completed` or `failed` outcome. They do not store tool arguments, CSV content, customer details or provider credentials. `completed` means the tool handler returned successfully; for CSV imports, inspect the tool result because individual rows may still have been skipped or reported with errors. The runtime database role can append audit entries but cannot update or delete them.
- **Studio rules are re-checked server-side** (category levels and parents, one value per single-valued attribute, reserved attribute slugs, unique SKUs and slugs) because API writes bypass Studio validation.
- `update_request_status` only records the status; it does not email the customer.

**Sign-in.** The server remains its own OAuth 2.1 authorization server (dynamic client registration, PKCE S256, 1-hour access tokens, rotating 30-day refresh tokens). Each client authorization now requires an explicit same-origin submission from the consent page followed by Google or Microsoft OpenID Connect sign-in. Provider credentials are never sent to the MCP client. Every issued code and token carries the operator email and the allowlist entry's revision; the app checks the allowlist on code exchange, refresh and every MCP request. A database trigger gives an entry a new revision on every edit, so after a revoke, a restore or a binding change, existing access and refresh grants stay invalid and the operator signs in again. If the allowlist cannot be read, sign-in fails, code exchange and refresh return `503`, and MCP requests return `401`. Discovery documents are at `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource/api/mcp`. Tokens remain bound to `${SITE_URL}/api/mcp`. Login starts are rate-limited per IP in process memory.

**Operator identity rules.** The operator allowlist is the `mcp_operators` table in the app's PostgreSQL database. The web app's `catraders_app` role can only read it. Maintainers change it with `bun run mcp:operator` as `catraders_admin` (see *Managing operators* below). Nothing about MCP access is stored in Sanity.

Google sign-in requires Google's signed `email_verified` claim. Gmail addresses can be enrolled by their verified email; Google Workspace addresses also require a matching verified `hd` domain. Other Google addresses must have their Google issuer and subject pinned with `bind-google`. Microsoft email and `preferred_username` claims are not used as proof: a maintainer first verifies the operator's mailbox out of band, then enrolls the exact issuer and subject shown by the sign-in callback with `bun run mcp:operator -- bind-microsoft <verified-email> <issuer> <subject>`. The callback returns only those enrollment identifiers, never provider tokens, email claims or allowlist contents.

**Connecting**

1. Register one Google OAuth web application and one Microsoft identity platform application. For Microsoft, choose the Web platform and [accounts in any organizational directory and personal Microsoft accounts](https://learn.microsoft.com/en-us/entra/identity-platform/supported-accounts-validation) (`signInAudience=AzureADandPersonalMicrosoftAccount`) so personal accounts work with the configured common endpoint. Add these exact redirect URLs: `https://<your-host>/oauth/callback/google` and `https://<your-host>/oauth/callback/microsoft`. No provider registrations or credentials are included in this repository.
2. Configure each OAuth client ID and its client secret version in Terraform; pass each secret via `TF_VAR_google_oauth_client_secret` and `TF_VAR_microsoft_oauth_client_secret` for every later plan/apply. Terraform writes secrets to Key Vault using write-only values and does not store them in state. Keep the catalog Editor token separate and provision it as before.
3. Enroll the first verified operator: `bun run mcp:operator -- enroll <verified-email>` (see below).
4. Connect Claude using the URL shown by `terraform -chdir=iac/app output -json mcp`:
   - **Claude Code:** `claude mcp add --transport http catraders https://<your-host>/api/mcp`, then `/mcp` to sign in.
   - **claude.ai / Claude Desktop:** Settings → Connectors → Add custom connector.

**Locally,** configure `MCP_JWT_SECRET` and provider credentials before using MCP. Run `bun run db:migrate` (it adds the operator allowlist, OAuth state, actor grant and audit tables), enroll yourself with `bun run mcp:operator -- enroll <email>`, start `bun run dev`, and add `http://localhost:3000/api/mcp`. Keep catalog writes pointed at a scratch `SANITY_DATASET` before experimenting.

**Managing operators.** `bun run mcp:operator -- <command>` connects to `DATABASE_URL`, prints the host and database it uses, and needs the admin role, because `catraders_app` cannot write the table:

| Command | Effect |
| --- | --- |
| `enroll <email>` | Adds an enabled entry. Gmail addresses, and Google Workspace addresses with a matching verified `hd`, can sign in with Google straight away. |
| `bind-google <email> <issuer> <subject>` | Pins a Google identity, required for other Google addresses. |
| `bind-microsoft <email> <issuer> <subject>` | Binds the Microsoft identity shown by the enrollment `403`, after you have verified the mailbox out of band. |
| `revoke <email>` / `restore <email>` | Disables or re-enables the entry. Grants issued before either stay invalid. |
| `list` | Shows every entry, its bindings and the start of its revision. |

Against production, run it from an IP in `postgres_allowed_ip_ranges` and pass the admin URL for that one command, so it is never written to a file or your shell profile:

```bash
DATABASE_URL="$(terraform -chdir=iac/app output -raw database_url_command | sh)" bun run mcp:operator -- list
```

For local provider registrations, use `http://localhost:3000/oauth/callback/google` and `http://localhost:3000/oauth/callback/microsoft` as redirect URLs. A Microsoft enrollment response exposes the verified issuer and subject for that sign-in only; a maintainer must verify mailbox ownership out of band before binding them.

## Known limitations / next steps

- The UI is intentionally bare.
- Public submission limits are per process and reset on restart; use shared or edge enforcement before scaling out (see the abuse policy above).
- Reference numbers use 90,000 random values per year, and the insert retries on a collision. Widen the format if volume grows.
- RFQ status is changed through the MCP server (`update_request_status`); there is no web admin UI for it.
- OAuth sign-in rate limits are in memory; use a shared store before scaling out.
- Operator enrollment and OAuth provider registration require explicit maintainer setup; they are not performed by this code change.
- MCP client registration uses dynamic client registration only (no Client ID Metadata Documents yet).


### Automatic AI product review

Products have an **AI review** tab in Studio. After saved edits, the review service checks titles, SKU context, descriptions, SEO, image alt text and selected shared taxonomy fields. It suggests manual corrections and never blocks publishing. Factual flags require an exact-product manufacturer match and retrieved citations; ambiguous matches are marked **Unable to verify**. Manufacturer identity is inferred from existing content. AI findings still require editorial judgment.

The worker uses the approved **GPT-6.1 Terra** deployment in Microsoft Foundry, with web search for manufacturer research. Search grounding has separate charges and data handling terms; see [Microsoft's web search documentation](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/web-search). It uses two model stages, with up to two rate-limit retries per request and four search tool calls per research attempt, with bounded input/output sizes. Token usage and findings counts are logged; these bounds are not a monthly spending cap.

Terraform provisions Terra and the review worker by default (`foundry_enabled = true`, `content_review_enabled = true`). The signed Sanity webhook enables reviews after saved automotive catalog edits. Run `bun run scripts/test-foundry-model.ts` for basic checks and `bun run scripts/test-foundry-research.ts` for live manufacturer research checks without Sanity writes. `terraform -chdir=iac/app output -json foundry` reports the endpoint and deployment.

Deployment:

1. Confirm GPT-6.1 Terra (`2026-10-26`) Global Standard quota in your Foundry region. Set Terraform `content_review_enabled = true` and optionally `content_review_location` to that region. Supply the existing Sanity write-token configuration. The function uses the existing Linux App Service plan, managed identity for Azure services, and the existing Key Vault Sanity token. Apply Terraform through your normal infrastructure workflow.
2. Add the `AZURE_REVIEW_FUNCTION_APP` value from `terraform output github_actions_variables` to the repository variables. The existing OIDC deployment workflow builds and deploys the worker alongside the website. `bun run review:build` builds it locally. Deploy Studio with the new schema and review tab.
3. Create a **separate** Sanity webhook pointing to `/api/webhooks/content-review`, using the existing `SANITY_WEBHOOK_SECRET`. Enable create/update/delete and **include drafts**. Use filter `coalesce(after()._type, before()._type) in ["product", "category", "attribute", "attributeValue"] && coalesce(after().vertical, before().vertical, after().attribute->vertical, before().attribute->vertical) == "automotive"` and projection `{"_id": coalesce(after()._id, before()._id), "_type": coalesce(after()._type, before()._type)}`. Do not include `contentReview` documents. Keep the existing cache-revalidation webhook.
4. Test with a representative product: introduce a typo, wait for the review after saving, correct it, and check that the new result replaces the old one. Check a known specification against its manufacturer reference before enabling the webhook for the team. Existing products are reviewed on their next edit; there is no initial catalog sweep.

The signed webhook queues only IDs. The worker waits until the product and referenced content have been idle for 60 seconds, collapses unchanged content by hash, and discards results superseded by edits. Taxonomy events enqueue affected products, including drafts. Reviews are separate, read-only Sanity draft documents (so unpublished text is not exposed through the public dataset); they do not change storefront content and do not require storefront cache invalidation. The shared `getWriteClient()` implementation is used by both the website and worker.

Transient failures get three retries after the first attempt. Check the `content-review-poison` queue and Function logs for persistent failures; review failures remain visible in Studio. Monitor queue age, poison messages, failed reviews and token usage in Azure, and configure operational alerts before production rollout. Turn off the webhook and set `CONTENT_REVIEW_ENABLED=false` on both services to pause reviews without deleting their results. Model calls already in progress may finish.


### Hosted Studio: Netlify

The catalog Studio is served at **https://sanity.caelitelube.com**, backed by [caelitelube-sanity](https://app.netlify.com/projects/caelitelube-sanity) in Netlify team `kushagr`. It includes the AI review tab; the Azure review service is enabled separately.

Netlify project ID: `b72f3765-44cb-42fe-a44c-5e91d7635b37`. Sanity project/dataset: `51ngrb7a` / `production`. The registered external Studio ID lives in `studio/sanity.cli.ts`. `studio/netlify.toml` builds only the standalone Studio and provides a non-forced SPA rewrite, so editor links survive refreshes. Local Netlify state (`.netlify/`) is ignored.

`.github/workflows/studio-deploy.yml` releases the exact tested `main` SHA after **CI** succeeds. It excludes fork/PR CI events, skips obsolete commits, serializes production deploys, validates/typechecks/builds the Studio, deploys the Sanity schema, publishes `dist/`, and checks HTTPS and a direct editor route. Manual runs are restricted to `main` and require successful CI for that SHA. Keep Netlify's native Git builds disconnected to avoid publishing outside this workflow. Failed builds keep the previous site live; correct a bad published release with a new commit or [roll it back](docs/lifecycle.md#roll-back-a-component).

GitHub configuration:

| Location | Name | Value |
| --- | --- | --- |
| Repository variable | `NETLIFY_STUDIO_SITE_ID` | `b72f3765-44cb-42fe-a44c-5e91d7635b37` |
| `production` environment secret | `NETLIFY_AUTH_TOKEN` | Netlify automation token with deployment access to this project |
| `production` environment secret | `SANITY_AUTH_TOKEN` | Sanity deploy token with permissions to deploy schemas and register this Studio |

Set credentials through [GitHub environment settings](https://github.com/kushagrarora17/catraders/settings/environments); never put them in `SANITY_STUDIO_*` variables or files. Both credentials and the site ID are configured. Automatic releases start after the workflow is merged into `main`.

Cloudflare zone `caelitelube.com` has a DNS-only CNAME `sanity` → `caelitelube-sanity.netlify.app` (automatic TTL). `sanity.caelitelube.com` is attached as Netlify's primary custom domain, with a Netlify-managed HTTPS certificate and forced HTTPS. Sanity allows credentialed CORS for exactly `https://sanity.caelitelube.com` and `https://caelitelube-sanity.netlify.app`. Editors sign in with their existing Sanity accounts and permissions.

After activation, verify sign-in, catalog access, the product editor, the AI review tab, and a direct product link after refresh. To redeploy, rerun the **Deploy Sanity Studio to Netlify** workflow on `main` after its CI run succeeds. Hosting on Netlify does not activate the Azure AI reviewer.


Deployment selection: the Azure app and Netlify Studio workflows independently compare changes against their own last successful deployment. Studio sources, its package/lockfile, and its deployment workflow select Studio; automotive sources, public assets, root dependencies/build settings, migrations, the review worker, Azure app infrastructure, and the Azure deployment workflow select automotive. Shared Node-version and deployment-selection scripts select both. Documentation and source tests alone select neither. Both deployments run in parallel after successful CI when both are affected. Failed/skipped deployments do not advance the baseline; a deployment that failed, was cancelled or has not finished its run is followed by a redeploy even when the net diff is empty, for example after a revert; first deployments or rewritten history release conservatively. Manual dispatch remains an explicit redeploy.
