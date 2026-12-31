"""Builds public/webcam.png, Pip as his own webcam sees him, from the pictures in docs/art/webcam. Needs Pillow, numpy and scipy; the app itself does not.

Run from agent-pip/: python3 docs/art/make-webcam.py
The sheet is four cells wide, 256x160 each. Parts keep their place in the picture, so drawing cells on top of each other puts him together.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

HERE = Path(__file__).parent
WIDTH, HEIGHT = 256, 160
# The part of each picture the webcam shows. It ends just below the top of his paws, so what they rest on stays out of sight.
LEFT, TOP, SCALE = 183, 30, 2130 / WIDTH
PAWS_UP = 13  # The paw and mug cells are moved up by this many rows, to hold the part below the edge.


def load(name):
    """A picture with the flat blue behind him made transparent."""
    data = np.asarray(Image.open(HERE / 'webcam' / f'{name}.jpg').convert('RGB')).astype(int)
    r, g, b = data[..., 0], data[..., 1], data[..., 2]
    blue = (b > r + 50) & (b > g + 25)
    labels, _ = ndimage.label(blue)
    sizes = np.bincount(labels.ravel())
    sizes[0] = 0
    behind = np.isin(labels, np.flatnonzero(sizes > 3000))
    # The blue bleeds into his outline.
    edge = ndimage.binary_dilation(behind, iterations=12) & ~behind
    data[..., 2] = np.where(edge, np.minimum(b, (r * 0.45 + g * 0.55).astype(int)), b)
    return np.dstack([data, np.where(behind, 0, 255)]).astype(np.uint8)


def polygon(points):
    mask = Image.new('L', (2496, 1664))
    ImageDraw.Draw(mask).polygon(points, fill=255)
    return np.asarray(mask) > 0


def only(picture, mask):
    part = picture.copy()
    part[..., 3] = np.where(mask, part[..., 3], 0)
    return part


def cell(picture, up=0):
    """The middle colour of each square, so edges stay hard."""
    out = np.zeros((HEIGHT, WIDTH, 4), np.uint8)
    reach = SCALE * 0.3
    for y in range(HEIGHT):
        for x in range(WIDTH):
            cx, cy = LEFT + (x + 0.5) * SCALE, TOP + (y + up + 0.5) * SCALE
            block = picture[int(cy - reach):int(cy + reach) + 1, int(cx - reach):int(cx + reach) + 1].reshape(-1, 4)
            solid = block[block[:, 3] > 0]
            if len(solid) * 2 > len(block):
                out[y, x] = [*np.median(solid[:, :3], 0), 255]
    return out


def turn(picture, degrees, pivot):
    return np.asarray(Image.fromarray(picture).rotate(degrees, Image.BICUBIC, center=pivot))


def over(*layers):
    whole = Image.fromarray(layers[0])
    for layer in layers[1:]:
        whole.alpha_composite(Image.fromarray(layer))
    return np.asarray(whole)


awake, blink = load('awake'), load('blink')
box = np.zeros(awake.shape[:2], bool)
box[770:985, 880:1130] = box[770:985, 1370:1620] = True
dark = awake[..., :3].max(2) < 105
eyes = ndimage.binary_opening(ndimage.binary_fill_holes(dark & box), iterations=4)
shut = (blink[..., :3].max(2) < 150) & box
shut = ndimage.binary_closing(ndimage.binary_opening(shut, iterations=3), iterations=6)

# His face without eyes: each row continues the fur on the outer side.
face = awake.copy()
gone = ndimage.binary_dilation(eyes, iterations=12)
for y in np.flatnonzero(gone.any(1)):
    left, right = np.flatnonzero(gone[y, :1248]), np.flatnonzero(gone[y, 1248:]) + 1248
    if len(left):
        face[y, left] = face[y, left[0] - 6]
    if len(right):
        face[y, right] = face[y, right[-1] + 6]

above_chin = polygon([(0, 0), (2496, 0), (2496, 1100), (1722, 1118), (1600, 1160), (1490, 1184), (1310, 1200), (1190, 1200), (1060, 1194), (918, 1170), (784, 1128), (0, 1100)])
head, body = only(face, above_chin), only(awake, ~above_chin)
# He goes on behind his chin, so nothing shows through when his head moves.
for x in range(800, 1700):
    top = np.flatnonzero(body[:, x, 3])[0]
    body[top - 45:top, x] = body[top + 4, x]

ear = polygon([(590, 60), (760, 60), (1062, 322), (900, 410), (720, 540), (655, 640), (590, 560)])
ears = {'left': (ear, (850, 470), 7), 'right': (ear[:, ::-1], (1646, 470), -7)}


def twitch(side):
    mask, pivot, angle = ears[side]
    # Drawn over the still ear cut down to its base, so the join is covered.
    base = only(head, ~mask | polygon([(660, 640), (740, 400), (950, 255), (1062, 325), (1062, 640)] if side == 'left' else [(1836, 640), (1756, 400), (1546, 255), (1434, 325), (1434, 640)]))
    return over(base, turn(only(head, mask), angle, pivot))


NECK = (1248, 1170)
book = polygon([(200 + x * 4.192, 40 + y * 4.192) for x, y in [(90, 390), (96, 284), (114, 268), (131, 268), (122, 212), (146, 196), (200, 205), (235, 220), (250, 233), (266, 220), (300, 205), (354, 196), (380, 213), (368, 268), (388, 270), (406, 290), (410, 390)]])
mug = polygon([(200 + x * 4.192, 40 + y * 4.192) for x, y in [(130, 390), (133, 285), (148, 269), (178, 264), (190, 262), (189, 247), (205, 242), (297, 242), (309, 248), (313, 260), (335, 262), (347, 270), (363, 285), (368, 390)]])
paws = polygon([(655, 1500), (655, 1400), (690, 1325), (790, 1300), (930, 1300), (1010, 1330), (1085, 1400), (1085, 1500)])
paws |= paws[:, ::-1]
# The keyboard starts here.
paws[1468:] = mug[1468:] = False

room = np.asarray(Image.open(HERE / 'webcam/room.jpg').convert('RGB')).astype(int)
r, g, b = room[..., 0], room[..., 1], room[..., 2]
sky = ndimage.binary_dilation((g > r + 60) & (g > b + 60) & (g > 150), iterations=5)
# Darker than he is, so he stands out.
room = np.dstack([(room * 0.82).astype(int), np.where(sky, 0, 255)]).astype(np.uint8)

cells = [
    cell(room), cell(body), cell(head), cell(twitch('left')),
    cell(twitch('right')), cell(turn(head, 3, NECK)), cell(turn(head, -3, NECK)), cell(only(awake, eyes)),
    cell(only(blink, shut)), cell(only(awake, paws), PAWS_UP), cell(only(load('reading'), book)), cell(only(load('tea'), mug), PAWS_UP),
    cell(load('asleep')), cell(load('wave-1')), cell(load('wave-2')), cell(load('cheering')),
    cell(load('sorry')),
]
# The same wall from further back, for two cats. It goes in the free space beside the last cell.
WIDE, AT = (368, 230), (WIDTH, HEIGHT * 4)
step = room.shape[1] / WIDE[0]
wide = np.zeros((WIDE[1], WIDE[0], 4), np.uint8)
for y in range(WIDE[1]):
    for x in range(WIDE[0]):
        block = room[int((y + 0.2) * step):int((y + 0.8) * step) + 1, int((x + 0.2) * step):int((x + 0.8) * step) + 1].reshape(-1, 4)
        solid = block[block[:, 3] > 0]
        if len(solid) * 2 > len(block):
            wide[y, x] = [*np.median(solid[:, :3], 0), 255]

sheet = Image.new('RGBA', (WIDTH * 4, AT[1] + WIDE[1]))
sheet.paste(Image.fromarray(wide), AT)
for index, part in enumerate(cells):
    sheet.paste(Image.fromarray(part), (index % 4 * WIDTH, index // 4 * HEIGHT))
data = np.asarray(sheet).copy()
solid = data[..., 3] > 0
# The palette is chosen from what can be seen, and by range rather than by area, so small touches like the mug's stripe keep their colour.
seen = Image.fromarray(data[solid][:, :3].reshape(1, -1, 3))
data[solid, :3] = np.asarray(seen.quantize(200, Image.Quantize.MAXCOVERAGE, kmeans=2, dither=Image.Dither.NONE).convert('RGB'))[0]
data[~solid] = 0
Image.fromarray(data).save(HERE.parents[1] / 'public/webcam.png', optimize=True)
