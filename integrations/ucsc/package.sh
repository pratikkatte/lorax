#!/usr/bin/env bash
set -euo pipefail
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$here/../.."
npm --workspace @lorax/ucsc-track run build
mkdir -p "$here/artifacts"
stage="$(mktemp -d "$here/artifacts/package.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/lorax-track/gcp" "$stage/lorax-track/ucsc"
cp -R packages/ucsc-track/dist "$stage/lorax-track/gcp/lorax"
cp packages/ucsc-track/dist/loraxUcsc.js "$stage/lorax-track/ucsc/"
cp "$here/kent/inline-lorax.patch" "$here/kent/install.py" "$here/kent/extra-settings.txt" "$stage/lorax-track/ucsc/"
cp LICENSE "$stage/lorax-track/"
cp "$here/test-server.md" "$stage/lorax-track/INSTALL.md"
COPYFILE_DISABLE=1 tar --exclude='lorax-track/gcp/lorax/hub/chr20.bb' \
    -C "$stage" -czf "$stage/lorax-ucsc-gcp.tar.gz" lorax-track
mv "$stage/lorax-ucsc-gcp.tar.gz" "$here/artifacts/"
echo "$here/artifacts/lorax-ucsc-gcp.tar.gz"
