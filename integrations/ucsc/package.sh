#!/usr/bin/env bash
set -euo pipefail
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$here/../.."
npm --workspace @lorax/ucsc-track run build
mkdir -p "$here/artifacts"
stage="$(mktemp -d "$here/artifacts/package.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/lorax-track/htdocs"
cp -R packages/ucsc-track/dist "$stage/lorax-track/htdocs/lorax"
cp "$here/datasets/1kg-hg19-gcp.json" "$stage/lorax-track/htdocs/lorax-dataset.json"
cp "$here/apache-gcp.conf" "$here/apache-lorax.conf" LICENSE "$stage/lorax-track/"
cp "$here/test-server.md" "$stage/lorax-track/INSTALL.md"
COPYFILE_DISABLE=1 tar --exclude='lorax-track/htdocs/lorax/hub/chr20.bb' \
    -C "$stage" -czf "$stage/lorax-ucsc-gcp.tar.gz" lorax-track
mv "$stage/lorax-ucsc-gcp.tar.gz" "$here/artifacts/"
echo "$here/artifacts/lorax-ucsc-gcp.tar.gz"
