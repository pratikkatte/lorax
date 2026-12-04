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
  up|local|rebuild|test-csr)
    command -v node >/dev/null || { echo 'Node.js 22.12+ is required.' >&2; exit 1; }
    node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || major === 22 && minor < 12) process.exit(1)' || { echo 'Node.js 22.12+ is required.' >&2; exit 1; }
    command -v npm >/dev/null || { echo 'npm is required.' >&2; exit 1; }
    cd "$repo_dir"
    if [[ ! -d node_modules/@vitejs/plugin-react ]]; then npm ci --workspace @lorax/ucsc-track --workspace @lorax/core --include-workspace-root; fi
    npm --workspace @lorax/ucsc-track run build
    mkdir -p "$ucsc_dir/artifacts"
    if [[ "$action" == up ]]; then
      "${compose[@]}" stop lorax
      compose+=(-f "$ucsc_dir/compose.hosted.yaml")
      "${compose[@]}" up -d --wait --wait-timeout 300 ucsc
      "${compose[@]}" exec -T ucsc mysql hgcentral < "$ucsc_dir/seed-public-hubs.sql"
      node "$ucsc_dir/verify.mjs"
      exit 0
    fi
    mkdir -p "$ucsc_dir/data"
    ucsc_data_relative="$(node -e 'const fs = require("node:fs"); const d = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); if (!d.filePath?.startsWith("/data/")) throw new Error("Dataset filePath must start with /data/"); process.stdout.write(d.filePath.slice(6));' "$ucsc_dir/dataset.json")"
    source_file="$ucsc_dir/data/$ucsc_data_relative"
    if [[ "$ucsc_data_relative" == 1000Genomes/* && ! -f "$source_file.artifact/manifest.json" ]]; then
      project_dir="${LORAX_1KG_DIR:-$HOME/.lorax/projects/1000Genomes}"
      project_file="$project_dir/${ucsc_data_relative#1000Genomes/}"
      # Use the local project's pair only if it represents the staged dataset.
      if [[ -f "$project_file" ]] && { [[ ! -f "$source_file" ]] ||
          { [[ -f "$project_file.artifact/manifest.json" ]] && cmp -s "$source_file" "$project_file"; }; }; then
        compose+=(-f "$ucsc_dir/compose.csr.yaml")
        source_file="$project_file"
      fi
    fi
    if [[ "$action" == test-csr ]]; then
      [[ "$ucsc_data_relative" == 1000Genomes/1kg_chr20.trees.tsz && -f "$source_file.artifact/manifest.json" ]] || { echo "Select chr20 with its CSR artifact for test-csr." >&2; exit 1; }
    fi
    if [[ "$action" == rebuild ]]; then
      "${compose[@]}" build
    else
      docker image inspect lorax-ucsc:local >/dev/null 2>&1 || "${compose[@]}" build ucsc
      # Use the current CSR-capable backend; Docker caches unchanged layers.
      "${compose[@]}" build lorax
    fi
    if [[ "$ucsc_data_relative" == demo.trees && ! -f "$ucsc_dir/data/demo.trees" ]]; then
      "${compose[@]}" run --rm --no-deps -v "$ucsc_dir/data:/fixture-output" lorax \
        python /opt/generate_fixture.py /fixture-output/demo.trees
    fi
    if [[ ! -f "$source_file" ]]; then
      echo "Dataset missing: $source_file. Stage the ARG as described in integrations/ucsc/README.md." >&2
      exit 1
    fi
    "${compose[@]}" up -d --wait --wait-timeout 300
    "${compose[@]}" exec -T ucsc mysql hgcentral < "$ucsc_dir/seed-public-hubs.sql"
    node "$ucsc_dir/verify.mjs"
    if [[ "$action" == test-csr ]]; then
      LORAX_EXPECT_CSR=1 npm --workspace @lorax/ucsc-track run test:e2e -- --grep "renders real genealogies"
    fi
    "${compose[@]}" images --format json > "$ucsc_dir/artifacts/images.json"
    "${compose[@]}" exec -T ucsc cat /opt/lorax-ucsc/installer-revision.txt /opt/lorax-ucsc/ucsc-sha256.txt > "$ucsc_dir/artifacts/ucsc-build.txt"
    "${compose[@]}" exec -T ucsc sh -c 'sha256sum /usr/local/apache/htdocs/js/*.js' > "$ucsc_dir/artifacts/ucsc-javascript-sha256.txt"
    ;;
  down) "${compose[@]}" down ;;
  logs) "${compose[@]}" logs --tail 100 -f ;;
  test) cd "$repo_dir"; npm --workspace @lorax/ucsc-track test; npm --workspace @lorax/ucsc-track run test:e2e ;;
  *) echo "Usage: $0 {up|local|rebuild|down|logs|test|test-csr}" >&2; exit 1 ;;
esac
