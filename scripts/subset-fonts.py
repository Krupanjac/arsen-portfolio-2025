#!/usr/bin/env python3
"""Makes public/fonts/*.woff2 from the original variable fonts.

  pip install fonttools brotli
  python scripts/subset-fonts.py <folder with the .ttf files> public/fonts

The sources are the upstream files in https://github.com/google/fonts/tree/main/ofl:
SpaceGrotesk[wght].ttf, IBMPlexSans[wdth,wght].ttf and JetBrainsMono[wght].ttf, saved without
the brackets. Each keeps only the weights the site uses and Latin plus the Serbian letters. Add
a character here if the copy starts using one the fonts lack. IBM Plex reserves its name, so
the modified file is called Kpx Sans.
"""
import io
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ASCII = [chr(c) for c in range(0x20, 0x7F)]
EXTRA = "\u00a0©«°²·»×–—‘’“”„•…€←↑→↓↗−≈≤≥" "čćđšžČĆĐŠŽ" "äéöüß"

FONTS = (
    # output, source, axes, layout features, new family name
    ("space-grotesk", "SpaceGrotesk.ttf", {"wght": (500, 700)}, ["kern", "liga", "calt", "ccmp", "locl", "mark"], None),
    ("kpx-sans", "IBMPlexSans.ttf", {"wdth": 100, "wght": (400, 600)}, ["kern", "liga", "ccmp", "locl", "mark"], "Kpx Sans"),
    ("jetbrains-mono", "JetBrainsMono.ttf", {"wght": (400, 600)}, ["ccmp", "locl", "mark"], None),
)


def build(source, axes, features, family):
    font = instancer.instantiateVariableFont(TTFont(source), axes)
    # Round trip: instancing drops empty gvar entries that the subsetter still looks up.
    buffer = io.BytesIO()
    font.save(buffer)
    buffer.seek(0)
    font = TTFont(buffer)

    options = subset.Options()
    options.layout_features = features
    options.hinting = False
    options.notdef_outline = True
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14, 16, 17]
    subsetter = subset.Subsetter(options)
    subsetter.populate(text="".join(ASCII) + EXTRA)
    subsetter.subset(font)

    if family:
        for record in list(font["name"].names):
            text = record.toUnicode()
            if record.nameID != 0 and "Plex" in text:
                text = text.replace("IBM Plex Sans", family).replace("IBMPlexSans", family.replace(" ", ""))
                font["name"].setName(text, record.nameID, record.platformID, record.platEncID, record.langID)
    font.flavor = "woff2"
    return font


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    source_dir, out_dir = sys.argv[1:]
    os.makedirs(out_dir, exist_ok=True)
    for name, source, axes, features, family in FONTS:
        path = os.path.join(out_dir, f"{name}.woff2")
        build(os.path.join(source_dir, source), axes, features, family).save(path)
        print(f"{path}  {os.path.getsize(path) / 1024:.1f} kB")


if __name__ == "__main__":
    main()
