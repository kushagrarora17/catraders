#!/usr/bin/env bash
# Print the registry digest of an image tag that was just pushed.
set -euo pipefail

image=${1:?}
docker inspect --format '{{json .RepoDigests}}' "$image" | jq -er --arg prefix "${image%:*}@" \
  'map(select(startswith($prefix)))[0] | ltrimstr($prefix)' | grep -xE 'sha256:[0-9a-f]{64}'
