"""Builds public/pip.png from the chosen concept art. Needs Pillow and numpy; the app itself does not.

Run from agent-pip/: python3 docs/art/make-sprites.py
Each row of the sheet is one animation, 72x60 per frame, feet centred on x=36 and resting on y=58.
Sitting rows hold the frames, then the same frames with his eyes shut. Their tails are rows of their own, drawn behind him.
"""
import math
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).parent
# The two pictures stacked, with the second shrunk so its cats are the size of the first one's.
STORYBOOK, MOODS = (Image.open(HERE / 'concepts' / name).convert('RGB') for name in ('a-storybook.png', 'moods.png'))
RATIO, BELOW = 0.589, STORYBOOK.height
SOURCE = Image.new('RGB', (STORYBOOK.width, BELOW * 2), (62, 39, 52))
SOURCE.paste(STORYBOOK)
SOURCE.paste(MOODS.resize((round(MOODS.width * RATIO), round(MOODS.height * RATIO)), Image.BOX), (0, BELOW))
SOURCE = np.asarray(SOURCE).astype(int)
SCALE, CELL, FEET = 0.19, (72, 60), 58


# Where his eyes are in the picture, for each sitting cat.
EYES = [(206, 542, 217, 566), (258, 552, 271, 578), (619, 560, 632, 581), (677, 556, 688, 578), (1010, 551, 1023, 571), (1069, 552, 1080, 571), (198, 1151, 211, 1170), (260, 1139, 273, 1159)]


def moods(*points):
    """Points in moods.png as points in SOURCE."""
    return [(x * RATIO, y * RATIO + BELOW) for x, y in points]


def with_eyes_shut(make):
    """Runs `make` on the pictures with closed eyes painted in."""
    global SOURCE
    original = SOURCE
    picture = Image.fromarray(SOURCE.astype(np.uint8))
    draw = ImageDraw.Draw(picture)
    for left, top, right, bottom in EYES:
        x, y = (left + right) // 2, (top + bottom) // 2
        draw.rectangle((left - 3, top - 3, right + 3, bottom + 3), fill=(240, 154, 72))
        draw.rectangle((x - 10, y + 2, x + 10, y + 8), fill=(62, 28, 26))
    SOURCE = np.asarray(picture).astype(int)
    try:
        return make()
    finally:
        SOURCE = original


def flood(open_pixels, starts):
    seen = np.zeros(open_pixels.shape, bool)
    queue = deque(starts)
    while queue:
        y, x = queue.popleft()
        if 0 <= y < seen.shape[0] and 0 <= x < seen.shape[1] and open_pixels[y, x] and not seen[y, x]:
            seen[y, x] = True
            queue.extend(((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)))
    return seen


def cut_out(box, keep=None):
    """The largest object in the box, on transparency, at its place in the full picture. `keep` outlines a dark prop to include whole."""
    left, top, right, bottom = box
    area = SOURCE[top:bottom, left:right]
    backdrop = np.array([62, 39, 52])
    # The backdrop and its shadows share one hue at different brightness.
    brightness = (area @ backdrop) / (backdrop @ backdrop)
    hue_error = np.abs(area - brightness[..., None] * backdrop).max(2)
    behind = (hue_error < 9) & (brightness < 1.2)
    height, width = behind.shape
    edge = [(y, x) for y in range(height) for x in (0, width - 1)] + [(y, x) for x in range(width) for y in (0, height - 1)]
    solid = ~flood(behind, edge)
    if keep:
        prop = Image.new('L', (width, height))
        ImageDraw.Draw(prop).polygon([(x - left, y - top) for x, y in keep], fill=255)
        solid |= np.asarray(prop) > 0
    best, left_over = np.zeros_like(solid), solid.copy()
    while left_over.sum() > best.sum():
        part = flood(left_over, [tuple(np.argwhere(left_over)[0])])
        left_over &= ~part
        if part.sum() > best.sum():
            best = part
    picture = np.zeros((*SOURCE.shape[:2], 4), np.uint8)
    picture[top:bottom, left:right] = np.dstack([area, best * 255])
    return Image.fromarray(picture, 'RGBA')


