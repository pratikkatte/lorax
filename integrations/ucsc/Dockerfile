# Adapted from UCSC's src/product/installer/docker/Dockerfile.
# Installer source is pinned; downloaded UCSC release assets are recorded at build time.
FROM phusion/baseimage:noble-1.0.2@sha256:b41122c8b59dbec5f17e752634a85a43b983cb025eaa72de86f02beffa866f60
ARG KENT_COMMIT=595531f894a27e59e18b32436f6cb932fa4374a0
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates wget rsync curl python3 \
    && mkdir -p /etc/service/apache /etc/service/mariadb \
    && wget -q https://raw.githubusercontent.com/ucscGenomeBrowser/kent/${KENT_COMMIT}/src/product/installer/docker/apache.service -O /etc/service/apache/run \
    && wget -q https://raw.githubusercontent.com/ucscGenomeBrowser/kent/${KENT_COMMIT}/src/product/installer/docker/mariadb.service -O /etc/service/mariadb/run \
    && wget -q https://raw.githubusercontent.com/ucscGenomeBrowser/kent/${KENT_COMMIT}/src/product/installer/browserSetup.sh -O /root/browserSetup.sh \
    && chmod +x /etc/service/*/run /root/browserSetup.sh
COPY bootstrap-central.py /opt/bootstrap-central.py
COPY seed-public-hubs.sql /opt/seed-public-hubs.sql
# The upstream bulk dump includes multi-GB GenArk/search indexes. This hg19 MVP
# imports current schemas and the small browser metadata tables instead.
RUN python3 -c 'from pathlib import Path; p=Path("/root/browserSetup.sh"); s=p.read_text(); old="downloadFile http://$HGDOWNLOAD/admin/hgcentral.sql | $MYSQL hgcentral"; assert s.count(old)==1; p.write_text(s.replace(old,"python3 /opt/bootstrap-central.py"))' \
    && /root/browserSetup.sh -b install \
    && printf '\ncacheTrackDbDir=/usr/local/apache/trash/trackDbCache\n' >> /usr/local/apache/cgi-bin/hg.conf \
    && a2enmod proxy proxy_http substitute filter headers \
    && apt-get clean && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*
COPY apache-lorax.conf /etc/apache2/conf-available/lorax.conf
RUN a2enconf lorax \
    && mkdir -p /usr/local/apache/htdocs/lorax /opt/lorax-ucsc \
    && printf '%s\n' "${KENT_COMMIT}" > /opt/lorax-ucsc/installer-revision.txt \
    && sha256sum /usr/local/apache/cgi-bin/hgTracks /usr/local/apache/htdocs/js/hgTracks*.js > /opt/lorax-ucsc/ucsc-sha256.txt
CMD ["/sbin/my_init"]
EXPOSE 80
