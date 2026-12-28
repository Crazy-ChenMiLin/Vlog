#!/usr/bin/env bash
# Run on the trusted GitHub-hosted job after fetching history from the official origin.
set -euo pipefail
head=${GITHUB_SHA:?}
mode=${GITHUB_EVENT_NAME:?}
[[ "$head" =~ ^[0-9a-f]{40}$ && $(git rev-parse HEAD) == "$head" ]]
case "$mode" in
  push) base=${PUSH_BEFORE:?} ;;
  workflow_dispatch) base=$(git rev-parse "$head^1") ;;
  *) exit 1 ;;
esac
[[ "$base" =~ ^[0-9a-f]{40}$ && ! "$base" =~ ^0+$ ]]
out=${1:?artifact path required}
work=$(mktemp -d)
trap 'rm -f -- "$work/boundary" "$work/objects.pack"; rmdir -- "$work"' EXIT
for sha in "$head" "$base"; do
  [[ $(git cat-file -t "$sha") == commit ]]
  git cat-file -e "$sha^{tree}"
done
# Include exact commit snapshots, not all history. Both ends are shallow boundaries.
printf '%s\n' "$head" "$base" | sort -u > "$work/boundary"
{
  cat "$work/boundary"
  for sha in "$head" "$base"; do git rev-list --objects "$(git rev-parse "$sha^{tree}")"; done
} | cut -d' ' -f1 | sort -u | git pack-objects --stdout > "$work/objects.pack"
[[ $(stat -c %s "$work/objects.pack") -le 67108864 ]] || { echo 'Snapshot exceeds optional artifact budget' >&2; exit 1; }
mv -- "$work/objects.pack" "$out"
printf 'Pack prepared for verified approval head=%s base=%s\n' "$head" "$base"
