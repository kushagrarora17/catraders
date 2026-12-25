# CI and operations flows

Sources: `.github/workflows/` and `.github/scripts/`. Procedures: [lifecycle](../lifecycle.md) and [recovery](../operations-recovery.md).

- [What triggers what](#what-triggers-what)
- [CI](#ci)
- [Deploy web and worker](#deploy-web-and-worker)
- [Deploy Studio](#deploy-studio)
- [Is a deployment needed?](#is-a-deployment-needed)
- [Roll back production](#roll-back-production)
- [Prepare release](#prepare-release)
- [Operations inbox](#operations-inbox)
- [Runtime incidents](#runtime-incidents)
- [Postgres firewall drift](#postgres-firewall-drift)
- [Lead digest](#lead-digest)
- [Metrics snapshot](#metrics-snapshot)
- [Claude Code](#claude-code)
- [Draft new pull requests](#draft-new-pull-requests)

## What triggers what

Every scheduled workflow, CI and both deploy workflows can also be started by hand. Cron times are UTC.

Changes and releases:

```mermaid
flowchart TD
  PRO(["PR opened"]) --> DRAFT["Draft new pull requests<br/>draft-prs.yml"]
  PR(["PR opened, reopened or updated"]) --> CI["CI<br/>ci.yml"]
  MAIN(["Push to main"]) --> CI
  CI -->|"main only, after ci-ok"| DEP["Deploy web and worker: azure-deploy.yml<br/>Deploy Studio: studio-deploy.yml"]
  DEP -->|"delivery artifacts"| REL["Prepare release<br/>prepare-release.yml"]
  DEP -->|"delivery artifacts"| RB["Roll back production<br/>rollback.yml"]
  HAND(["Manual only"]) --> REL & RB
  RB -.->|"deploy-hold label blocks deploys"| DEP
```

Schedules and mentions:

```mermaid
flowchart LR
  C5(["Every 5 min"]) --> RI["Runtime incidents<br/>runtime-incidents.yml"]
  CH23(["Hourly at :23"]) --> OI["Operations inbox<br/>operations-inbox.yml"]
  CH41(["Hourly at :41"]) --> MS["Metrics snapshot<br/>metrics-snapshot.yml"]
  CD12(["Daily 12:30"]) --> LD["Lead digest<br/>lead-digest.yml"]
  CD13(["Daily 13:17"]) --> FD["Postgres firewall drift<br/>postgres-firewall-drift.yml"]
  MENTION(["@claude mentioned"]) --> CC["Claude Code<br/>claude.yml"]
  RI & OI --> ISSUES[("GitHub incident issues")]
  MS --> PH[("PostHog")]
  LD --> MAIL(["Email to the team"])
```

The operations inbox watches the failed main runs of CI, both deploys, rollback, firewall drift, runtime incidents, lead digest and metrics snapshot.

## CI

`ci-ok` is the only check the main ruleset requires. A newer push cancels a running PR run, never a main run.

```mermaid
flowchart LR
  T(["PR, push to main, or manual run"]) --> Q & W & B & E & S & TF & AL & CQ
  T -->|"PR only"| DR["dependency-review<br/>fails on high severity"]

  Q["quality<br/>fallow audit of app, studio and video"]
  W["web<br/>policy, lint, typecheck, worker build,<br/>migrate, migration drift, unit tests, build"]
  B["bundle<br/>analyze, size summary, bundle-report artifact"]
  E["e2e<br/>Playwright and coverage threshold,<br/>e2e-report artifact"]
  S["studio<br/>validate, typecheck, build, typegen drift"]
  TF["terraform<br/>fmt, validate bootstrap and app"]
  AL["actionlint<br/>guard script tests, workflow lint"]
  CQ["codeql<br/>javascript-typescript and actions"]

  Q & W & B & E & S & TF & AL & CQ & DR --> PIN{"ci-ok: manual run with expected_sha<br/>on a different commit?"}
  PIN -->|"yes"| FAIL(["Fail: merge and deploy blocked"])
  PIN -->|"no"| OK{"Every job passed<br/>or was skipped?"}
  OK -->|"no"| FAIL
  OK -->|"yes"| REF{"On main, from a push<br/>or a manual run?"}
  REF -->|"no"| DONE(["Check passes"])
  REF -->|"yes"| DA["deploy-azure<br/>calls azure-deploy.yml"]
  REF -->|"yes"| DS["deploy-studio<br/>calls studio-deploy.yml"]
```

## Deploy web and worker

Runs share the `deploy-production` queue with web and worker rollbacks, one at a time. Worker steps run only when `AZURE_REVIEW_FUNCTION_APP` is set.

```mermaid
flowchart TD
  T(["Called by CI, or run by hand on main"]) --> TIP{"CI call: is the commit<br/>still the tip of main?"}
  TIP -->|"no"| SKIP(["Skip: nothing deployed"])
  TIP -->|"yes, or manual"| HOLD{"deploy-hold:web or<br/>deploy-hold:worker label?"}
  HOLD -->|"yes, CI call"| SKIP
  HOLD -->|"yes, manual"| STOP(["Fail"])
  HOLD -->|"no"| CH{"Web changes since the<br/>last successful deploy?"}
  CH -->|"no"| SKIP
  CH -->|"yes, or manual"| BUILD["Install, build the worker package"]

  subgraph job ["build-and-deploy (production environment)"]
    BUILD --> LOGIN["Azure login with OIDC, registry login"]
    LOGIN --> IMG["Build and push the web image<br/>and the worker package image"]
    IMG --> HOLD2{"Hold added meanwhile?"}
    HOLD2 -->|"no"| CLEAN["Delete leftover runner firewall rules"]
    CLEAN --> MIG{"Migrations needed?"}
    MIG -->|"yes"| FW["Open a Postgres firewall rule for this runner"]
    FW --> RUN["Run migrations with the Key Vault URL"]
    RUN --> CLOSE["Remove the rule, even on failure"]
    CLOSE -->|"migrated"| WEB["Deploy the web app container"]
    MIG -->|"no"| WEB
    WEB --> WORK["Deploy the worker zip"]
    WORK --> VER["Wait for /api/health to report the commit,<br/>then warm the public pages"]
    VER -->|"healthy"| WC["Check the worker<br/>(failure does not stop the job)"]
    WC --> REC["Record worker evidence, report to PostHog,<br/>record web evidence"]
  end

  HOLD2 -->|"yes"| STOP
  CLOSE -->|"migration failed"| STOP
  VER -->|"never healthy"| STOP
  REC --> WR{"Worker check failed?"}
  WR -->|"yes"| WF(["worker-result fails: site is live,<br/>worker is unhealthy"])
  WR -->|"no"| OK(["Delivered: delivery-web and<br/>delivery-worker artifacts"])
```

## Deploy Studio

```mermaid
flowchart TD
  T(["Called by CI, or run by hand on main"]) --> TIP{"CI call: is the commit<br/>still the tip of main?"}
  TIP -->|"no"| SKIP(["Skip: nothing deployed"])
  TIP -->|"yes, or manual"| HOLD{"deploy-hold:studio label?"}
  HOLD -->|"yes, CI call"| SKIP
  HOLD -->|"yes, manual"| STOP(["Fail"])
  HOLD -->|"no"| CH{"Studio changes since the<br/>last successful deploy?"}
  CH -->|"no"| SKIP
  CH -->|"yes, or manual"| CIOK{"Manual: did CI pass<br/>for this commit?"}
  CIOK -->|"no"| STOP
  CIOK -->|"yes, or CI call"| BUILD["Install, validate, typecheck, build"]
  BUILD --> CUR{"Still the tip of main?"}
  CUR -->|"no"| GREEN(["Job succeeds without publishing"])
  CUR -->|"yes"| HOLD2{"Hold added meanwhile, or<br/>credentials missing?"}
  HOLD2 -->|"yes"| STOP
  HOLD2 -->|"no"| SCHEMA["Register the Studio and deploy its schema to Sanity"]
  SCHEMA --> NET["Publish the static build to Netlify"]
  NET --> VER{"/ and /structure<br/>serve the Studio?"}
  VER -->|"no"| STOP
  VER -->|"yes"| OK(["Delivered: delivery-studio artifact"])
```

## Is a deployment needed?

`deploy-changes.sh` decides this for the web app, migrations and Studio. A manual run always answers yes.

```mermaid
flowchart TD
  A(["Deploy target and commit"]) --> M{"Manual run?"}
  M -->|"yes"| YES(["Deploy"])
  M -->|"no"| BASE["Find the newest main run whose deploy job<br/>really succeeded (the baseline)"]
  BASE --> HAS{"Baseline found and an<br/>ancestor of this commit?"}
  HAS -->|"no"| YES
  HAS -->|"yes"| UNF{"Unfinished deploy since then?<br/>(not checked for migrations)"}
  UNF -->|"yes"| YES
  UNF -->|"no"| DIFF{"Changed files affect<br/>this target?"}
  DIFF -->|"yes"| YES
  DIFF -->|"no: docs, tests or other targets"| NO(["Skip"])
```

## Roll back production

One component at a time: web, worker or studio. It never touches the database. Full procedure: [Roll back a component](../lifecycle.md#roll-back-a-component).

```mermaid
flowchart TD
  T(["Manual run on main: component, delivery run,<br/>incident, reason"]) --> IN{"Inputs valid and<br/>incident issue open?"}
  IN -->|"no"| STOP(["Stop: nothing changed"])
  IN -->|"yes"| TGT{"Delivery run succeeded, record healthy,<br/>digest or deploy ID present?"}
  TGT -->|"no"| STOP
  TGT -->|"yes"| DB{"Web: breaking migration<br/>since the target?"}
  DB -->|"yes"| PLAN(["Stop: needs a database plan"])
  DB -->|"no"| CFG{"Other schema or config changes<br/>since the target?"}
  CFG -->|"yes, not reviewed"| REV(["Stop: review the files, then run again<br/>with reviewed_change"])
  CFG -->|"no, or reviewed"| HOLD["Add the deploy-hold label to the incident"]
  HOLD --> WAIT["Wait for a running deploy of that component"]
  WAIT --> BEFORE["Record the live versions"]
  BEFORE --> EX{"Target image or<br/>Netlify deploy still exists?"}
  EX -->|"yes"| SW["Switch production to the target"]
  SW --> VER{"Component verified?"}
  EX -->|"no"| EV
  VER -->|"yes or no"| EV["Record evidence, upload the<br/>rollback artifact"]
  EV --> REP["Comment the result on the incident"]
  REP --> AFTER(["Hold stays until someone removes the label"])
```

## Prepare release

```mermaid
flowchart TD
  T(["Manual run on main: tag and CI run ID"]) --> FMT{"Tag is vX.Y.Z and<br/>run ID is a number?"}
  FMT -->|"no"| STOP(["Fail"])
  FMT -->|"yes"| RUN{"Successful main CI run of a<br/>commit still in main?"}
  RUN -->|"no"| STOP
  RUN -->|"yes"| ART{"Has an unexpired delivery-web<br/>or delivery-studio artifact?"}
  ART -->|"no"| STOP
  ART -->|"yes"| TAG{"Tag already exists?"}
  TAG -->|"yes"| STOP
  TAG -->|"no"| REL["Create a draft GitHub release<br/>with generated notes"]
  REL --> HUMAN(["Owner reviews and publishes"])
```

## Operations inbox

```mermaid
flowchart TD
  T(["Hourly at :23"]) --> LIST["List completed main runs of the last 24 hours"]
  LIST --> F["Keep failed, timed out or action-required runs<br/>of the eight watched workflows"]
  F --> EACH["Take the newest failed run of each workflow"]
  EACH --> OPEN{"Open incident for<br/>that workflow?"}
  OPEN -->|"no"| NEW["Create an incident with a triage checklist"]
  OPEN -->|"yes"| LINK{"Run already linked?"}
  LINK -->|"no"| ADD["Append the run link"]
  LINK -->|"yes"| NOOP(["Nothing to do"])
  NEW --> HUMAN(["Owner triages and closes by hand"])
  ADD --> HUMAN
```

## Runtime incidents

```mermaid
flowchart TD
  AZ["Azure Monitor alert: web or Studio availability,<br/>web 5xx, database availability or storage"] --> MAIL["Action group emails the owner"]
  AZ --> READ
  T(["Every 5 minutes"]) --> READ["Read the last day of alerts from Azure"]
  READ --> VALID{"Configured production rule,<br/>severity 0 to 2?"}
  VALID -->|"no"| IGN(["Ignore"])
  VALID -->|"yes"| DUP{"Incident already exists,<br/>open or closed?"}
  DUP -->|"yes"| IGN
  DUP -->|"no"| NEW["Create a sanitized incident,<br/>assigned to the owner"]
```

## Postgres firewall drift

Read-only: it never changes a rule.

```mermaid
flowchart TD
  T(["Daily 13:17"]) --> LOGIN["Azure login with OIDC"]
  LOGIN --> A["Read the web app's possible outbound IPs"]
  A --> B["Read the webapp-* Postgres firewall rules"]
  B --> C{"Lists match?"}
  C -->|"yes"| OK(["Pass"])
  C -->|"no, or IP list empty"| BAD(["Fail and list missing and extra IPs"])
```

## Lead digest

The workflow only calls the app. What the app does: [daily lead digest](leads.md#daily-lead-digest).

```mermaid
flowchart LR
  T(["Daily 12:30"]) --> S{"CRON_SECRET set?"}
  S -->|"no"| BAD(["Fail"])
  S -->|"yes"| P["POST /api/cron/lead-digest"]
  P --> R{"2xx response?"}
  R -->|"yes"| OK(["Pass"])
  R -->|"no"| BAD
```

## Metrics snapshot

Two independent jobs. What the app endpoint does: [hourly metrics snapshot](analytics.md#hourly-metrics-snapshot).

```mermaid
flowchart LR
  T(["Hourly at :41"]) --> APP["application job<br/>POST /api/cron/metrics-snapshot"]
  T --> AZ["azure job<br/>Azure login with OIDC"]
  AZ --> READ["Read 24 hours of web app, plan, database,<br/>review queue and availability metrics"]
  READ --> PH[("PostHog")]
  APP --> PH
  READ -.->|"a group could not be read"| BAD(["Send the rest, then fail"])
```

## Claude Code

```mermaid
flowchart LR
  T(["Issue opened or assigned, comment,<br/>review or review comment"]) --> M{"Mentions @claude?"}
  M -->|"no"| SKIP(["Skipped"])
  M -->|"yes"| RUN["Check out the repo and<br/>run claude-code-action"]
  RUN --> OUT(["Claude follows the request<br/>and replies"])
```

## Draft new pull requests

```mermaid
flowchart LR
  T(["PR opened"]) --> D{"Already a draft,<br/>or from a fork?"}
  D -->|"yes"| SKIP(["Skipped"])
  D -->|"no"| CONV["Convert it to a draft"]
```
