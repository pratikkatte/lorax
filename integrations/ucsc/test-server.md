# Test the hosted Lorax track in UCSC

The hub, viewer, chromosome map, and coverage data are hosted on GCP under
https://api.lorax.in/lorax/. The viewer calls the existing Lorax API directly.
UCSC includes a small JavaScript bridge in its normal build and exposes two
hub settings to that script.

## Install the UCSC changes

**Requires edits to two UCSC C files and the JavaScript makefile, plus the new
bridge file. Rebuild and install `hgTracks` and its JavaScript after running the installer.**

1. [Download the installation bundle](https://raw.githubusercontent.com/pratikkatte/lorax/ucsc-lorax-track/integrations/ucsc/artifacts/lorax-ucsc-gcp.tar.gz),
   extract it, and enter the extracted `lorax-track` directory. Run
   `python3 ucsc/install.py /path/to/kent`. The installer adds the bridge include,
   exports the two hub settings, and registers the bridge in the JavaScript build.
   It checks all insertion points before writing and supports repeat runs.
2. Review the resulting changes in `hgTracks.c`, `imageV2.c`,
   `src/hg/js/makefile`, and the new `src/hg/js/loraxUcsc.js`.
   The included `ucsc/inline-lorax.patch` shows the source changes for UCSC v502.
3. Build and install hgTracks and its JavaScript through the site's normal
   development build procedure. Both the initial page and AJAX track responses
   must come from the patched hgTracks binary.
4. Remove the previous Lorax Apache includes if this vhost used the earlier
   prototype. Confirm the page loads `loraxUcsc.js` through the normal UCSC
   JavaScript include. Remove any old `ucsc-bridge.js` injection to avoid
   starting both bridges.

The hosted setup requires no Lorax Apache directives, API proxy, local viewer
directory, or site-wide `lorax-dataset.json`. UCSC itself continues using its
existing web server. The script also works when no Lorax hub is connected.

### Exact source changes

The installer applies these edits and copies `ucsc/loraxUcsc.js` to
`src/hg/js/loraxUcsc.js` in the kent checkout.

**`src/hg/hgTracks/hgTracks.c`** loads the bridge.

```diff
 jsIncludeFile("hgTracks.js", NULL);
+jsIncludeFile("loraxUcsc.js", NULL);
```

**`src/hg/hgTracks/imageV2.c`** exposes the hub settings to JavaScript.
Add this inside `jsonTdbSettingsBuild`, before `// Close with some standard vars`.

```c
char *loraxConfigUrl = trackDbSetting(track->tdb, "loraxConfigUrl");
char *loraxViewerUrl = trackDbSetting(track->tdb, "loraxViewerUrl");
if (loraxConfigUrl != NULL)
    jsonObjectAdd(ele, "loraxConfigUrl", newJsonString(loraxConfigUrl));
if (loraxViewerUrl != NULL)
    jsonObjectAdd(ele, "loraxViewerUrl", newJsonString(loraxViewerUrl));
```

**`src/hg/js/makefile`** includes the bridge in JavaScript installation.

```diff
-SYMLINKED_FILES=${UCSC_JS_FILES} ${JQUERY_FILES}
+SYMLINKED_FILES=${UCSC_JS_FILES} ${JQUERY_FILES} loraxUcsc.js
```

## Connect the hub

In **My Data → Track Hubs**, connect the public hub at

https://api.lorax.in/lorax/hub/hub.txt

Choose hg19 and open `chr20:30,000,001-30,020,000`. The Lorax row should
show interactive trees aligned with the ruler. Enter
`chr1:30,000,001-30,020,000` to test a chromosome change.

Pan or zoom in UCSC and in Lorax. Click an edge or sample for details, try
metadata coloring and filters, move the track row, and hide/show the track.
The first release supports one visible Lorax track.

## Hub configuration

Add these two settings inside each Lorax track’s trackDb stanza.

```
loraxConfigUrl https://api.lorax.in/lorax/datasets/1kg-hg19.json
loraxViewerUrl https://api.lorax.in/lorax/index.html
```

These two settings are additions supplied by this integration. When checking
the hub against the standard UCSC setting list, run
`hubCheck -checkSettings -version=https://genome.ucsc.edu/goldenPath/help/trackDb/trackDbHub.html -extra=ucsc/extra-settings.txt https://api.lorax.in/lorax/hub/hub.txt`.
The extra file declares the two settings to the validator while UCSC considers
adding them to its published trackDb specification.

The configuration identifies the assembly, dataset, version, API, chromosome
files, and coordinate offsets. The hub's genome stanza identifies the assembly
to UCSC. Future data sources use their own track and configuration. Every
published dataset must match its declared assembly.

The browser fetches the public configuration without credentials. Configuration
and viewer URLs must use HTTPS. The viewer URL defaults to `../index.html`
relative to the configuration URL when `loraxViewerUrl` is omitted.

## Build and publish

Build the test bundle by running these commands from the Lorax repository root.

```bash
npm ci --workspace @lorax/ucsc-track --workspace @lorax/core --include-workspace-root
npm --workspace @lorax/ucsc-track test
bash integrations/ucsc/package.sh
```

The archive is `integrations/ucsc/artifacts/lorax-ucsc-gcp.tar.gz`.
It contains the UCSC bridge and patch, the GCP static files, and these instructions.

To publish static files to the existing website bucket, use
`bash integrations/ucsc/deploy-hosted.sh`. The initial GCP setup routes
`api.lorax.in/lorax/*` to the website backend bucket, with all other API paths
using the existing backend service. The bucket allows public GET/HEAD CORS
requests so UCSC can read dataset configurations. Entrypoints and configuration
use `Cache-Control: no-cache`; content-hashed assets use immutable caching and gzip compression. The website's
normal deployment excludes the `lorax/` folder so it preserves these files.

If the deployment uses another hostname, update the hub's two URLs and the
configuration's `apiBase` before publishing. The viewer and API should share
a hostname to simplify browser connections.

## Repeat the hosted browser tests

With the patched local UCSC browser running at port 8000 and its legacy Lorax
Apache includes disabled, use the following command in the Lorax repository root.

```bash
LORAX_UCSC_HOSTED=1 npm --workspace @lorax/ucsc-track run test:e2e
```

The tests read the published configuration, connect the public hub, and inspect
the remote iframe through Playwright's frame API. The focused hosted checks also
test denied storage, session cookies, origin checks, and direct GCP requests.

## Troubleshooting

- A coverage bar alone means the UCSC bridge or exported track settings are missing.
- Use `window.loraxUcsc.getState()` in the UCSC page for bridge diagnostics.
- The viewer checks the exact parent origin using its referrer. Preserve an
  origin referrer for the iframe.
- The viewer's own `window.loraxTrack.getState()` reports loading and API errors.
  Inspect it in the iframe's browser console, since it is on another origin.
- A configuration error has a Retry button. Verify the URL and CORS response.
- Browsers may block persistent storage in embedded pages. The viewer can use
  its session ID in memory and authenticates the WebSocket with that ID.

To roll back the GCP routing, remove only the new `/lorax/*` path rule from
the API host's path matcher. Keep the existing API default backend.
