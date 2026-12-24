#!/usr/bin/env bash
# Print "true" when a rollback holds DEPLOY_TARGET (automotive or studio), else "false".
# The rollback workflow puts a deploy-hold:<component> label on the incident before it
# changes production. The label alone is the hold: closing the incident does not lift it.
# An API error fails the script, so a deploy never proceeds without knowing.
set -euo pipefail

: "${DEPLOY_TARGET:?}"
: "${REPO:?}"
: "${GH_TOKEN:?}"

case "$DEPLOY_TARGET" in
  # One workflow deploys both, so a hold on either stops it.
  automotive) components=(web worker) ;;
  studio) components=(studio) ;;
  *) echo "Unknown deployment target" >&2; exit 1 ;;
esac
[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || exit 1

held=false
for component in "${components[@]}"; do
  issues=$(gh api "repos/$REPO/issues?state=all&labels=deploy-hold%3A$component&per_page=100" --jq '.[].number')
  for issue in $issues; do
    held=true
    echo "::warning title=Production deployment held::Issue #$issue holds $component after a rollback. Nothing was deployed. Remove its deploy-hold:$component label to resume, then run the deploy workflow." >&2
  done
done
echo "$held"
