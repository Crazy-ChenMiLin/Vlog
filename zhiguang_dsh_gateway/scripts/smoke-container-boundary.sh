#!/usr/bin/env bash
# Disposable Linux test only. Requires a locally verified DSH image and Docker.
# This starts native DSH under the tested mount topology; it does not install a gateway runtime backend.
set -euo pipefail
image=${1:?Usage: smoke-container-boundary.sh <local DSH image>}
root=$(mktemp -d "${TMPDIR:-/tmp}/zg-container-boundary.XXXXXXXX")
trap 'rm -f -- "$root/alpha/identity.txt" "$root/beta/identity.txt"; rmdir -- "$root/alpha" "$root/beta" "$root"' EXIT
mkdir "$root/alpha" "$root/beta"
# Only the synthetic fixture directory is mounted; it must be traversable by UID 1000.
chmod 755 "$root/alpha" "$root/beta"
for account in alpha beta; do printf '%s' "$account" > "$root/$account/identity.txt"; done
gateway=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
# Git Bash returns a POSIX spelling; Docker Desktop expects a native path for bind sources.
if command -v cygpath >/dev/null 2>&1; then
  gateway=$(cygpath -am "$gateway")
fi
for account in alpha beta; do
  docker run --rm --pull never --network none --user 1000:1000 --read-only --cap-drop ALL \
    --security-opt no-new-privileges --pids-limit 150 --memory 1024m \
    --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777,size=192m \
    --mount "type=bind,source=$gateway,target=/work,readonly" -w /work \
    -e DSH_INSTALL_DIR=/app/node_modules/@deepseek-ai/dsh \
    --mount "type=bind,source=$root/$account,target=/fixture,readonly" --entrypoint node "$image" -e '
      const assert = require("node:assert/strict"), fs = require("node:fs");
      assert.equal(process.getuid(), 1000);
      assert.equal(fs.readFileSync("/fixture/identity.txt", "utf8"), process.argv[1]);
      assert.deepEqual(fs.readdirSync("/fixture"), ["identity.txt"]);
      assert.throws(() => fs.statSync("/other/identity.txt"), { code: "ENOENT" });
      assert.throws(() => fs.writeFileSync("/app/probe", ""), { code: "EROFS" });
      console.log("Isolated workspace fixture verified:", process.argv[1]);
      const run = require("node:child_process").spawnSync(process.execPath, ["scripts/smoke-native-http.mjs"], { stdio: "inherit", timeout: 75000 });
      assert.ifError(run.error);
      assert.equal(run.status, 0);
    ' "$account"
done
