#!/usr/bin/env bash
# Exercises rollback-target.sh and production-component.sh against a scratch repository and
# stand-ins for GitHub, Azure, the registry, Netlify and the public sites. The stand-ins keep
# the "live" version of each component in files, so a rollback really changes what they report.
set -euo pipefail
SCRIPTS=$(cd "$(dirname "$0")" && pwd)
FIXTURE=$(mktemp -d)
trap 'rm -r "$FIXTURE"' EXIT
export STATE="$FIXTURE/state" SCRIPTS
mkdir "$FIXTURE/bin" "$STATE"
PASS=0
fail() { echo "FAIL: $*" >&2; [ ! -s "$FIXTURE/err" ] || cat "$FIXTURE/err" >&2; exit 1; }

cat > "$FIXTURE/bin/gh" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$2" in
  */artifacts/7/zip) cat "$STATE/record.zip" ;;
  */artifacts\?*) cat "$STATE/artifacts.json" ;;
  */jobs\?*) cat "$STATE/jobs.json" ;;
  */actions/runs/100) cat "$STATE/run.json" ;;
  *) exit 1 ;;
esac
MOCK
cat > "$FIXTURE/bin/az" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[ "${AZ_FAIL:-false}" != true ] || exit 1
args="$*"
case "$args" in
  'webapp show '*) echo /sites/web ;;
  'webapp config show '*) cat "$STATE/web" ;;
  *'--method patch'*'/sites/web/config/web'*)
    jq -r .properties.linuxFxVersion <<< "${args##*--body }" > "$STATE/web"
    [ "${STUCK:-false}" = true ] || echo "$TARGET_SHA" > "$STATE/web-release" ;;
  'functionapp show '*scm*) echo worker.scm.example ;;
  'functionapp show '*) echo /sites/worker ;;
  *'https://worker.scm.example/api/vfs/site/wwwroot/release.json'*) cat "$STATE/worker" ;;
  *'/hostruntime/admin/host/status'*) echo "{\"state\":\"${HOST_STATE:-Running}\"}" ;;
  *'/hostruntime/admin/functions/contentReview/status'*) echo '{}' ;;
  'functionapp deployment source config-zip '*)
    src=${args##*--src }; unzip -p "${src%% *}" release.json > "$STATE/worker" ;;
  *) echo "unexpected az $*" >&2; exit 1 ;;
esac
MOCK
cat > "$FIXTURE/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  manifest) [ "${MISSING:-false}" != true ] ;;
  pull) echo "$3" ;;
  create) echo container ;;
  cp) cp "$STATE/deploy.zip" "$3" ;;
  inspect) echo '["other.io/site@sha256:0","reg.io/site@sha256:'"$(printf 'd%.0s' {1..64})"'"]' ;;
  *) exit 1 ;;
esac
MOCK
cat > "$FIXTURE/bin/curl" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
out=/dev/stdout url='' format=''
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out=$2; shift ;;
    -w) format=$2; shift ;;
    https://*) url=$1 ;;
  esac
  shift
done
case "$url" in
  https://caelitelube.com/api/health) echo "{\"status\":\"ok\",\"release\":\"$(cat "$STATE/web-release")\"}" > "$out" ;;
  https://caelitelube.com/broken) exit 22 ;;
  https://caelitelube.com/sitemap.xml) echo '<loc>https://caelitelube.com/products/oil</loc>' > "$out" ;;
  https://caelitelube.com/*) echo '<html><a href="/products?category=oils">' > "$out" ;;
  */deploys/*/restore) url=${url%/restore}; echo "${url##*/}" > "$STATE/studio" ;;
  */api/v1/deploys/*)
    echo "{\"site_id\":\"${DEPLOY_SITE:-site}\",\"state\":\"ready\",\"context\":\"${CONTEXT:-production}\",\"title\":\"GitHub CI ${DEPLOY_SHA:-$TARGET_SHA}\"}" > "$out" ;;
  */api/v1/sites/site) echo "{\"published_deploy\":{\"id\":\"$(cat "$STATE/studio")\",\"locked\":false}}" > "$out" ;;
  https://sanity.caelitelube.com/*) echo '<html>studio' > "$out" ;;
  *) echo "unexpected curl $url" >&2; exit 1 ;;