def region(picture, points):
    mask = Image.new('L', picture.size)
    ImageDraw.Draw(mask).polygon(points, fill=255)
    part = Image.new('RGBA', picture.size)
    part.paste(picture, mask=Image.fromarray(np.minimum(np.asarray(mask), np.asarray(picture)[..., 3])))
    return part


def without(picture, points):
    rest = picture.copy()
    ImageDraw.Draw(rest).polygon(points, fill=(0, 0, 0, 0))
    return rest


def turn(part, pivot, degrees, move=(0, 0)):
    return part.rotate(degrees, Image.BICUBIC, center=pivot, translate=move)


def shade(part, amount):
    data = np.asarray(part).astype(float)
    data[..., :3] *= amount
    return Image.fromarray(data.astype(np.uint8), 'RGBA')


def frame(layers, centre, ground):
    """Stacks the layers and shrinks them to one cell with hard pixel edges."""
    picture = Image.new('RGBA', layers[0].size)
    for layer in layers:
        picture.alpha_composite(layer)
    width, height = CELL
    left, top = centre - 36 / SCALE, ground - FEET / SCALE
    data = np.asarray(picture).astype(np.float32)
    alpha = data[..., 3] / 255
    view = (left, top, left + width / SCALE, top + height / SCALE)

    def shrink(channel):
        padded = Image.fromarray(np.pad(channel, 200), 'F')
        return np.asarray(padded.resize(CELL, Image.BOX, box=tuple(v + 200 for v in view)))

    cover = shrink(alpha)
    colour = np.dstack([shrink(data[..., k] * alpha) / np.maximum(cover, 1e-3) for k in range(3)])
    return np.dstack([colour.clip(0, 255), (cover > 0.5) * 255]).astype(np.uint8)


def breathe(cell, row):
    """Everything above the row settles by one pixel."""
    lower = cell.copy()
    lower[1:row + 1] = cell[:row]
    lower[0] = 0
    return lower


def walk():
    whole = cut_out((465, 110, 780, 358))
    tail = region(whole, [(680, 118), (780, 118), (780, 236), (735, 262), (704, 240), (722, 200), (680, 180)])
    cat = without(whole, [(680, 118), (780, 118), (780, 232), (728, 246), (712, 232), (722, 200), (680, 180)])
    front = [(560, 356), (560, 300), (566, 272), (606, 272), (613, 300), (613, 356)]
    back = [(694, 356), (690, 318), (684, 270), (735, 262), (750, 300), (750, 356)]
    body = without(cat, [(480, 358), (480, 296), (524, 296), (545, 304), (566, 312), (690, 312), (700, 322), (752, 300), (752, 358)])
    legs = {'front': (region(cat, front), (588, 285), 7), 'back': (region(cat, back), (708, 282), -16)}

    def leg(name, phase, far):
        part, hip, rest = legs[name]
        forward = 24 * math.cos(phase)
        lift = 11 * max(0, -math.sin(phase))
        moved = turn(part, hip, rest - forward, (-10 if far else 0, -lift - (4 if far else 0)))
        if not far:
            return moved
        ImageDraw.Draw(moved).rectangle((0, 0, moved.width, 302), fill=(0, 0, 0, 0))
        return shade(moved, 0.78)

    frames = []
    for step in range(8):
        phase = step / 8 * 2 * math.pi
        bob = round(4 * abs(math.sin(phase)))
        layers = [turn(tail, (718, 236), 7 * math.sin(phase)), leg('front', phase + math.pi, True), leg('back', phase, True), body, leg('front', phase, False), leg('back', phase + math.pi, False)]
        frames.append(frame(layers, 622, 352 + bob))
    return frames


def still(box, centre, ground):
    return frame([cut_out(box)], centre, ground)


