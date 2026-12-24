#!/usr/bin/env bash
# Inspect or roll back one production component. Nothing is rebuilt here.
#   versions           print the live version of every component as JSON
#   check              confirm the target still exists where it was published
#   apply              switch COMPONENT to the target
#   verify             wait until COMPONENT serves TARGET_SHA and passes its smoke checks
# COMPONENT is web, worker or studio. TARGET_REFERENCE is an image digest reference or a
# Netlify deploy ID, from rollback-target.sh.
set -euo pipefail

WEB_ORIGIN=https://caelitelube.com
STUDIO_ORIGIN=https://sanity.caelitelube.com
NETLIFY_API=https://api.netlify.com/api/v1
ARM=https://management.azure.com
ATTEMPTS=${VERIFY_ATTEMPTS:-60}
SLEEP_SECONDS=${VERIFY_SLEEP_SECONDS:-10}

fail() { echo "::error title=${COMPONENT:-production} ${action}::$*" >&2; exit 1; }

netlify() { curl --fail --silent --show-error --max-time 60 -H "Authorization: Bearer ${NETLIFY_AUTH_TOKEN:?}" "$@"; }

studio_site() { netlify "$NETLIFY_API/sites/${NETLIFY_SITE_ID:?}"; }

web_id() { az webapp show -g "${RESOURCE_GROUP:?}" -n "${WEBAPP_NAME:?}" --query id -o tsv; }

web_image() {
  az webapp config show -g "${RESOURCE_GROUP:?}" -n "${WEBAPP_NAME:?}" --query linuxFxVersion -o tsv | sed 's/^DOCKER|//'
}

# The commit in the release.json that the deploy workflow packs into the worker.
worker_sha() {
  local host
  host=$(az functionapp show -g "${RESOURCE_GROUP:?}" -n "${REVIEW_FUNCTION_APP:?}" \
    --query "enabledHostNames[?contains(@, '.scm.')] | [0]" -o tsv) || return 1
  [ -n "$host" ] || return 1
  az rest --method get --resource "$ARM" --url "https://$host/api/vfs/site/wwwroot/release.json" -o json | jq -er .sha
}

worker_running() {
  local id
  id=$(az functionapp show -g "${RESOURCE_GROUP:?}" -n "${REVIEW_FUNCTION_APP:?}" --query id -o tsv) || return 1
  az rest --method get --url "$ARM$id/hostruntime/admin/host/status?api-version=2024-04-01" -o json |
    jq -e '.state == "Running" and ((.errors // []) | length == 0)' > /dev/null &&
    az rest --method get --url "$ARM$id/hostruntime/admin/functions/contentReview/status?api-version=2024-04-01" -o json |
    jq -e '(.errors // []) | length == 0' > /dev/null
}

web_running() {
  curl --fail --silent --show-error --max-time 60 -H 'Cache-Control: no-cache' "$WEB_ORIGIN/api/health" |
    jq -e --arg sha "$TARGET_SHA" '.status == "ok" and .release == $sha' > /dev/null
}

worker_ready() { [ "$(worker_sha)" = "$TARGET_SHA" ] && worker_running; }

studio_ready() { studio_site | jq -e --arg id "$TARGET_REFERENCE" '.published_deploy.id == $id' > /dev/null; }

wait_for() {
  local attempt
  for ((attempt = 1; attempt <= ATTEMPTS; attempt++)); do
    if "$@"; then return 0; fi
    echo "Attempt $attempt/$ATTEMPTS: $COMPONENT is not serving $TARGET_SHA yet"
    sleep "$SLEEP_SECONDS"
  done
  return 1
}

fetch() { curl --fail --silent --show-error --location --max-time 60 --retry 6 --retry-all-errors --retry-delay "$SLEEP_SECONDS" "$1" -o "$2"; }

versions() {
  local web worker studio
  web=$(web_image) && [ -n "$web" ] || web=unknown
  worker=$(worker_sha) || worker=unknown
  studio=$(studio_site | jq -er .published_deploy.id) || studio=unknown
  jq -cn --arg web "$web" --arg worker "$worker" --arg studio "$studio" '{web:$web,worker:$worker,studio:$studio}'
}

