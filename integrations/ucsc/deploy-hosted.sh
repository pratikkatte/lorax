#!/usr/bin/env bash
set -euo pipefail
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$here/../.."
bucket="${LORAX_VIEWER_BUCKET:-lorax-website}"
npm --workspace @lorax/ucsc-track run build
# Upload hashed assets first. Configuration and entrypoints are published last.
gcloud storage cp --recursive --gzip-local=js,css --cache-control='public,max-age=31536000,immutable' \
  packages/ucsc-track/dist/assets "gs://$bucket/lorax/"
gcloud storage cp --recursive --cache-control='no-cache' \
  packages/ucsc-track/dist/hub packages/ucsc-track/dist/datasets "gs://$bucket/lorax/"
gcloud storage cp --cache-control='no-cache' \
  packages/ucsc-track/dist/index.html packages/ucsc-track/dist/loraxUcsc.js "gs://$bucket/lorax/"
