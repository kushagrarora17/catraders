#!/usr/bin/env bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SCRIPT="$ROOT/.github/scripts/deploy-hold.sh"
FIXTURE=$(mktemp -d)
trap 'rm -r "$FIXTURE"' EXIT
cat > "$FIXTURE/gh" <<'MOCK'
#!/usr/bin/env bash
[ "${API_FAIL:-false}" != true ] || exit 1
case "$*" in
  # Closed incidents must still count, so the query has to ask for every state.
  *"issues?state=all&labels=deploy-hold%3A${HELD:-none}&"*) echo 42 ;;
esac
MOCK
chmod +x "$FIXTURE/gh"
export PATH="$FIXTURE:$PATH" GH_TOKEN=test REPO=acme/catraders
PASS=0
check() {
  local target="$1" expected="$2" actual
  actual=$(DEPLOY_TARGET="$target" bash "$SCRIPT" 2> "$FIXTURE/err")
  [ "$actual" = "$expected" ] || { echo "FAIL: $target held by ${HELD:-none}: expected $expected, got $actual" >&2; exit 1; }
  [ "$expected" = false ] || grep -q 'Issue #42' "$FIXTURE/err" || { echo "FAIL: hold not reported" >&2; exit 1; }
  PASS=$((PASS+1))
}
check automotive false; check studio false
HELD=web check automotive true; HELD=worker check automotive true; HELD=studio check automotive false
HELD=studio check studio true; HELD=web check studio false
if API_FAIL=true DEPLOY_TARGET=studio bash "$SCRIPT" > /dev/null 2>&1; then
  echo "FAIL: an API error must not read as no hold" >&2; exit 1
fi
echo "deploy-hold: $((PASS+1)) cases passed"
