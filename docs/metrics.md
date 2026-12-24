# Metrics dashboard

Dashboard: [CA Traders: system, application and business](https://us.posthog.com/project/706588/dashboard/2555087) (PostHog project 706588, sign-in required). The panel definitions are in [metrics-dashboard.json](metrics-dashboard.json).

- **Owner:** the repository owner, for every metric here.
- **Timezone:** UTC. Days start at 00:00 UTC, weeks on Sunday.
- **Default range:** 30 days. The dashboard's date control applies to every panel. The comparison control applies to all panels except the ones listed below as SQL.
- **Alerts:** not here. Azure alert routing is in [operations-recovery.md](operations-recovery.md) (#75).

## How data gets in

| Source | Path | Freshness |
| --- | --- | --- |
| Browser | `posthog-js`, through `m.caelitelube.com` | Seconds to minutes |
| Leads, status changes, server errors, server starts | Website server, `src/server/analytics.ts` | Seconds to minutes |
| Lead backlog, content reviews, dependency checks | `metrics-snapshot.yml` calls `POST /api/cron/metrics-snapshot` | Each run |
| Azure platform metrics | `metrics-snapshot.yml` runs `scripts/azure-metrics.ts` | Each run, completed hours only |
| Deployments | `azure-deploy.yml` | End of each website deploy |

The workflow is scheduled hourly, but GitHub delays scheduled runs. Existing schedules in this repository have run hours apart. Each Azure run therefore reads the last 24 completed hours again, so hourly history fills in as long as one run succeeds per day. The backlog, review and dependency readings can't be filled in: a skipped run has no reading. A run that can't read every Azure source sends what it has under a separate event ID, so it can't replace a complete hour. Such an hour can count twice in a daily mean.

## Rules

- **A missing reading is never zero.** Azure gaps are left out of the event. Panels that average readings use SQL, so a day without readings has no point. Count panels (visits, errors, leads) do show zero on days without events, and show zero before their event was first deployed.
- **A lead is a row in PostgreSQL.** `form_submitted` is sent by the server after the row is stored. Its ID comes from the lead reference, so a retry can't add a second one. PostgreSQL stays the system of record; delivery to PostHog is best effort.
- **Test leads** have `is_test = true` (addresses at `agentmail.to` and `example.com`). Lead panels and backlog counts leave them out.
- **Internal traffic and bots:** browser panels use the project's test-account filter and `$host = caelitelube.com`. PostHog drops known bots; others can still be counted.
- **Privacy:** no names, addresses, phone numbers, message text, error messages or stack traces from the server. `lead_reference` links an event to its database row. Browser exceptions do include their message and stack.
- **Not revenue.** The database has no order values. `closed` doesn't mean sold.

## System

All use `system_metrics_hourly` unless noted. All are SQL panels except server starts.

| Panel | Definition | Unit |
| --- | --- | --- |
| Site availability | Mean of the hourly share of successful Azure probes, for the website and Studio | % |
| Website 5xx rate | `web_http_5xx` / `web_requests` | % of all requests, probes included |
| Average server response time | Mean of hourly means, not weighted by traffic | ms |
| Server CPU and memory | Mean CPU and memory, highest CPU, of the plan the website shares with the review worker | % |
| Server starts and deployments | Count of `server_started` and `deployment_completed` | Events |
| Dependency checks passed | Successful / all `dependency_check` events per dependency, and Azure's `is_db_alive` | % of checks |
| Database resource pressure | Mean CPU, memory and storage of the PostgreSQL server | % |
| Database connections | Mean open connections; mean failed connections per hour | Connections |
| Content review worker backlog | Mean `review_count` of `content_review_snapshot` by status, without `complete`. `failed` is the worker's failures | Reviews |
| Review queue depth | Mean messages in the review and poison queues together. Azure refreshes this about daily | Messages |

## Application

| Panel | Definition | Unit |
| --- | --- | --- |
| Visitors and pageviews | Unique people and total `$pageview` | People, views |
| Most viewed catalog pages | `$pageview` by path under `/products`, `/categories`, `/service-areas` | Views |
| Quote and inquiry form funnels | `form_viewed` → `form_started` → `form_submit_attempted` → `form_submitted`, in order, within one day. Denominator: people who saw the form | People |
| Failed form submissions by cause | `form_submit_failed` by `error_type` and form | Events |
| Browser and server errors | `$exception` and `server_error` | Events |
| Page speed (SQL) | Weekly 90th percentile of FCP, LCP and INP from `$web_vitals` | ms |

## Business

| Panel | Definition | Unit |
| --- | --- | --- |
| Accepted RFQs, accepted inquiries | Count of `form_submitted` by `form_type`, compared with the previous period | Leads |
| Visitor to lead conversion | People with a `$pageview`, then `form_submitted` within 14 days. Denominator: visitors | People |
| Open leads by status (SQL) | Mean `lead_count` of `lead_backlog_snapshot` for pending, under review and quoted | Leads |
| Status changes | Weekly count of `lead_status_changed` by new status. Setting the same status again isn't counted | Changes |
| Most requested products | Count of `quote_item_requested` by product, one per RFQ line | RFQ lines |
| Demand by category | RFQ lines by top-level category; inquiries by chosen category | Lines, inquiries |

Visitors who block PostHog are missing from funnels and visitor counts, but their leads are still counted, under the ID `lead:<reference>`. Accepted leads can therefore exceed the last funnel step.

`form_submitted` events from before this change were sent only for visitors with a PostHog ID and have no `is_test`, so earlier lead counts can be low and can include tests.

## Not available

| Metric | Why |
| --- | --- |
| Server latency percentiles | App Service publishes only an average. Needs request tracing |
| Errors that stop the server from sending | Seen as failed probes and Azure 5xx, not as `server_error` |
| Availability, while `runtime_alerts_enabled` is off | The Azure probes don't exist. The workflow prints a warning and the panel stays empty |
| Review queue depth, while `content_review_enabled` is off | Same: the queue doesn't exist |
| Review worker errors and restarts | Seen as `failed` reviews and queue depth. The worker itself isn't measured |
| Studio errors and latency | Only availability is measured |
| Server failures the code handles itself | `server_error` covers unhandled errors, both forms, the lead digest and the review webhook |
| Email delivery failures | Logged by the website, not sent to PostHog (#75) |
| Revenue, order value, margin | Not recorded anywhere in this system |
| Status changes made directly in the database | Only changes through the MCP tools are reported. The backlog snapshot does include them |

## Cost

At one run an hour: about 24 Azure events and 17 snapshot events per run, so roughly 30,000 events a month, plus a few per lead, error or deploy. Check the [current PostHog allowance](https://posthog.com/pricing) before adding more. Lower the schedule or the 24-hour lookback to reduce it. Azure platform metrics and their retention cost nothing extra.

## Rebuild the dashboard

`metrics-dashboard.json` holds each panel's name, description, group, position and PostHog query. Create a dashboard with its `name`, `filters` and `groups`, create one insight per entry in `tiles` with its `query`, then apply `layout` and `group`. The PostHog MCP tools `dashboard-create`, `insight-create` and `dashboard-update` accept these values. When you change a panel in PostHog, change this file too.

## Validate after a deploy

1. Run the **Metrics snapshot** workflow by hand. Both jobs must pass, and the `azure` job prints the metrics it sent. Compare that list with the System table.
2. Compare one completed hour of `web_requests` and `web_http_5xx` in PostHog with the same hour in Azure Monitor.
3. Compare `lead_backlog_snapshot` with a count by status in PostgreSQL, leaving out test addresses.
4. With the owner's agreement, submit one RFQ and one inquiry from `kush-claude@agentmail.to`. Expect one `form_submitted` each with `is_test = true`, and no change in the lead panels.
5. Run the workflow again. Hourly Azure events must not double once PostHog has merged the repeats, which can take a while.
6. Record the results and the time from event to panel in #88.