# Tail outline (a little generous, since his body covers the join), where it meets his body, and how the cat is framed.
TAILS = {
    'hammer': ((80, 435, 385, 722), [(84, 600), (186, 600), (186, 655), (196, 662), (196, 704), (84, 704)], (180, 684), (232, 716)),
    'typing': ((455, 445, 790, 728), [(460, 584), (520, 584), (522, 650), (546, 654), (546, 700), (460, 700)], (534, 676), (622, 716)),
    'reading': ((845, 440, 1150, 725), [(850, 594), (912, 594), (914, 656), (936, 660), (936, 706), (850, 706)], (926, 684), (1000, 716)),
    'waving': ((60, 1040, 365, 1345), moods((110, 640), (215, 640), (218, 750), (256, 760), (256, 830), (110, 830)), moods((244, 792))[0], (222, 1326)),
    'cheering': ((395, 1040, 710, 1345), moods((680, 640), (780, 640), (785, 750), (828, 760), (828, 830), (680, 830)), moods((816, 792))[0], (563, 1326)),
    'sorry': ((740, 1060, 1040, 1345), moods((1265, 650), (1365, 650), (1368, 750), (1404, 765), (1404, 830), (1265, 830)), moods((1392, 795))[0], (907, 1326)),
}
# The same outlines without the join, so nothing is left behind when the tail moves.
STUMPS = {
    'hammer': [(84, 600), (186, 600), (186, 640), (166, 668), (166, 704), (84, 704)],
    'typing': [(460, 584), (520, 584), (522, 650), (535, 654), (535, 700), (460, 700)],
    'reading': [(850, 594), (912, 594), (914, 656), (926, 660), (928, 706), (850, 706)],
    'waving': moods((110, 640), (215, 640), (218, 750), (240, 760), (244, 830), (110, 830)),
    'cheering': moods((680, 640), (780, 640), (785, 750), (810, 758), (818, 830), (680, 830)),
    'sorry': moods((1265, 650), (1365, 650), (1368, 750), (1388, 760), (1394, 830), (1265, 830)),
}


def tail(name):
    box, outline, joint, place = TAILS[name]
    part = region(cut_out(box), outline)
    return [frame([turn(part, joint, angle)], *place) for angle in (0, -7, 6)]


def hammer():
    cat = cut_out((80, 435, 385, 722), keep=[(101, 526), (168, 496), (182, 527), (158, 541), (163, 568), (150, 572), (142, 546), (114, 559)])
    arm = [(95, 490), (183, 490), (181, 560), (192, 598), (204, 622), (150, 632), (138, 590), (90, 580)]
    rest, moving = without(without(cat, arm), STUMPS['hammer']), region(cat, arm)
    # A longer plank, so the hammer lands on wood rather than on his tail.
    plank = Image.new('RGBA', cat.size)
    draw = ImageDraw.Draw(plank)
    draw.rectangle((84, 678, 288, 718), fill=(92, 50, 38, 255))
    draw.rectangle((90, 682, 282, 692), fill=(196, 128, 76, 255))
    draw.rectangle((90, 693, 282, 712), fill=(150, 88, 54, 255))
    return [frame([rest, plank, turn(moving, (200, 610), angle)], 232, 716) for angle in (0, -10, 28, 64)]


def typing():
    cat = cut_out((455, 445, 790, 728), keep=[(594, 672), (735, 647), (782, 690), (641, 726)])
    cat = without(cat, STUMPS['typing'])
    left, right = [(606, 640), (660, 640), (660, 676), (606, 676)], [(676, 630), (726, 630), (726, 664), (676, 664)]
    both = frame([cat], 622, 716)
    return [both] + [frame([cat, turn(region(cat, paw), (0, 0), 0, (0, -9))], 622, 716) for paw in (left, right)]


def tailless(name):
    box, _outline, _joint, place = TAILS[name]
    return without(cut_out(box), STUMPS[name]), place


def seated(name):
    cat, place = tailless(name)
    return frame([cat], *place)


