# Test the Lorax track on a UCSC dev vhost

The bundle contains a compiled viewer and a standard hg19 track hub. The existing
Lorax service on GCP, `https://api.lorax.in`, serves the chr1–chr22 tree
files in its `1000Genomes` project. UCSC serves the viewer and forwards its
session and WebSocket requests. Apache loads the viewer alongside the vhost's
existing Genome Browser installation. The dev host needs outbound HTTPS to that API.

1. From the directory containing `lorax-ucsc-gcp.tar.gz`, unpack the bundle
   and enter its directory. If you downloaded the **lorax-ucsc-gcp** artifact
   from a **UCSC track test bundle** workflow run, unzip it first to get the tarball.

   ```bash
   tar -xzf lorax-ucsc-gcp.tar.gz
   cd lorax-track
   ```

2. Copy the `htdocs/lorax/` directory to `/lorax/` under the test
   vhost's document root and `htdocs/lorax-dataset.json` to its root. Check the
   contact in `lorax/hub/hub.txt` before sharing the hub.
3. Add these directives inside the **test vhost**, using the paths on that host.

   ```apache
   Define LORAX_CA_FILE /path/to/system-ca-bundle
   Include /path/to/lorax-track/apache-lorax.conf
   Include /path/to/lorax-track/apache-gcp.conf
   ```

   The first include adds the Lorax script to full `hgTracks` HTML responses.
   The second forwards the viewer's requests to GCP. Typical CA bundle paths are
   `/etc/pki/tls/certs/ca-bundle.crt` on RHEL and `/etc/ssl/certs/ca-certificates.crt`
   on Debian. The config uses Apache 2.4.47+ and modules `ssl`, `proxy`,
   `proxy_http`, `headers`, `setenvif`, `filter`, `substitute` and `env`. Check the Apache configuration and
   reload it using the site's normal procedure.
4. Open `/lorax-api/health` on the vhost and check for `"ok":true`. In the
   Genome Browser, choose **My Data → Track Hubs → Connected Hubs** and add
   `https://YOUR-TEST-VHOST/lorax/hub/hub.txt`. Choose **hg19**, then go to
   `chr20:30,000,001-30,020,000`. The CGI must also be able to read that hub URL.
   The equivalent single-click path on the same vhost is
   `/cgi-bin/hgTracks?db=hg19&position=chr20%3A30000001-30020000&hubUrl=https://YOUR-TEST-VHOST/lorax/hub/hub.txt&lorax1kgChr20=dense`.

The **Lorax** row should show trees aligned with the UCSC ruler. Enter
`chr1:30,000,001-30,020,000` in the position box to load chromosome 1 in
the same track. The row header should show chr1 and the trees should redraw. Pan or
zoom, click an edge to see its details, then set the track to **Hide** and click
**Refresh**. Set it back to **Dense** to reopen it. **Disconnect** removes the hub.

If you see only the coverage bar, check that `hgTracks` loaded
`/lorax/ucsc-bridge.js` and that `/lorax-dataset.json` is reachable. If the
viewer stays on “Connecting to Lorax”, check that `POST /lorax-api/init-session`
returns 200 and the WebSocket to `/lorax-api/socket.io/` upgrades with HTTP 101.
To switch off the integration on this vhost, remove the two Lorax includes and reload Apache.

## Build the bundle from a checkout

From the Lorax repository root, use Node.js 22.12+ and npm to build the archive.

```bash
npm ci --workspace @lorax/ucsc-track --workspace @lorax/core --include-workspace-root
bash integrations/ucsc/package.sh
```

The archive is written to `integrations/ucsc/artifacts/lorax-ucsc-gcp.tar.gz`.
