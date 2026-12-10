#!/usr/bin/env python3
"""Install the Lorax bridge into a kent source checkout before its normal build."""

import argparse
from pathlib import Path
import shutil


def insert_once(text, before, after, path):
    if after in text:
        return text
    if text.count(before) != 1:
        raise ValueError(f"Cannot identify a unique insertion point in {path}")
    return text.replace(before, after)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kent_source", type=Path)
    parser.add_argument("--bridge", type=Path, default=Path(__file__).with_name("loraxUcsc.js"))
    args = parser.parse_args()
    if not args.bridge.is_file():
        parser.error(f"Bridge file is missing: {args.bridge}")

    exports = """// Public Lorax hub settings consumed by the inline viewer bridge.
char *loraxConfigUrl = trackDbSetting(track->tdb, "loraxConfigUrl");
char *loraxViewerUrl = trackDbSetting(track->tdb, "loraxViewerUrl");
if (loraxConfigUrl != NULL)
    jsonObjectAdd(ele, "loraxConfigUrl", newJsonString(loraxConfigUrl));
if (loraxViewerUrl != NULL)
    jsonObjectAdd(ele, "loraxViewerUrl", newJsonString(loraxViewerUrl));

// Close with some standard vars"""
    edits = [
        ("src/hg/hgTracks/hgTracks.c",
         '    jsIncludeFile("hgTracks.js", NULL);',
         '    jsIncludeFile("hgTracks.js", NULL);\n    jsIncludeFile("loraxUcsc.js", NULL);'),
        ("src/hg/hgTracks/imageV2.c", "// Close with some standard vars", exports),
        ("src/hg/js/makefile", "SYMLINKED_FILES=${UCSC_JS_FILES} ${JQUERY_FILES}",
         "SYMLINKED_FILES=${UCSC_JS_FILES} ${JQUERY_FILES} loraxUcsc.js"),
    ]
    prepared = []
    for name, before, after in edits:
        path = args.kent_source / name
        text = path.read_text()
        prepared.append((path, insert_once(text, before, after, path)))

    for path, text in prepared:
        if path.read_text() != text:
            path.write_text(text)
            print(f"Updated {path}")
    destination = args.kent_source / "src/hg/js/loraxUcsc.js"
    shutil.copyfile(args.bridge, destination)
    print(f"Installed {destination}. Build and install hgTracks and JavaScript normally.")


if __name__ == "__main__":
    main()