def tea():
    """The reading pose with the book swapped for a mug held in both paws."""
    cat = cut_out(TAILS['reading'][0])
    near = region(cat, [(960, 616), (999, 616), (999, 658), (960, 658)])
    far = near.transpose(Image.FLIP_LEFT_RIGHT)
    rest = without(cat, [(976, 584), (1050, 612), (1080, 588), (1112, 574), (1146, 574), (1146, 654), (1090, 676), (1070, 688), (976, 662)])
    # The book hid his tummy, so paint one behind what is left.
    tummy = Image.new('RGBA', cat.size)
    draw = ImageDraw.Draw(tummy)
    draw.ellipse((940, 560, 1112, 712), fill=(158, 66, 32, 255))
    draw.ellipse((945, 560, 1107, 708), fill=(222, 120, 48, 255))
    draw.ellipse((984, 560, 1078, 690), fill=(250, 226, 188, 255))
    mug = Image.new('RGBA', cat.size)
    draw = ImageDraw.Draw(mug)
    outline, glaze, dark, band = (110, 62, 48, 255), (243, 222, 184, 255), (212, 172, 126, 255), (112, 146, 110, 255)
    draw.rounded_rectangle((994, 606, 1068, 680), 14, fill=outline)
    draw.rounded_rectangle((1000, 610, 1062, 674), 10, fill=glaze)
    draw.rectangle((1052, 618, 1062, 666), fill=dark)
    draw.rectangle((1000, 654, 1062, 665), fill=band)
    draw.ellipse((994, 596, 1068, 620), fill=outline)
    draw.ellipse((1001, 601, 1061, 615), fill=(150, 92, 54, 255))
    # Mirrored paw: land its centre on the mug's right side.
    return frame([tummy, without(rest, STUMPS['reading']), mug, turn(near, (0, 0), 0, (14, 8)), turn(far, (0, 0), 0, (1072 - (cat.width - 980), 8))], 1000, 716)


def wave():
    cat, place = tailless('waving')
    arm = moods((512, 440), (605, 440), (605, 570), (560, 670), (498, 690), (498, 636), (524, 590), (524, 530), (512, 520))
    moving, rest = region(cat, arm), without(cat, arm)
    return [frame([turn(moving, moods((512, 660))[0], angle), rest], *place) for angle in (0, -12)]


def settle(cell, row):
    return [cell, breathe(cell, row)]


def blinking(make):
    return make() + with_eyes_shut(make)


sleep = still((80, 150, 395, 356), 240, 350)
rows = [
    settle(sleep, 44),
    walk(),
    [still((850, 90, 1165, 362), 1010, 356)],
    blinking(hammer),
    blinking(typing),
    blinking(lambda: settle(seated('reading'), 46)),
    blinking(lambda: settle(tea(), 46)),
    blinking(wave),
    settle(seated('cheering'), 46),
    settle(seated('sorry'), 46),
    *map(tail, TAILS),
]
sheet = Image.new('RGBA', (CELL[0] * 8, CELL[1] * len(rows)))
for y, frames in enumerate(rows):
    for x, cell in enumerate(frames):
        sheet.paste(Image.fromarray(cell, 'RGBA'), (x * CELL[0], y * CELL[1]))
alpha = sheet.getchannel('A')
flat = sheet.convert('RGB').quantize(48, dither=Image.Dither.NONE).convert('RGB')
flat.putalpha(alpha)
flat.save(HERE.parents[1] / 'public/pip.png', optimize=True)

# The app icon: he peeks up from the bottom edge of a rounded plum tile, with the margin macOS icons use.
face = Image.fromarray(typing()[0], 'RGBA').crop((19, 6, 58, 40))
face = face.crop(face.getchannel('A').getbbox())
tile = Image.new('L', (1024, 1024))
ImageDraw.Draw(tile).rounded_rectangle((100, 100, 923, 923), 185, fill=255)
icon = Image.new('RGBA', tile.size, (62, 39, 53, 255))
big = face.resize((face.width * 19, face.height * 19), Image.NEAREST)
icon.alpha_composite(big, ((1024 - big.width) // 2, 924 - big.height))
icon.putalpha(tile)
icon.save(HERE.parents[1] / 'desktop/icon.png', optimize=True)
# The same tile without the margin, for the page header and browser tab.
icon.crop((100, 100, 924, 924)).resize((128, 128), Image.LANCZOS).save(HERE.parents[1] / 'public/icon.png', optimize=True)
