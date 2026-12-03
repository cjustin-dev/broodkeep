"""The three secret adults (docs/adult-a5-plan.md): one for each field, grown from that field's fourth young (Sporeling, Bellet, Wisplet) that earned
tier 1 care and spent 30 awake minutes in each of the other two fields while young. Each wears the tokens of the two fields it visited: a spiral shell (Water),
a feather (Sky) and a leaf (Land); its own colours are its field's.

48 px, the adult face style. Bodies only: lib.stamp_face() adds the faces.
"""
import math

from lib import SIZES, Anchor, Body, Canvas, Creature, polar, sym, with_face

S = SIZES["adult"]

# The tokens share these letters in every palette: s shell, n shell spiral, f feather, q quill, l leaf, v leaf vein.
TOKENS = {"s": "#f4d4e0", "n": "#b9809a", "f": "#9fd0ee", "q": "#ffffff", "l": "#5aa84a", "v": "#2f6a34"}


def shell(c, cx, cy, flip=1.0):
    """A small scallop shell about 10 px wide: a fan with ribs, a hinge at the bottom."""
    fan = {(x, y) for x, y in c.E(cx, cy + 1, 5.2, 5.0) if y <= cy + 1.5}
    c.put(c.P([(cx - 2, cy + 1), (cx + 2, cy + 1), (cx + 1.2, cy + 4.2), (cx - 1.2, cy + 4.2)]), "n", ring=True, ringc="K", minshade=99)
    c.put(fan, "s", ring=True, ringc="K", shade=("n", None), minshade=99)
    for deg in (-150, -120, -90, -60, -30):  # the ribs
        a = math.radians(deg)
        x1, y1 = polar(cx, cy + 2, a, 4.3)
        c.pxs(sorted(c.L(int(cx), int(cy + 2), int(round(x1)), int(round(y1)))), "n")


def feather(c, x0, y0, x1, y1, wide=2.6):
    """A feather from its quill end (x0, y0) to its tip (x1, y1)."""
    ang = math.atan2(y1 - y0, x1 - x0)
    mid = ((x0 + x1) / 2, (y0 + y1) / 2)
    ln = math.hypot(x1 - x0, y1 - y0)
    pts = [(x0, y0), polar(*mid, ang, 0, math.pi / 2 if wide else 0)]
    side = lambda t, w: (x0 + (x1 - x0) * t - math.sin(ang) * w, y0 + (y1 - y0) * t + math.cos(ang) * w)  # noqa: E731
    outline = [(x0, y0), side(0.25, wide), side(0.7, wide * 0.9), (x1, y1), side(0.7, -wide * 0.9), side(0.25, -wide)]
    c.put(c.P(outline), "f", ring=True, ringc="K", minshade=99)
    c.pxs(sorted(c.L(int(x0), int(y0), int(x1 - (x1 - x0) * 0.15), int(y1 - (y1 - y0) * 0.15))), "q")


def leaf(c, cx, cy, angle, length=9.0, wide=3.2):
    """A leaf pointing along `angle`, its stem end at (cx, cy)."""
    tip = polar(cx, cy, angle, length)
    mid = polar(cx, cy, angle, length * 0.5)
    a = polar(*mid, angle + math.pi / 2, wide)
    b = polar(*mid, angle - math.pi / 2, wide)
    c.put(c.P([(cx, cy), a, tip, b]), "l", ring=True, ringc="K", minshade=99)
    c.pxs(sorted(c.L(int(cx), int(cy), int(tip[0]), int(tip[1]))), "v")


# =================== Land: Mossmantle, a mushroom elder in a moss cap ===================
MOSSMANTLE = with_face(
    {"B": "#e8dcc0", "D": "#bfae8a", "L": "#f6eedc", "C": "#4f7a3a", "c": "#34552a", "h": "#7aa650", "g": "#d8e8b0", "G": "#a8d468", **TOKENS},
    iris="#3a2a3a", arch="#2a1a2a", mouth="#7a3a40", tooth="#fff4e8", outline="#10180c",
)


def mossmantle(f=0):
    c = Canvas(S, S)
    for x in (19, 29):
        c.put(c.E(x, 44.2, 5.0, 2.2), "D", ring=True, ringc="K")
    for x in (10.6, 37.4):  # stump arms
        c.put(c.E(x, 35 + f, 3.0, 4.0), "B", ring=True, ringc="K", shade=("D", "L"), minshade=3)
    c.put(c.E(24, 33.5, 11.4, 12.0), "B", ring=True, ringc="K", shade=("D", "L"))
    # the cap: a wide dome, flat underneath, with a dark rim of gills
    cap = {(x, y) for x, y in c.E(24, 19 - f * 0.6, 20.4, 13.4) if y <= 21}
    c.put(cap, "C", ring=True, ringc="K", shade=("c", "h"), minshade=3)
    gills = {(x, 21) for x in range(5, 43) if (x, 21) in cap}
    c.put(gills, "c")
    for x, y, rx, ry in ((14, 12, 2.2, 1.8), (25, 8.4, 2.4, 2.0), (33, 13, 2.0, 1.7), (20, 17, 1.6, 1.3), (29, 17.6, 1.5, 1.2)):
        c.put(c.E(x, y - f * 0.6, rx, ry), "g", minshade=99)
    # a sprout on the crown
    c.put(c.P([(24, 6 - f), (20.5, 2.6 - f), (25.4, 3.6 - f)]), "G", ring=True, ringc="K", minshade=99)
    c.put(c.P([(24, 6 - f), (28.5, 3.4 - f), (26.2, 7.2)]), "G", ring=True, ringc="K", minshade=99)
    # the tokens it brought home: Water's shell on the left rim, Sky's feather on the right
    shell(c, 8.6, 20.4 + f, 1.0)
    feather(c, 39, 19, 45 + f, 6 - f)
    c.outline("K")
    return Body(c, Anchor(17, 27, 33))


