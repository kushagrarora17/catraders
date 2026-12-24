# Project lifecycle

Use the private GitHub Project [CA Traders — Product & Engineering](https://github.com/users/kushagrarora17/projects/1), linked to this repository. Issues describe work, PRs implement it, Actions deliver it, and Releases describe meaningful shipped versions. Public issues and PRs must contain only public information.

## Planning

Project fields:

| Field | Values |
| --- | --- |
| Status | Inbox, Backlog, Ready, In progress, In review, Done |
| Priority | P0 urgent, P1 next, P2 normal, P3 later |
| Size | S, M, L |
| Target date | Date; set only for committed deadlines |
| Delivery | Pending, Deployed, Verified |

Use the existing Assignees, Labels, Milestone, and Repository fields. Labels identify type (`feature`, `bug`, `maintenance`, `incident`), area (`web`, `studio`, `mcp`, `database`, `infra`), and blocked work (`blocked`). Preserve existing dependency and documentation labels.

Project views:

| View | Layout | Filter / grouping |
| --- | --- | --- |
| Backlog | Table | Open issues; group by Priority |
| Current work | Board | Status is Ready, In progress, or In review; columns by Status |
| Roadmap | Roadmap | Parent feature issues with Target date set; use Target date as the date field |
| Bugs & operations | Table | Labels bug, incident, or maintenance; group by Priority |

Built-in workflows auto-add open repository issues to Inbox, set closed issues to Done, return reopened issues to Inbox, and archive closed items after 30 days without updates. The initial backlog has been imported; auto-add does not backfill older issues. Auto-close on moving a card to Done is disabled. Review unfinished work before closing a parent issue. Start with one implementation task In progress.

Use milestones for meaningful release scope, without invented deadlines. Triage the seeded backlog before setting priorities or target dates.

## Implementation and delivery

Create all PRs as drafts. Complete checks and independent review, then obtain explicit owner approval before marking a PR ready. Merge manually only when explicitly authorized; auto-merge is disabled.

Move an issue to Ready when its acceptance criteria and dependencies are clear, In progress when implementation starts, In review when its PR is ready, and Done when implementation is merged. Track partial work with `Refs #`; reserve `Closes #` for complete acceptance criteria.

Delivery is independent of Status: Pending until production deployment succeeds, Deployed after successful deployment and automated smoke checks, and Verified after the issue's acceptance criteria have been checked in production. Update Delivery manually using the deployment evidence; do not equate merge or a successful build with production verification.

The existing CI validates web, E2E, Studio, infrastructure, workflows, dependencies, and CodeQL before `ci-ok`. Main deployments use the same validated SHA and the `production` environment. Each successful component deployment records its SHA, URL, image digest or deploy ID, run link, and smoke-check result in the job summary and a delivery artifact. Environment deployment history records the deployment outcome, including failures.

For a meaningful release, run **Prepare release** on main with a new version tag and the successful main CI run ID. It creates a draft release for the CI-validated SHA only when at least one component deployed and the overall run succeeded. Review the generated notes and component delivery artifacts, then publish the draft from GitHub Releases. Skipped components keep their previously deployed versions. Publishing the release does not redeploy anything.

## Recovery

Application recovery and database recovery are separate operations. Migrations are forward-only and must remain compatible with the previous application until the new version is deployed.

For an application incident:

1. Open an incident issue, record impact and the failing workflow or deployment, and identify the last known good component SHA from its delivery record.
2. Prefer a revert PR, let `ci-ok` pass, and deploy the resulting main commit through the existing pipeline. Reverting application changes must not remove or rewrite applied migration files.
3. If a revert is too slow, [roll back the component](#roll-back-a-component), then reconcile main through a PR.
4. If no delivery record qualifies, switch by hand: for the web, select a recorded ACR image digest in Azure's App Service deployment configuration; for Studio, republish the last known good Netlify deploy. First add the `deploy-hold:<component>` label to the incident, or the next merge overwrites the recovery. Verify `/api/health`, catalog pages and the affected capability (Studio: `/` and `/structure`), and record the action in the incident.
5. Database problems require a forward repair migration or an assessed point-in-time restore to a separate server. Verify backup retention and restore capability before relying on recovery. Assess writes since the restore point and connection changes before any cutover; do not apply down migrations automatically. A restore also brings back MCP operators revoked after the restore point, with their old grants: before cutover, reapply those revocations with `bun run mcp:operator`, then run `UPDATE mcp_operators SET enabled = enabled;` as `catraders_admin` on the restored server to invalidate every earlier grant.
6. Close the incident only after verification, recording root cause and linked prevention work.

### Roll back a component

**Roll back production** (`.github/workflows/rollback.yml`) puts an earlier delivered version back without rebuilding it. It covers `web`, `worker` (content review) and `studio` one at a time. It never touches the database.

**Choose the target.** Open the last CI (or manual deploy) run on main in which the component worked, and check that it has a `delivery-web`, `delivery-worker` or `delivery-studio` artifact. The run ID is the number in its URL. The workflow only accepts a run from main whose deploy job succeeded, whose record passed its smoke checks, and whose image digest or Netlify deploy still exists. Web and worker records made before this workflow existed have no digest and are refused. Records expire with the repository's artifact retention setting, which currently caps them at 15 days; raise it to 90 under Settings → Actions → General.

**Run it.** From main, with the component, the run ID, the open incident number and a reason. The reason is published on the incident, so keep customer data out of it. `check_path` optionally checks one page of the affected capability.

```bash
gh workflow run rollback.yml -f component=web -f delivery_run_id=123456789 -f incident=99 -f reason="Quote form fails since the last deploy"
```

The workflow then:

1. Stops if a migration added since the target drops or renames something, changes a column's type, truncates a table, or makes a column required: recovery needs a database plan (step 5 above). For any other newer change to migrations, app settings or the Studio schema, it stops and lists the files. Review them, especially new constraints and revoked grants, and run again with the `reviewed_change` value it prints. It compares committed files on main, so also consider anything applied to production by hand.
2. Adds `deploy-hold:<component>` to the incident. From then on normal deploys of that component are skipped with a warning, and manual ones fail. A `web` or `worker` hold stops both, because one workflow deploys them.
3. Waits for a deploy that is already running, then switches and verifies. Web must report the target commit on `/api/health` and serve the catalog pages. The worker must run the target package without host errors. Studio must serve `/` and `/structure`.
4. Comments on the incident with the versions of all three components before and after, the actor, times and results. The same record is in the run summary and the `rollback-<component>` artifact.

**If it fails**, the hold stays and nothing is switched back automatically. Read the incident comment for what is live, then choose another target or fix the cause. If the run was cancelled while waiting, a newer deploy took its place in the queue: run it again. That deploy was skipped if it started after the hold.

**Afterwards**, check the affected capability by hand. For the worker, save a product edit and wait for its AI review. A Studio rollback does not change the schema registered with Sanity.

**Reconcile main:**

1. Merge the fix or revert. Its deploy is skipped while the hold is on.
2. Remove the `deploy-hold` label. Closing the incident does not lift the hold.
3. Run the component's deploy workflow on main by hand. Do not wait for the next merge: a change that does not affect the component will not redeploy it. If Netlify reports that deploys are locked, unlock them there first.

## Operations and cadence

**Operations inbox** polls recent main workflow runs hourly and on demand. It creates or updates one open incident per failing monitored workflow, with run links and a recovery checklist. It does not execute code or consume artifacts from those runs. A failed run alone does not establish a customer outage, and later success does not auto-close the incident. Manually triage impact and close obsolete failures. **Runtime incidents** separately polls configured Azure alerts every five minutes and assigns sanitized incidents to the owner, including signals resolved before triage. Azure action-group email is the direct notification path. Neither workflow auto-closes an incident. Enable and verify the runtime route using the [recovery and monitoring runbook](operations-recovery.md); workflow polling alone does not detect runtime outages.

Weekly: triage Inbox, choose the next few Ready items, review blocked work and dependency PRs, and confirm delivery verification. Monthly: review releases, incidents, cloud and AI costs, security alerts, deferred major dependency updates, and backup/restore readiness. Add staging when work regularly requires realistic integration checks before production. Add CODEOWNERS and required reviewer ownership when another maintainer joins.
