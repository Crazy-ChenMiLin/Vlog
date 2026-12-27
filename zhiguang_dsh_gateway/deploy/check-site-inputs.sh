#!/usr/bin/env bash
# Readiness check only. Does not read key bodies, create containers, or change the manifest.
set -euo pipefail
[[ $# == 3 ]] || { echo 'Usage: check-site-inputs.sh <account-id-a> <account-id-b> <admin-account-id>' >&2; exit 2; }
a=$1 b=$2 admin=$3
for id in "$a" "$b" "$admin"; do
  [[ "$id" =~ ^[1-9][0-9]{0,18}$ ]] || { echo 'Expected a positive, exact Zhiguang account ID' >&2; exit 2; }
done
[[ "$a" != "$b" && "$a" != "$admin" && "$b" != "$admin" ]] || { echo 'Acceptance requires three distinct identities' >&2; exit 2; }
: "${ZG_DSH_MODEL_SECRET_DIR:?set the approved secret directory path (do not pass key contents)}"
: "${ZG_DSH_UID:?set the tenant runtime UID}"
[[ "$ZG_DSH_UID" =~ ^[1-9][0-9]*$ ]] || { echo 'Tenant runtime UID must not be root' >&2; exit 2; }
[[ "$ZG_DSH_MODEL_SECRET_DIR" = /* && -d "$ZG_DSH_MODEL_SECRET_DIR" && ! -L "$ZG_DSH_MODEL_SECRET_DIR" ]] || { echo 'Expected an existing absolute model secret directory' >&2; exit 2; }
status=0
for id in "$a" "$b"; do
  file="$ZG_DSH_MODEL_SECRET_DIR/u$id.model-key"
  if [[ -f "$file" && ! -L "$file" && -s "$file" ]] && [[ $(stat -c '%u:%a' -- "$file") == "$ZG_DSH_UID:600" ]]; then
    printf 'u%s: dedicated secret file ready\n' "$id"
  else
    printf 'u%s: dedicated owner-only secret file missing or unsafe\n' "$id" >&2
    status=1
  fi
done
printf 'Administrator identity must be confirmed with the actual site login; no owner tenant is created by this check.\n'
exit "$status"
