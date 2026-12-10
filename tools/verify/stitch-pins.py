#!/usr/bin/env python3
"""Puts the pictures of pins-sheet.mjs (pins-sheet/<W>x<H>@<ratio>-<scenario>.png) into one picture per window, each at the page's own CSS size, in the order of
SCENARIOS, 5 per row, with its name above it. Writes pins-sheet/sheet-<W>x<H>@<ratio>.png. Exit 0 only when every expected picture exists and is the size
the window says; 2 when one is missing or the wrong size (it is named)."""
import os
import sys
import tempfile

from PIL import Image, ImageDraw

OUT = os.environ.get("VERIFY_OUT") or os.path.join(tempfile.gettempdir(), "broodkeep-verify")
DIR = os.path.join(OUT, "pins-sheet")
WINDOWS = [(320, 568, 1), (320, 568, 2), (360, 640, 1), (360, 640, 2), (390, 844, 1), (390, 844, 2), (740, 360, 2), (844, 390, 2)]
SCENARIOS = ["start-empty", "start-2", "start-only", "wait", "settings-pad", "lock-nopin", "lock-pin", "lock-set-3", "lock-saved"]
PER_ROW = 5
LABEL_H = 22
GAP = 8


def main():
    names = {(w, h, r): [f"{w}x{h}@{r}-{s}" for s in SCENARIOS] for (w, h, r) in WINDOWS}
    missing = [n for ns in names.values() for n in ns if not os.path.isfile(os.path.join(DIR, f"{n}.png"))]
    if missing:
        print("missing pictures:", ", ".join(missing))
        return 2
    for (w, h, r), ns in names.items():
        rows = (len(ns) + PER_ROW - 1) // PER_ROW
        sheet = Image.new("RGB", (PER_ROW * (w + GAP) + GAP, rows * (h + LABEL_H + GAP) + GAP), (30, 30, 30))
        draw = ImageDraw.Draw(sheet)
        for i, n in enumerate(ns):
            try:
                img = Image.open(os.path.join(DIR, f"{n}.png")).convert("RGB")
            except Exception as e:  # a truncated or unreadable PNG is named, not a traceback
                print(f"{n}: cannot read the picture: {e!r}")
                return 2
            if img.size != (w * r, h * r):
                print(f"{n}: size {img.size}, expected {(w * r, h * r)}")
                return 2
            if r != 1:
                img = img.resize((w, h), Image.LANCZOS)
            x = GAP + (i % PER_ROW) * (w + GAP)
            y = GAP + (i // PER_ROW) * (h + LABEL_H + GAP)
            draw.text((x, y + 4), SCENARIOS[i], fill=(230, 230, 230))
            sheet.paste(img, (x, y + LABEL_H))
        path = os.path.join(DIR, f"sheet-{w}x{h}@{r}.png")
        sheet.save(path)
        print("wrote", path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