esac
[ -z "$format" ] || printf '200 0.1'
MOCK
chmod +x "$FIXTURE"/bin/*
export PATH="$FIXTURE/bin:$PATH" GH_TOKEN=test REPO=acme/catraders ACR_LOGIN_SERVER=reg.io DELIVERY_RUN_ID=100

# ── Target selection ─────────────────────────────────────────────────────
git init -q -b main "$FIXTURE/repo"
cd "$FIXTURE/repo"
git config user.email test@example.com; git config user.name test; git config commit.gpgsign false
commit() { mkdir -p "$(dirname "$1")"; echo "$2" > "$1"; git add .; git commit -qm "$1"; }
commit src/app.ts one
GOOD=$(git rev-parse HEAD)
DIGEST="sha256:$(printf 'a%.0s' {1..64})"
DEPLOY_ID=6af0a8b8f92d1ea0e51976ce

evidence() { # component [jq edit of the record] [jq edit of the run] [job conclusion]
  local job='deploy-azure / build-and-deploy'
  [ "$1" != studio ] || job='deploy-studio / deploy'
  jq -n --arg sha "${SHA:-$GOOD}" '{path:".github/workflows/ci.yml",head_branch:"main",event:"push",
    head_repository:{full_name:"acme/catraders"},head_sha:$sha}' | jq "${3:-.}" > "$STATE/run.json"
  jq -n --arg name "$job" --arg conclusion "${4:-success}" '{jobs:[{name:$name,conclusion:$conclusion}]}' > "$STATE/jobs.json"
  jq -n --arg name "delivery-$1" --argjson expired "${EXPIRED:-false}" \
    '{artifacts:[{id:7,name:$name,expired:$expired,created_at:"2026-01-01"}]}' > "$STATE/artifacts.json"
  jq -n --arg component "$1" --arg sha "${SHA:-$GOOD}" --arg digest "$DIGEST" --arg deploy "$DEPLOY_ID" \
    '{component:$component,sha:$sha,digest:$digest,deploy_id:$deploy,smoke_checks:"passed"}' |
    jq "${2:-.}" > "$FIXTURE/delivery-$1.json"
  rm -f "$STATE/record.zip"
  (cd "$FIXTURE" && zip -q "$STATE/record.zip" "delivery-$1.json")
}
accepts() { # component reference
  COMPONENT=$1 bash "$SCRIPTS/rollback-target.sh" > "$FIXTURE/out" 2> "$FIXTURE/err" || fail "$1 target refused"
  jq -e --arg reference "$2" --arg sha "$GOOD" '.reference == $reference and .sha == $sha' "$FIXTURE/out" > /dev/null ||
    fail "$1 resolved to $(cat "$FIXTURE/out")"
  PASS=$((PASS+1))
}
refuses() { # component message
  if COMPONENT=$1 bash "$SCRIPTS/rollback-target.sh" > "$FIXTURE/out" 2> "$FIXTURE/err"; then fail "$1 accepted: expected '$2'"; fi
  grep -q "$2" "$FIXTURE/err" || fail "$1 did not say '$2'"
  PASS=$((PASS+1))
}
evidence web; accepts web "reg.io/automotive-site@$DIGEST"
evidence worker; accepts worker "reg.io/content-review-worker@$DIGEST"
evidence studio; accepts studio "$DEPLOY_ID"
evidence web . '.path = ".github/workflows/azure-deploy.yml" | .event = "workflow_dispatch"'; accepts web "reg.io/automotive-site@$DIGEST"

evidence web . '.head_repository.full_name = "fork/catraders"'; refuses web 'not a production delivery'
evidence web . '.event = "pull_request"'; refuses web 'not a production delivery'
evidence web . '.head_branch = "feature"'; refuses web 'not a production delivery'
evidence web . '.path = ".github/workflows/studio-deploy.yml"'; refuses web 'not a production delivery'
evidence web . . failure; refuses web 'did not succeed'
evidence web . . skipped; refuses web 'did not succeed'
evidence web 'del(.digest)'; refuses web 'predates rollback support'
evidence worker '.smoke_checks = "failed"'; refuses worker 'does not show a healthy'
evidence web '.sha = "other"'; refuses web 'does not show a healthy'
evidence studio 'del(.deploy_id)'; refuses studio 'no Netlify deploy ID'
EXPIRED=true evidence web; refuses web 'no unexpired'
DELIVERY_RUN_ID='100/../1' refuses web 'must be a number'
SHA=$(git commit-tree -m stray "HEAD^{tree}"); evidence web; refuses web 'not in the history'; unset SHA

# An additive migration needs the exact newest change confirmed; other components don't care.
evidence web
commit drizzle/0001.sql 'ALTER TABLE "quotes" ADD COLUMN "city" text;'
newest=$(git rev-parse HEAD)
refuses web "reviewed_change=$newest"
REVIEWED_CHANGE=$GOOD refuses web "reviewed_change=$newest"
REVIEWED_CHANGE=$newest accepts web "reg.io/automotive-site@$DIGEST"
evidence studio; accepts studio "$DEPLOY_ID"
# A breaking migration can't be confirmed away.
evidence web
for sql in 'ALTER TABLE "quotes" DROP COLUMN "city";' 'ALTER TABLE "quotes" RENAME TO "rfqs";' \
  'ALTER TABLE "quotes" ALTER COLUMN "city" TYPE integer;' 'TRUNCATE "quotes";' \
  'ALTER TABLE "quotes" ALTER "city" TYPE integer;' 'ALTER TABLE "quotes" DROP "city";' 'DO $$ BEGIN TRUNCATE "quotes"; END $$;' \
  'ALTER TABLE "quotes" ALTER COLUMN "city" SET NOT NULL;' $'ALTER TABLE "quotes"\n  ADD COLUMN "zip" text\n  NOT NULL;'; do
  commit drizzle/0002.sql "$sql"
  REVIEWED_CHANGE=$(git rev-parse HEAD) refuses web 'separate database plan'
  git reset -q --hard "$newest"
done
commit drizzle/0002.sql $'-- DROP TABLE is only mentioned\nREVOKE UPDATE, DELETE, TRUNCATE ON "quotes" FROM app;\nALTER TABLE "quotes" ADD COLUMN "n" integer DEFAULT 0 NOT NULL;'
REVIEWED_CHANGE=$(git rev-parse HEAD) accepts web "reg.io/automotive-site@$DIGEST"

# The web queues the jobs that the worker reads, so their shared format matters to both.
commit src/server/content-review/queue.ts changed
refuses web "reviewed_change=$(git rev-parse HEAD)"
evidence worker; refuses worker "reviewed_change=$(git rev-parse HEAD)"

# ── Rollback of each component ───────────────────────────────────────────
export RESOURCE_GROUP=rg WEBAPP_NAME=web REVIEW_FUNCTION_APP=worker NETLIFY_SITE_ID=site NETLIFY_AUTH_TOKEN=token
export VERIFY_ATTEMPTS=2 VERIFY_SLEEP_SECONDS=0 TARGET_SHA=$GOOD
jq -n --arg sha "$GOOD" '{sha:$sha}' > "$FIXTURE/release.json"
(cd "$FIXTURE" && zip -q "$STATE/deploy.zip" release.json)
bad_release() {
  echo 'DOCKER|reg.io/automotive-site:bad' > "$STATE/web"; echo bad > "$STATE/web-release"
  echo '{"sha":"bad"}' > "$STATE/worker"; echo baddeploy > "$STATE/studio"
}
run() { bash "$SCRIPTS/production-component.sh" "$1" > "$FIXTURE/out" 2> "$FIXTURE/err"; }
live() { run versions || fail versions; jq -r ".$1" "$FIXTURE/out"; }
rolls_back() { # component reference expected-live
  export COMPONENT=$1 TARGET_REFERENCE=$2
  bad_release
  if run verify; then fail "$1 verified before the switch"; fi
  for step in check apply verify; do run "$step" || fail "$1 $step"; done
  [ "$(live "$1")" = "$3" ] || fail "$1 is $(live "$1")"
  for other in web worker studio; do
    [ "$other" = "$1" ] || [[ "$(live "$other")" == *bad* ]] || fail "$1 rollback changed $other"
  done
  PASS=$((PASS+1))
}
breaks() { # step message
  if run "$1"; then fail "$COMPONENT $1 passed: expected '$2'"; fi
  grep -q "$2" "$FIXTURE/err" || fail "$COMPONENT $1 did not say '$2'"
  PASS=$((PASS+1))
}
rolls_back studio "$DEPLOY_ID" "$DEPLOY_ID"
CONTEXT=deploy-preview breaks check 'not a retained production deploy'
DEPLOY_SITE=other breaks check 'not a retained production deploy'
DEPLOY_SHA=other breaks check 'not a retained production deploy'
rolls_back worker "reg.io/content-review-worker@$DIGEST" "$GOOD"
HOST_STATE=Error breaks verify 'never ran'
TARGET_SHA=other breaks apply 'stored package is not'
rolls_back web "reg.io/automotive-site@$DIGEST" "reg.io/automotive-site@$DIGEST"
MISSING=true breaks check 'not in the registry'
CHECK_PATH=/contact run verify || fail 'a working affected page was refused'
CHECK_PATH=/broken breaks verify 'did not load'
# The new container never starts and the old one keeps answering 200.
bad_release; STUCK=true run apply || fail 'stuck apply'
breaks verify 'never reported release'
# Unreadable versions are recorded as unknown instead of stopping a Studio rollback.
[ "$(AZ_FAIL=true live web)" = unknown ] || fail 'unknown version'

[ "$(bash "$SCRIPTS/image-digest.sh" reg.io/site:tag)" = "sha256:$(printf 'd%.0s' {1..64})" ] || fail 'image digest'
if bash "$SCRIPTS/image-digest.sh" missing.io/site:tag > /dev/null 2>&1; then fail 'missing digest accepted'; fi
echo "rollback: $((PASS+3)) cases passed"
