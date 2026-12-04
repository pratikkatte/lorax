# Lorax inside a local UCSC Genome Browser

This prototype adds an interactive Lorax viewer to UCSC's actual `hgTracks`
page. A standard hg19 track hub enables the hosted 1000 Genomes autosomes.
It runs on your computer at **http://127.0.0.1:8000**.

The hosted viewer opens at `chr20:30,000,001-30,020,000` and loads trees for the
current chromosome from the GCP service. It covers **chr1–chr22 on GRCh37/hg19**.
The local-backend presets use a single chromosome 20 file or a synthetic chromosome 2 fixture.

## Start and stop

For an existing UCSC developer vhost, use the [Lorax bundle and Apache setup instructions](test-server.md).
To test that same GCP backend from a local Genome Browser, run:

```bash
./integrations/ucsc/dev.sh up
```

Use Docker Compose v2 with support for the `!reset` tag, Node.js 22.12+ and npm.
The first run downloads UCSC software and may use several GB of disk. The UCSC
container uses `linux/amd64`. The launcher stops this project's local Lorax service,
starts the Genome Browser, checks GCP health and hub registration, and prints
the test URL. The GCP service reads the selected file in its `1000Genomes` project.

```bash
./integrations/ucsc/dev.sh down  # stop; keep datasets, database, and caches
./integrations/ucsc/dev.sh logs  # inspect both services
./integrations/ucsc/dev.sh test  # focused unit tests and real-browser checks
./integrations/ucsc/dev.sh local # use the local Lorax service and dataset.json
./integrations/ucsc/dev.sh rebuild # rebuild and launch the local-backend variant
```

Install the test browser once if needed: `npx playwright install chromium`.
Do not use `docker compose down -v` unless you intend to discard local UCSC
sessions/caches. Only the UCSC web port is published, bound to loopback.
The hosted setup uses `/lorax-api/`. The local-backend variant uses `/api/`.

## Activate the Lorax track

