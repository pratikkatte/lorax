#!/usr/bin/env bash
set -euo pipefail
ucsc_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd -- "$ucsc_dir/../.." && pwd)"
compose=(docker compose -f "$ucsc_dir/compose.yaml")
action="${1:-up}"
command -v docker >/dev/null || { echo 'Install Docker Desktop first.' >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo 'Start Docker Desktop, then run this command again.' >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo 'Docker Compose v2 is required.' >&2; exit 1; }

case "$action" in
  up|rebuild)
    command -v node >/dev/null || { echo 'Node.js 22.12+ is required.' >&2; exit 1; }
    node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || major === 22 && minor < 12) process.exit(1)' || { echo 'Node.js 22.12+ is required.' >&2; exit 1; }
    command -v npm >/dev/null || { echo 'npm is required.' >&2; exit 1; }
    cd "$repo_dir"
    if [[ ! -d node_modules/@vitejs/plugin-react ]]; then npm ci; fi
    npm --workspace @lorax/ucsc-track run build
    mkdir -p "$ucsc_dir/data" "$ucsc_dir/artifacts"
    if [[ "$action" == rebuild ]]; then
      "${compose[@]}" build
    else
      # Reuse the tested runtime: rebuilding can download newer UCSC CGIs even
      # when the installer revision is unchanged.
      docker image inspect lorax-ucsc:local >/dev/null 2>&1 || "${compose[@]}" build ucsc
      docker image inspect lorax-ucsc-backend:local >/dev/null 2>&1 || "${compose[@]}" build lorax
    fi
    ucsc_data_relative="$(node -e 'const fs = require("node:fs"); const d = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); if (!d.filePath?.startsWith("/data/")) throw new Error("Dataset filePath must start with /data/"); process.stdout.write(d.filePath.slice(6));' "$ucsc_dir/dataset.json")"
    if [[ "$ucsc_data_relative" == demo.trees && ! -f "$ucsc_dir/data/demo.trees" ]]; then
      "${compose[@]}" run --rm --no-deps -v "$ucsc_dir/data:/fixture-output" lorax \
        python /opt/generate_fixture.py /fixture-output/demo.trees
    fi
    if [[ ! -f "$ucsc_dir/data/$ucsc_data_relative" ]]; then
      echo "Dataset missing: $ucsc_dir/data/$ucsc_data_relative. Stage the ARG as described in integrations/ucsc/README.md." >&2
      exit 1
    fi
    "${compose[@]}" up -d --wait --wait-timeout 300
    node "$ucsc_dir/verify.mjs"
    "${compose[@]}" images --format json > "$ucsc_dir/artifacts/images.json"
    "${compose[@]}" exec -T ucsc cat /opt/lorax-ucsc/installer-revision.txt /opt/lorax-ucsc/ucsc-sha256.txt > "$ucsc_dir/artifacts/ucsc-build.txt"
    "${compose[@]}" exec -T ucsc sh -c 'sha256sum /usr/local/apache/htdocs/js/*.js' > "$ucsc_dir/artifacts/ucsc-javascript-sha256.txt"
    ;;
  down) "${compose[@]}" down ;;
  logs) "${compose[@]}" logs --tail 100 -f ;;
  test) cd "$repo_dir"; npm --workspace @lorax/ucsc-track test; npm --workspace @lorax/ucsc-track run test:e2e ;;
  *) echo "Usage: $0 {up|rebuild|down|logs|test}" >&2; exit 1 ;;
esac
