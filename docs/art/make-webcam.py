"""Builds public/webcam.png and public/squeak.png, Pip and Squeak as the webcam sees them, from the pictures in docs/art/webcam. Needs Pillow, numpy and scipy; the app itself does not.

Run from agent-pip/: python3 docs/art/make-webcam.py
Each sheet is four cells wide, 256x160 each for Pip. Parts keep their place in the picture, so drawing cells on top of each other puts him together.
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


def cell(picture, up=0, size=1, rows=HEIGHT, width=None, left=LEFT, top=TOP):
    """The middle colour of each square, so edges stay hard. `size` is how large he is beside Pip."""
    width, step = width or round(WIDTH * size), SCALE / size
    out = np.zeros((rows, width, 4), np.uint8)
    reach = step * 0.3
    for y in range(rows):
        for x in range(width):
            cx, cy = left + (x + 0.5) * step, top + (y + up + 0.5) * step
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

# Every cell in order, and how many pixels it is moved up by, for Pip's size.
parts = [
    (np.zeros_like(awake), 0), (body, 0), (head, 0), (twitch('left'), 0),
    (twitch('right'), 0), (turn(head, 3, NECK), 0), (turn(head, -3, NECK), 0), (only(awake, eyes), 0),
    (only(blink, shut), 0), (only(awake, paws), PAWS_UP), (only(load('reading'), book), 0), (only(load('tea'), mug), PAWS_UP),
    (load('asleep'), 0), (load('wave-1'), 0), (load('wave-2'), 0), (load('cheering'), 0),
    (load('sorry'), 0),
]


def sheet_of(size=1, rows=HEIGHT, below=0):
    width = round(WIDTH * size)
    sheet = Image.new('RGBA', (width * 4, rows * -(-len(parts) // 4) + below))
    for index, (part, up) in enumerate(parts):
        sheet.paste(Image.fromarray(cell(part, round(up * size), size, rows)), (index % 4 * width, index // 4 * rows))
    return sheet


def save(sheet, name, recolour=lambda colours: colours):
    data = np.asarray(sheet).copy()
    solid = data[..., 3] > 0
    data[solid, :3] = recolour(data[solid][:, :3].astype(float))
    # The palette is chosen from what can be seen, and by range rather than by area, so small touches like the mug's stripe keep their colour.
    seen = Image.fromarray(data[solid][:, :3].reshape(1, -1, 3))
    data[solid, :3] = np.asarray(seen.quantize(200, Image.Quantize.MAXCOVERAGE, kmeans=2, dither=Image.Dither.NONE).convert('RGB'))[0]
    data[~solid] = 0
    Image.fromarray(data).save(HERE.parents[1] / 'public' / name, optimize=True)


def grey(colours):
    """Blue-grey fur for ginger. Pink, cream and dark lines stay close to what they were."""
    r, g, b = colours.T
    light = r * 0.3 + g * 0.59 + b * 0.11
    much = np.where(g - b > r * 0.1, np.clip(((r - b) / np.maximum(r, 1) - 0.22) / 0.2, 0, 1), np.where(r < 110, 0.7, 0))[:, None]
    fur = np.stack([light * 0.84 - 2, light * 0.93 + 3, light * 1.02 + 14], 1)
    return np.clip(colours + (fur - colours) * much, 0, 255).astype(np.uint8)


# The whole wall behind them, in the free space beside the last cell.
SCENE, AT = (432, 270), (WIDTH, HEIGHT * 4)
step = room.shape[1] / SCENE[0]
wall = np.zeros((SCENE[1], SCENE[0], 4), np.uint8)
for y in range(SCENE[1]):
    for x in range(SCENE[0]):
        block = room[int((y + 0.2) * step):int((y + 0.8) * step) + 1, int((x + 0.2) * step):int((x + 0.8) * step) + 1].reshape(-1, 4)
        solid = block[block[:, 3] > 0]
        if len(solid) * 2 > len(block):
            wall[y, x] = [*np.median(solid[:, :3], 0), 255]
pip = sheet_of(below=SCENE[1] - HEIGHT)
pip.paste(Image.fromarray(wall), AT)
# Beside the wall: the arm he points into his jar with, and his paws up close, holding something between them.
ARM_AT, ARM_SIZE = (168, 50), (110, 130)


def reach(points=((184, 186), (226, 140), (236, 36), (247, 128)), thick=(21, 15), sock=0.66, stripes=((0.24, 0.33), (0.45, 0.53))):
    """From his shoulder, up past his cheek and over, with a white paw going down into the jar. Drawn in squares, as `cell` leaves them."""
    a, b, c, d = (np.array(point, float) for point in points)
    along = np.linspace(0, 1, 600)[:, None]
    path = (1 - along) ** 3 * a + 3 * (1 - along) ** 2 * along * b + 3 * (1 - along) * along ** 2 * c + along ** 3 * d
    ways = np.gradient(path, axis=0)
    ways /= np.linalg.norm(ways, axis=1)[:, None]
    done = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    done /= done[-1]
    arm = np.zeros((ARM_SIZE[1], ARM_SIZE[0], 4), np.uint8)
    for y in range(ARM_SIZE[1]):
        for x in range(ARM_SIZE[0]):
            away = np.array([x + ARM_AT[0] + 0.5, y + ARM_AT[1] + 0.5]) - path
            far = np.hypot(*away.T)
            # The paw is a little wider than his wrist.
            half = thick[0] + (thick[1] - thick[0]) * np.minimum(done / sock, 1) + np.clip((done - sock) * 12, 0, 1.5)
            near = np.argmin(far - half)
            if far[near] > half[near]:
                continue
            side = (ways[near][0] * away[near][1] - ways[near][1] * away[near][0]) / half[near]
            at = done[near] - side ** 2 * 0.03
            # Darker on the side away from his face. The white ends in tufts.
            shade = side < -0.45
            if far[near] > half[near] - 1.5:
                colour = (84, 36, 24)
            elif at > sock + (0.02 if int((side + 1) * 4) % 2 else 0):
                colour = (226, 200, 178) if shade else (253, 238, 214)
            elif any(start < at < end for start, end in stripes):
                colour = (190, 92, 38) if shade else (219, 116, 48)
            else:
                colour = (212, 132, 66) if shade else (238, 163, 85)
            arm[y, x] = [*colour, 255]
    return arm


pip.paste(Image.fromarray(reach()), (AT[0] + SCENE[0], AT[1]))
hold = [polygon([(x / 0.4, y / 0.4) for x, y in points]) for points in (
    [(306, 505), (325, 476), (372, 474), (380, 484), (406, 488), (420, 515), (418, 572), (400, 590), (330, 590), (306, 575)],
    [(587, 508), (596, 488), (612, 480), (660, 476), (692, 505), (694, 575), (665, 590), (605, 588), (587, 568)])]
for index, (paw, left) in enumerate(zip(hold, (760, 1450))):
    pip.paste(Image.fromarray(cell(only(load('tea'), paw), 0, 2, 80, 72, left, 1180)), (AT[0] + SCENE[0] + index * 72, AT[1] + ARM_SIZE[1]))
save(pip, 'webcam.png')
# Squeak is the same kitten, smaller and in another colour. His cells are a little taller, to leave room for his tag.
save(sheet_of(0.6, 100), 'squeak.png', grey)