[Open the local Genome Browser with the Lorax hub](http://127.0.0.1:8000/cgi-bin/hgTracks?db=hg19&position=chr20%3A30000001-30020000&hubUrl=http%3A%2F%2F127.0.0.1%2Florax%2Fhub%2Fhub.txt&lorax1kgChr20=dense).
The link opens a covered hg19 interval and enables **Lorax**. In a fresh
session without the hub, the Genome Browser opens without the viewer.

To connect manually, choose **My Data → Track Hubs → Connected Hubs**, enter
`http://127.0.0.1/lorax/hub/hub.txt` and click **Add Hub**. Follow the
human hg19 assembly link on the confirmation page and open
`chr20:30,000,001-30,020,000`. The CGI fetches the hub on port 80 inside the
UCSC container. Your browser reaches hgTracks on port 8000.
Use the native **Lorax** visibility menu and **Refresh** to hide or show
the viewer. **Disconnect** in the Lorax group removes the hub from your session.

Enter `chr1:30,000,001-30,020,000` in the UCSC position box to switch from
chromosome 20 to chromosome 1. The hosted hub's `autosomes.bb` has one BED3
interval per autosome, spanning its hg19 reference length. The viewer selects
the corresponding file from [the hosted chromosome map](datasets/1kg-hg19-gcp.json).
The internal track name `lorax1kgChr20` preserves existing hub links and visibility settings.
The local-backend preset serves its chromosome 20 hub at the same URL.

With the hosted setup running, repeat the per-chromosome browser checks from the repository root:

```bash
npm --workspace @lorax/ucsc-track run test:e2e -- autosomes.spec.js --workers=2
```

The [dev-server guide](test-server.md) includes the public-backend configuration
and the activation link format for another UCSC vhost.

## Automatic CSR loading

Local-backend startup (`dev.sh local`) enables CSR discovery. Place the artifact directory
beside the staged source as `<filename>.artifact/`. For 1000 Genomes, the launcher
also checks `${LORAX_1KG_DIR:-$HOME/.lorax/projects/1000Genomes}` for the matching
pair. A valid artifact supplies the genealogies. If it is absent or the backend
rejects it, Lorax opens the tree-sequence source. Keep the source available for
validation and fallback.

## Test chromosome 20 with the CSR v4 artifact

With the chr20 preset active, run `./integrations/ucsc/dev.sh test-csr`. This builds
the current backend and uses the same dataset selection as normal startup. Set `LORAX_1KG_DIR` if the project lives outside
`~/.lorax/projects/1000Genomes`. The local resolver checks the source file’s
size and timestamp against the adjacent artifact manifest.

The Playwright check opens hgTracks and requires both rendered genealogies and
the backend-reported `lorax-csr-v4` format. Falling back to the source fails
the test. The CSR setup stays running for interactive use.

## Stage the chromosome 20 file

The compressed ARG is local data and is not committed to Git. This machine has
a byte-identical staged copy; on a fresh checkout, run these commands from the
repository before starting the browser:

```bash
mkdir -p integrations/ucsc/data/1000Genomes
cp -p "$HOME/.lorax/projects/1000Genomes/1kg_chr20.trees.tsz" integrations/ucsc/data/1000Genomes/
cp integrations/ucsc/datasets/1kg-hg19-chr20.json integrations/ucsc/dataset.json
./integrations/ucsc/dev.sh local
```

Both the original and staged file have SHA-256
`3cfff2974e98066b75cc2d87ce5f3807bf414cb2882f7db4a4dd8f04ca6e5dce`.
The backend reads `/data/1000Genomes/1kg_chr20.trees.tsz` through the existing
read-only data mount. The original file is unchanged and no sample reduction or
coordinate rewriting is performed.

The [original conversion script](https://github.com/mcveanlab/treeseq-inference/blob/bda0904cb66d077efd9875230720620ba523c3ae/human-data/convert.py#L152)
retained one-based VCF positions and padded the sequence length by two bases.
All 22 hosted files use an offset of −1. The viewer checks the sequence length
returned by GCP against the selected chromosome's entry. For example, the
[hg19 reference length](https://hgdownload.soe.ucsc.edu/goldenPath/hg19/bigZips/hg19.chrom.sizes)
for chr20 is 63,025,520 bp.

- File length: `63025522`; chromosome length: `63025520`; offset: `-1`.
- UCSC zero-based chromosome coordinate = file coordinate minus one.
- The initial displayed window maps to file interval `[30000001, 30020001)`.
- Valid chromosome coverage `[0, 63025520)` maps to file `[1, 63025521)`;
  padding at either end is excluded from navigation.

This correction is specific to the verified file provenance; do not infer it
from the `.tsz` extension. Its time units are recorded as `unknown` in the file.

To reopen the earlier synthetic demo instead:

```bash
cp integrations/ucsc/datasets/demo-hg19-chr2.json integrations/ucsc/dataset.json
./integrations/ucsc/dev.sh local
```

The launcher generates `demo.trees` if that preset is selected and the fixture
is absent. Switching back uses the chromosome 20 preset command above.

## Explore the track

- UCSC coordinate entry, zoom buttons, drag selection, and panning update Lorax.
- In Lorax, drag or scroll horizontally to pan the genomic interval. Ctrl+wheel
  zooms the genomic axis. UCSC updates after the gesture settles (about 200 ms).
- Vertical wheel over the trees zooms tree time. Vertical wheel over the time
  axis pans time. These gestures do not change UCSC's genomic position.
- Use the native track visibility control for the Lorax hub. Presets
  without a `hubTrack` setting (including the synthetic demo) retain the
  **Show Lorax** checkbox. Hiding the viewer releases its iframe and connection.
- **Color by** selects a metadata field, grouped by individual, node, or population
  source. Chromosome 20 starts with **Population** (`name`); **Super Population**
  is also available. All samples start enabled. **Legend** explains the colors;
  missing annotations retain neutral tip colors. Coloring applies to sample tips,
  not inferred ancestral population assignments.
- **Search & Filter** opens the website’s metadata panel. Choose a field, search its
  values, and enable or remove groups. Search tags and lineage highlights apply
  to the visible trees. Closing the panel preserves the current filters.
- Hover an edge for its parent/child IDs and times, matching edges in other visible
  trees, and descendant highlights. **Highlight descendants** starts enabled.
  Click an edge to pin that ancestry and open tree/edge details. Pins survive
  navigation within the dataset; **Clear selection** removes them and closes details.
- Hover a leaf for its node ID, time, and selected metadata value. Click it for
  node, individual, population, and tree details. Hovering uses local data; clicks
  fetch comprehensive details through the existing backend service.
- Click the blue background behind a tree to zoom both browsers to its interval.
  Tree-time zoom/pan is preserved. The first/last tree is clipped to chromosome
  coverage, excluding file padding without shifting the interval.

The compact controls occupy 36 pixels of the existing 360-pixel iframe; the
remaining height is the canvas. Legend and details popovers are scrollable,
constrained to the visible iframe area, and do not change genomic width. Use
their close button or Escape to dismiss them; dismissal alone preserves a pin.
The metadata field and descendant toggle are stored locally per dataset across
refresh/hide/show. Pins, hover state, and open inspectors reset when the iframe is
recreated or the backend reconnects. Details failures offer Retry; superseded,
dismissed, or disconnected requests cannot replace the current inspector.

UCSC's ruler supplies absolute chromosome coordinates. Lorax's own coordinate
labels are disabled; its time axis occupies UCSC's label gutter. Genealogy
layouts inside each interval are diagrams, not per-sample genomic positions.

The optional chromosome 2 fixture is explicitly **synthetic**: eight shared sample tips,
200 changing local genealogies, and a 1 Mb sequence. The arbitrary hg19 placement
demonstrates software integration; it is not inferred human ancestry at MCM6.

## Replace the fixture with your ARG

1. Put an assembly-matched `.trees` or `.trees.tsz` file in `integrations/ucsc/data/`.
2. Edit `dataset.json`: set `id`, `label`, `assembly`, `chrom`, `filePath`
   (`/data/your-file.trees` inside the backend), `offset`, `length`, optional
   `chromosomeLength`, optional `defaultColorBy` (a metadata field key), and
   `initialPosition` (UCSC's one-based display syntax).
   For a local-only preset, omit `hubTrack`. To use hub activation, update
   the bundled hub and its coverage file for the new data and set `hubTrack`
   to the track name in the hub.
3. Run `dev.sh local` again and open its printed URL. Existing ARG files are never
   overwritten by the fixture generator.

`length` must equal the tree sequence's `sequence_length`. If the file preserves
zero-based whole-chromosome coordinates, use `offset: 0`, even if ancestry covers only a
small region. If coordinates have been rebased to zero for a region, set `offset`
to that region's zero-based chromosome start. This adapter does not perform
liftover or infer an assembly from the filename. Signed offsets support verified
coordinate conventions such as the chromosome 20 file above. `chromosomeLength`,
when provided, caps navigation at the reference's end; all datasets are also
clipped at chromosome coordinate zero. Configurations without any valid overlap
are rejected. Existing presets without `chromosomeLength` retain their coverage.
For coloring, a saved field that exists in the current dataset takes precedence
over `defaultColorBy`, then Lorax's existing dataset/default-key behavior applies.

For the demo, chromosome coverage is `[136000000, 137000000)` and local coverage
is `[0, 1000000)`. Display `chr2:136597196-136634013` therefore maps to local
`[597195, 634013)`. A displayed single base `chr2:136608645-136608645` maps to
`[608644, 608645)`.

## How the integration works

Apache serves `/lorax/` and proxies the session and Socket.IO connection to Lorax.
Both the local mirror and the dev vhost use the same Apache configuration to add
the Lorax script to full `hgTracks` HTML responses. The script mounts a same-origin iframe in the track
table and wraps UCSC's `genomePos.set`, `imageV2.afterReload`, and navigation
hooks. It measures the clipped `sliceDiv` portal, not the wider panning image.
The adapter also preserves the iframe during UCSC's `dragReorder.sort`: native
track rows move around the embedded row without disconnecting its document.

The iframe reuses `LoraxProvider`, `LoraxDeckGL`, the existing `queryFile` loading
path, and existing interval/layout workers. It uses imperative coordinate
updates for host navigation and the actual camera callback for outbound gestures.
The provider's `urlSyncEnabled={false}` leaves the frame/host URLs alone while
keeping coordinate calculation enabled.

Version 1 messages use channel `lorax-ucsc`: `ready`, `set-locus` (dataset,
geometry, chromosome locus, revision), and `navigate` (locus, revision). Both
sides check origin and sender window. The bridge rejects unsupported loci and
stale revisions, suppresses echoes, and coalesces pending Lorax navigation while
UCSC is loading. `window.loraxUcsc.getState()` and the iframe's
`window.loraxTrack.getState()` expose read-only diagnostics for debugging/tests.
The iframe also exposes `getInteractionTargets()` with projected, rendered tip,
edge, and polygon locations for real WebGL picking tests. The core viewer ref's
`clearInteractionHighlights()` clears ancestry selection and transient picking
highlights without changing either camera or fetching a new tree layout.

## Boundaries and reproducibility

- One tree file per chromosome, forward display, and a contiguous UCSC window.
  Other assemblies/chromosomes, reverse/multi-region modes, or any interval
  extending beyond dataset coverage show a placeholder. Partial coverage is
  never stretched to fill the viewport.
- The native hub track controls visibility and the viewer follows its row.
  Lorax-specific rendering settings live inside the viewer. UCSC image exports
  contain the native coverage track. Public UCSC deployment requires installing
  the browser integration and hosting the backend.
- The embed includes its own small interaction UI. It does not embed JBrowse or
  the standalone site's full settings, comparison, or export toolbar.
- Internet access is required: builds use HTTPS/HTTP and rsync (port 873);
  on-demand annotations use UCSC's public MySQL service (port 3306) and HTTP(S).
  The setup is local but is not an offline mirror.
- The pinned GBiC installer is adapted to load only small central metadata
  tables plus current table schemas, avoiding the multi-GB GenArk and hub-search
  indexes. Standard UCSC assemblies remain available; GenArk discovery/search
  is not part of this MVP.
- Installer revision: `595531f894a27e59e18b32436f6cb932fa4374a0`.
  The base image is pinned by digest. UCSC distributes current CGI/static assets,
  so pinning the installer does not freeze those downloads. `artifacts/` records
  the installed CGI version, image IDs, and CGI/JavaScript checksums. Retain/export
  the tested images to reproduce the exact runtime; do not silently rebuild them
  as an upgrade.

The Playwright suite uses a real local UCSC server, never a mock host. It checks
rendering and projected interval alignment, UCSC and Lorax gestures, lifecycle,
coverage errors, and backend reconnection. The outage test briefly stops only
this Compose project's Lorax backend and restarts it in a `finally` block.

## Tested implementation

Implemented on branch `codex/ucsc-lorax-track-mvp`, preserving the previous Lorax
commits. On September 8, 2026, UCSC **v502** passed 26 integration unit tests,
7 real-browser tests, and 25 existing Lorax navigation/rendering regression tests
on this Apple Silicon Mac. The browser tests cover ruler drag selection, buffered
panning, both zoom directions, independent tree-time zoom/pan, actual UCSC image
resizing with at most one CSS pixel of alignment error, history, hide/show,
coverage placeholders, and backend reconnection. A complete `down` / `up` cycle
also passed with the database and volume mounts retained.

On September 9, 2026, the complete chromosome 20 file passed **38 integration
unit tests, 7 real-browser tests, and 25 existing regression tests** with the same
UCSC v502 images. The additional unit cases cover signed offsets, single bases,
both padded ends, and chromosome bounds while retaining a fixed synthetic test
fixture. Browser checks verified all 5,008 samples, actual genealogies, alignment
within one CSS pixel before/after resizing, both genomic navigation directions,
independent tree-time gestures, refresh/history/hide/show, and backend recovery.
Restarting UCSC and launching again preserved its database and caches. Both file
checksums were rechecked after validation and remained identical. The existing
in-app UCSC session was opened at the selected chromosome 20 interval with the
Lorax row enabled. A capture is saved at
`artifacts/lorax-ucsc-1kg-hg19-chr20.png`.

The interaction expansion, also tested on September 9, 2026, passes **51 integration
unit tests, 56 standalone UI/navigation/picking tests, 14 core metadata/rendering
tests, and 11 real-UCSC browser tests** (132 total). The browser tests verify actual
WebGL colors/picking, legend agreement, ancestry pinning/clearing, comprehensive
leaf details, and one UCSC navigation per blue-background click. They also check
popover wheel isolation, persisted choices, 360-pixel iframe height, alignment
within one CSS pixel with popovers open before/after resizing, and controls in a
520-pixel browser that clips UCSC's wider track image. Sample details and a clicked
tree are captured in `artifacts/lorax-ucsc-interactions-details.png` and
`artifacts/lorax-ucsc-interactions-tree-zoom.png`.

[tested-runtime.json](tested-runtime.json) records the tested image IDs,
platforms, CGI version, the frontend build, and checksums of the CGI and the JavaScript dependencies
used by the adapter. Fresh launch records, full JavaScript checksums, screenshots,
and browser reports are stored in ignored `artifacts/`. Local-mode Lorax graph
caches are in memory; reconnecting or restarting regenerates them from the ARG.

To preserve these exact container images for another run on compatible hardware:

```bash
docker image save -o lorax-ucsc-tested-images.tar lorax-ucsc:local lorax-ucsc-backend:local
# Restore later with: docker image load -i lorax-ucsc-tested-images.tar
```

Existing regression checks can be repeated from the repository with:

```bash
NODE_OPTIONS=--no-experimental-webstorage npm --workspace website run test -- --run \
  src/hooks/__tests__/useDeckViews.timeAxisPan.test.jsx \
  src/hooks/__tests__/MyOrthographicController.test.jsx \
  src/components/__tests__/LoraxDeckGL.axisTransforms.test.jsx \
  src/components/__tests__/LoraxDeckGL.lockSnapshot.test.jsx \
  src/components/__tests__/JBrowseFileView.test.jsx
```

The Node option avoids Node 25's built-in `localStorage` conflicting with jsdom.
It does not change browser behavior.

Upstream references:
[UCSC Docker installation](https://genome.ucsc.edu/goldenPath/help/mirror.html#docker),
[pinned installer](https://github.com/ucscGenomeBrowser/kent/blob/595531f894a27e59e18b32436f6cb932fa4374a0/src/product/installer/docker/Dockerfile),
[UCSC JavaScript](https://github.com/ucscGenomeBrowser/kent/blob/595531f894a27e59e18b32436f6cb932fa4374a0/src/hg/js/hgTracks.js).