check() {
  case "$COMPONENT" in
    web | worker)
      docker manifest inspect "$TARGET_REFERENCE" > /dev/null || fail "$TARGET_REFERENCE is not in the registry" ;;
    studio)
      netlify "$NETLIFY_API/deploys/$TARGET_REFERENCE" |
        jq -e --arg site "$NETLIFY_SITE_ID" --arg title "GitHub CI $TARGET_SHA" \
          '.site_id == $site and .state == "ready" and .context == "production" and .title == $title' > /dev/null ||
        fail "Netlify deploy $TARGET_REFERENCE is not a retained production deploy of $TARGET_SHA" ;;
  esac
}

apply() {
  local work container
  case "$COMPONENT" in
    web)
      az rest --method patch --url "$ARM$(web_id)/config/web?api-version=2024-04-01" \
        --body "$(jq -cn --arg image "DOCKER|$TARGET_REFERENCE" '{properties:{linuxFxVersion:$image}}')" > /dev/null
      [ "$(web_image)" = "$TARGET_REFERENCE" ] || fail "App Service did not accept $TARGET_REFERENCE" ;;
    worker)
      work=$(mktemp -d)
      docker pull --quiet "$TARGET_REFERENCE"
      # The image only carries the zip; it is never run, but docker create needs a command.
      container=$(docker create "$TARGET_REFERENCE" /none)
      docker cp "$container:/deploy.zip" "$work/deploy.zip"
      [ "$(unzip -p "$work/deploy.zip" release.json | jq -r .sha)" = "$TARGET_SHA" ] ||
        fail "The stored package is not $TARGET_SHA"
      az functionapp deployment source config-zip -g "$RESOURCE_GROUP" -n "$REVIEW_FUNCTION_APP" \
        --src "$work/deploy.zip" --only-show-errors > /dev/null ;;
    studio)
      netlify -X POST "$NETLIFY_API/sites/$NETLIFY_SITE_ID/deploys/$TARGET_REFERENCE/restore" > /dev/null ;;
  esac
}

verify() {
  local work
  work=$(mktemp -d)
  case "$COMPONENT" in
    web)
      # The old container keeps answering until the new one is up, so match the release first.
      wait_for web_running || fail "$WEB_ORIGIN never reported release $TARGET_SHA"
      ORIGIN=$WEB_ORIGIN bash "$(dirname "$0")/warmup-site.sh"
      check_path "$WEB_ORIGIN" "$work" ;;
    worker)
      wait_for worker_ready || fail "The worker never ran $TARGET_SHA without errors" ;;
    studio)
      wait_for studio_ready || fail "Netlify is not publishing $TARGET_REFERENCE"
      fetch "$STUDIO_ORIGIN/" "$work/root.html"
      fetch "$STUDIO_ORIGIN/structure" "$work/route.html"
      grep -q '<html' "$work/root.html" || fail "$STUDIO_ORIGIN/ is not the Studio"
      cmp "$work/root.html" "$work/route.html" || fail "/structure does not load the Studio"
      check_path "$STUDIO_ORIGIN" "$work"
      if studio_site | jq -e '.published_deploy.locked == true' > /dev/null; then
        echo "::warning title=Netlify deploys are locked::Unlock them in Netlify before the next Studio release."
      fi ;;
  esac
}

# Optional page for the capability the incident affected.
check_path() {
  [ -n "${CHECK_PATH:-}" ] || return 0
  fetch "$1$CHECK_PATH" "$2/affected" || fail "$1$CHECK_PATH did not load"
}

action=${1:-}
case "$action" in
  versions) versions ;;
  check | apply | verify)
    : "${COMPONENT:?}" "${TARGET_SHA:?}" "${TARGET_REFERENCE:?}"
    case "$COMPONENT" in web | worker | studio) ;; *) fail "Unknown component" ;; esac
    "$action" ;;
  *) echo "Usage: $0 versions|check|apply|verify" >&2; exit 1 ;;
esac
