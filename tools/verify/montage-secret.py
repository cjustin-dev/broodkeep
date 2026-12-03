"""Puts the pictures of secret-sheet.mjs on three contact sheets (looks, Book, Forecast) in the same directory. Usage: python3 montage-secret.py <dir>"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

SECRETS = ["mossmantle", "pearlbell", "dawnquill"]
VARIANTS = ["plain", "yellow", "teal", "gold", "hat"]


def sheet(cells, columns, path, label_h=18):
    """cells: [(label, Path)]; every picture is shown at its own size on a grey ground, with its name above."""
    pics = [(label, Image.open(p).convert("RGBA")) for label, p in cells]
    w = max(im.width for _, im in pics)
    h = max(im.height for _, im in pics)
    rows = (len(pics) + columns - 1) // columns
    out = Image.new("RGBA", (columns * (w + 6) + 6, rows * (h + label_h + 6) + 6), (60, 60, 60, 255))
    draw = ImageDraw.Draw(out)
    for i, (label, im) in enumerate(pics):
        x = 6 + (i % columns) * (w + 6)
        y = 6 + (i // columns) * (h + label_h + 6)
        draw.text((x, y), label, fill=(255, 255, 255, 255))
        out.paste(im, (x, y + label_h), im)
    out.convert("RGB").save(path)
    print(path, out.size)


def main(d):
    d = Path(d)
    sheet([(f"{s} {v}", d / f"look-{s}-{v}.png") for s in SECRETS for v in VARIANTS], 5, d / "sheet-looks.png")
    sheet([(f"book-{s} {m}", d / f"book-{s}-{m}.png") for m in ("adult", "kid") for s in ("none", "parent", "raised")], 3, d / "sheet-book.png")
    sheet([(s, d / f"forecast-{s}.png") for s in ("odd-none", "odd-one", "odd-both", "odd-over", "plain-young")], 5, d / "sheet-forecast.png")
    # The frames secret-sheet.mjs wrote (grow-0.png, grow-1.png, ...), each labelled with when it was taken: the fake clock at T, T + 2 minutes, T + 4 minutes, then real time after that.
    when = ["T", "T + 2 min", "T + 4 min", "+ 0.4 s", "+ 0.8 s", "+ 1.2 s", "+ 2.4 s"]
    frames = sorted(d.glob("grow-*.png"), key=lambda p: int(p.stem.split("-")[1]))
    if len(frames) != len(when):
        raise SystemExit(f"want {len(when)} grow frames in {d}, found {len(frames)}")
    sheet([(when[i], p) for i, p in enumerate(frames)], 4, d / "sheet-grow.png")


main(sys.argv[1])