# =================== Water: Pearlbell, a bell that carries a pearl ===================
PEARLBELL = with_face(
    {"B": "#3c8d9c", "D": "#22606e", "L": "#74c3c8", "H": "#bfe8e4", "R": "#f2ecd8", "r": "#c8bca0", **TOKENS},
    iris="#1a2a5a", arch="#10283a", mouth="#2a3a5a", tooth="#e8f6f4", outline="#0a1a24",
)


def pearlbell(f=0):
    c = Canvas(S, S)
    # four ribbons of tentacle under the bell, swaying the other way on the second drawing
    for x0 in (13, 20, 28, 35):
        ribbon = [(x0 + 1.6 * math.sin(k * 0.95 + f * 1.7 + x0), 31 + k * 2.8, 1.7, 1.8) for k in range(6)]
        c.put(c.chain(ribbon), "L", ring=True, ringc="K", shade=("B", None), minshade=99)
    # the bell, with a scalloped hem
    bell = {(x, y) for x, y in c.E(24, 24 + f * 0.6, 18.0, 17.0) if y <= 30}
    hem = set()
    for hx in (10.5, 17.5, 24, 30.5, 37.5):
        hem |= c.E(hx, 30.6 + f * 0.4, 3.9, 2.4)
    c.put(bell | hem, "B", ring=True, ringc="K", shade=("D", "L"), minshade=3)
    # a pale band of water-light across the bell
    c.put(c.E(24, 12.6 + f * 0.6, 9.5, 2.6), "H", minshade=99)
    # three pearls on the crown
    for x, y, r in ((16.5, 8.6, 2.5), (31.5, 8.6, 2.5), (24, 5.4, 3.3)):
        c.put(c.E(x, y + f * 0.4, r, r), "R", ring=True, ringc="K", shade=("r", None), minshade=99)
        c.px(int(x - 1), int(y - 1 + f * 0.4), "q")
    # tokens: Land's leaf and Sky's feather on the two sides of the bell
    leaf(c, 10, 22, math.radians(205 + 10 * f), 7.5, 2.8)
    feather(c, 33, 10, 43, 2 - f, 2.2)
    c.outline("K")
    return Body(c, Anchor(17, 20, 26))


# =================== Sky: Dawnquill, a dawn-coloured cloud bird ===================
DAWNQUILL = with_face(
    {"B": "#f6d4b8", "D": "#d99a8a", "L": "#fff0e0", "E": "#e88aa0", "Y": "#ffd878", "y": "#e8a84a", **TOKENS},
    iris="#4a2a4a", arch="#3a1a3a", mouth="#8a3a50", tooth="#fff4e8", outline="#2a1620",
)


def dawnquill(f=0):
    c = Canvas(S, S)
    for x in (19, 29):
        c.put(c.E(x, 44.4, 4.0, 1.9), "y", ring=True, ringc="K")
    # the crest: five golden quills fanned out from the crown like the rays of a rising sun, the middle one tallest
    for tip_x, tip_y in ((9, 15 - f), (14.5, 7 - f), (24, 3 - f), (33.5, 7 - f), (39, 15 - f)):
        x0 = 24 + (tip_x - 24) * 0.42
        c.put(c.P([(x0 - 2.2, 21), (tip_x, tip_y), (x0 + 2.2, 21)]), "Y", ring=True, ringc="K", shade=("y", None), minshade=99)
    # a cloud body: a big middle lobe, lobes at the sides and a scalloped bottom
    lobes = [(24, 29, 12.6, 9.6), (12.5, 31, 6.2, 6.0), (35.5, 31, 6.2, 6.0), (8.5, 36.5, 4.6, 4.4), (39.5, 36.5, 4.6, 4.4), (16, 38.5, 6.4, 5.0), (32, 38.5, 6.4, 5.0), (24, 39.5, 7.0, 4.8)]
    c.put(c.chain(lobes), "B", ring=True, ringc="K", shade=("D", "L"))
    # small wing tufts at the sides, lifting on the second drawing
    for x in (6.6, 41.4):
        c.put(c.E(x, 31 - 2 * f, 2.6, 3.4), "E", ring=True, ringc="K", shade=("D", None), minshade=99)
    # tokens: Water's shell on the left of the chest, Land's leaf on the right
    shell(c, 11.5, 36 - f, 1.0)
    leaf(c, 37, 38, math.radians(-35 + 12 * f), 7.5, 2.8)
    c.outline("K")
    return Body(c, Anchor(17, 25, 31))


ROSTER = [
    Creature("mossmantle", "Mossmantle", "adult", MOSSMANTLE, mossmantle, role="tank"),
    Creature("pearlbell", "Pearlbell", "adult", PEARLBELL, pearlbell, role="caster"),
    Creature("dawnquill", "Dawnquill", "adult", DAWNQUILL, dawnquill, role="quick"),
]
