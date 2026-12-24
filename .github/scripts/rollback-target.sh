#!/usr/bin/env bash
# Resolve a rollback target from the delivery record of a successful production deploy, and
# print it as JSON. Reads only; run from a full checkout of main. Exits non-zero when the
# record can't be trusted or newer schema/configuration changes haven't been reviewed.
set -euo pipefail

: "${COMPONENT:?}"
: "${DELIVERY_RUN_ID:?}"
: "${REPO:?}"
: "${GH_TOKEN:?}"

stop() { echo "::error title=Rollback stopped::$*" >&2; exit 1; }

# contract: paths whose changes can make an older version incompatible with production today.
case "$COMPONENT" in
  web)
    workflow=azure-deploy.yml; jobs='["build-and-deploy","deploy-azure / build-and-deploy"]'
    repository=automotive-site; contract=(drizzle db iac/app/web_app.tf src/server/content-review/queue.ts studio/schemaTypes) ;;
  worker)
    workflow=azure-deploy.yml; jobs='["build-and-deploy","deploy-azure / build-and-deploy"]'
    repository=content-review-worker
    contract=(src/server/content-review/queue.ts iac/app/content_review.tf studio/schemaTypes) ;;
  studio)
    workflow=studio-deploy.yml; jobs='["deploy","deploy-studio / deploy"]'
    contract=(studio/schemaTypes) ;;
  *) stop "Unknown component" ;;
esac
[[ "$DELIVERY_RUN_ID" =~ ^[0-9]+$ ]] || stop "The delivery run ID must be a number"
[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || stop "Unexpected repository name"

work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
api="repos/$REPO/actions"

gh api "$api/runs/$DELIVERY_RUN_ID" > "$work/run.json" || stop "Run $DELIVERY_RUN_ID was not found"
jq -e --arg repo "$REPO" --arg workflow ".github/workflows/$workflow" '
  (.path == ".github/workflows/ci.yml" or .path == $workflow) and .head_branch == "main"
  and .head_repository.full_name == $repo and (.event == "push" or .event == "workflow_dispatch")' \
  "$work/run.json" > /dev/null || stop "Run $DELIVERY_RUN_ID is not a production delivery of $COMPONENT from main"
sha=$(jq -r .head_sha "$work/run.json")

# The other component may have failed in the same run, so check this deploy job, not the run.
gh api "$api/runs/$DELIVERY_RUN_ID/jobs?per_page=100" > "$work/jobs.json"
jq -e --argjson names "$jobs" 'any(.jobs[]; (.name | IN($names[])) and .conclusion == "success")' \
  "$work/jobs.json" > /dev/null || stop "The $COMPONENT deployment did not succeed in run $DELIVERY_RUN_ID"

gh api "$api/runs/$DELIVERY_RUN_ID/artifacts?per_page=100" > "$work/artifacts.json"
artifact=$(jq -r --arg name "delivery-$COMPONENT" \
  '[.artifacts[] | select(.name == $name and .expired == false)] | max_by(.created_at) | .id // empty' "$work/artifacts.json")
[ -n "$artifact" ] || stop "Run $DELIVERY_RUN_ID has no unexpired delivery-$COMPONENT record"
gh api "$api/artifacts/$artifact/zip" > "$work/record.zip"
unzip -p "$work/record.zip" "delivery-$COMPONENT.json" > "$work/record.json" || stop "The delivery record is unreadable"
jq -e --arg component "$COMPONENT" --arg sha "$sha" \
  '.component == $component and .sha == $sha and .smoke_checks == "passed"' "$work/record.json" > /dev/null ||
  stop "The delivery record does not show a healthy $COMPONENT deployment of $sha"

if [ "$COMPONENT" = studio ]; then
  reference=$(jq -r '.deploy_id // empty' "$work/record.json")
  [[ "$reference" =~ ^[0-9a-f]{24}$ ]] || stop "The delivery record has no Netlify deploy ID"
else
  : "${ACR_LOGIN_SERVER:?}"
  digest=$(jq -r '.digest // empty' "$work/record.json")
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] ||
    stop "The delivery record has no image digest (it predates rollback support); follow the manual procedure in docs/lifecycle.md"
  reference="$ACR_LOGIN_SERVER/$repository@$digest"
fi

git merge-base --is-ancestor "$sha" HEAD || stop "$sha is not in the history of main"

# Migrations are never reversed, so the older version has to run on today's schema.
if [ "$COMPONENT" = web ]; then
  while IFS= read -r file; do
    # Whole statements on one line each, without comments or grants, so a clause can't hide on the next line.
    statements=$(sed -E 's/--.*$//' "$file" | tr '\n' ' ' |
      sed -E 's/\b(GRANT|REVOKE)\b[^;]*//Ig' | tr ';' '\n')
    required=$(grep -iE '\bADD +COLUMN\b.*\bNOT +NULL\b' <<< "$statements" | grep -viE '\bDEFAULT\b' || true)
    if grep -qiE '\b(DROP +(TABLE|COLUMN|TYPE|SCHEMA|DEFAULT)|RENAME|SET +DATA +TYPE|SET +NOT +NULL)\b|\bALTER +(COLUMN +)?[^ ]+ +TYPE\b|\bTRUNCATE\b|\bDROP +"' <<< "$statements" ||
       [ -n "$required" ]; then
      stop "$file, applied since $sha, changes the schema in a way the older version may not survive. Recovery needs a separate database plan"
    fi
  done < <(git diff --name-only --no-renames --diff-filter=AM "$sha" HEAD -- 'drizzle/*.sql')
fi

changes=$(git diff --name-only --no-renames "$sha" HEAD -- "${contract[@]}")
if [ -n "$changes" ]; then
  # Naming the newest change ties the confirmation to what was reviewed.
  newest=$(git log -1 --format=%H "$sha..HEAD" -- "${contract[@]}")
  if [ "${REVIEWED_CHANGE:-}" != "$newest" ]; then
    printf 'Changed since %s:\n%s\n' "$sha" "$changes" >&2
    stop "Schema or configuration changed after $sha. Check that the older $COMPONENT works with the changes listed above, then run again with reviewed_change=$newest"
  fi
fi

jq -n --arg component "$COMPONENT" --arg sha "$sha" --arg reference "$reference" \
  --arg run "https://github.com/$REPO/actions/runs/$DELIVERY_RUN_ID" \
  '{component:$component,sha:$sha,reference:$reference,delivery_run:$run}'
