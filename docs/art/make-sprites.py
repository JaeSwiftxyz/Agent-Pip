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
SOURCE = np.asarray(Image.open(HERE / 'concepts/a-storybook.png').convert('RGB')).astype(int)
SCALE, CELL, FEET = 0.19, (72, 60), 58


# Where his eyes are in the picture, for each sitting cat.
EYES = [(206, 542, 217, 566), (258, 552, 271, 578), (619, 560, 632, 581), (677, 556, 688, 578), (1010, 551, 1023, 571), (1069, 552, 1080, 571)]
PAINT = {'dark': (62, 28, 26), 'fur': (240, 154, 72), 'deep': (200, 88, 38)}


def with_eyes(look, make):
    """Runs `make` on the concept picture with different eyes painted in."""
    global SOURCE
    original = SOURCE
    picture = Image.fromarray(SOURCE.astype(np.uint8))
    draw = ImageDraw.Draw(picture)
    for index, (left, top, right, bottom) in enumerate(EYES):
        x, y = (left + right) // 2, (top + bottom) // 2
        draw.rectangle((left - 3, top - 3, right + 3, bottom + 3), fill=PAINT['fur'])
        if look == 'shut':
            draw.rectangle((x - 10, y + 2, x + 10, y + 8), fill=PAINT['dark'])
        if look == 'happy':
            draw.rectangle((x - 6, y - 6, x + 6, y), fill=PAINT['dark'])
            draw.rectangle((x - 12, y, x - 6, y + 7), fill=PAINT['dark'])
            draw.rectangle((x + 6, y, x + 12, y + 7), fill=PAINT['dark'])
        if look == 'sorry':
            draw.rectangle((x - 9, y, x + 3, y + 11), fill=PAINT['dark'])
            inner = 1 if index % 2 == 0 else -1
            draw.line((x - 12 * inner, y - 12, x + 9 * inner, y - 22), fill=PAINT['deep'], width=8)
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
}
# The same outlines without the join, so nothing is left behind when the tail moves.
STUMPS = {
    'hammer': [(84, 600), (186, 600), (186, 640), (166, 668), (166, 704), (84, 704)],
    'typing': [(460, 584), (520, 584), (522, 650), (535, 654), (535, 700), (460, 700)],
    'reading': [(850, 594), (912, 594), (914, 656), (926, 660), (928, 706), (850, 706)],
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


def reading():
    return frame([without(cut_out(TAILS['reading'][0]), STUMPS['reading'])], 1000, 716)


def bookless():
    """The reading pose without the book: his tummy, the rest of him, and his near paw."""
    cat = cut_out(TAILS['reading'][0])
    near = region(cat, [(960, 616), (999, 616), (999, 658), (960, 658)])
    rest = without(cat, [(976, 584), (1050, 612), (1080, 588), (1112, 574), (1146, 574), (1146, 654), (1090, 676), (1070, 688), (976, 662)])
    # The book hid his tummy, so paint one behind what is left.
    tummy = Image.new('RGBA', cat.size)
    draw = ImageDraw.Draw(tummy)
    draw.ellipse((940, 560, 1112, 712), fill=(158, 66, 32, 255))
    draw.ellipse((945, 560, 1107, 708), fill=(222, 120, 48, 255))
    draw.ellipse((984, 560, 1078, 690), fill=(250, 226, 188, 255))
    return tummy, without(rest, STUMPS['reading']), near


def sitting():
    """`bookless` for poses that show his front: a clean paw, a smaller tummy and a shadow under his chin."""
    tummy, rest, near = bookless()
    near = region(near, [(966, 624), (974, 619), (988, 619), (995, 627), (996, 645), (989, 654), (974, 655), (966, 648)])
    outline = Image.new('RGBA', near.size)
    ImageDraw.Draw(outline).ellipse((959, 613, 1002, 660), fill=(150, 58, 28, 255))
    outline.alpha_composite(near)
    draw = ImageDraw.Draw(tummy)
    draw.ellipse((975, 560, 1090, 700), fill=(222, 120, 48, 255))
    draw.ellipse((996, 570, 1072, 684), fill=(250, 226, 188, 255))
    draw.ellipse((984, 560, 1084, 612), fill=(226, 172, 132, 255))
    return tummy, rest, outline


def far_paw(near, x, y):
    """The near paw mirrored, with its centre moved to x and lowered by y."""
    return turn(near.transpose(Image.FLIP_LEFT_RIGHT), (0, 0), 0, (x - (near.width - 980), y))


def tea():
    """Sitting with a mug held in both paws."""
    tummy, rest, near = bookless()
    mug = Image.new('RGBA', rest.size)
    draw = ImageDraw.Draw(mug)
    outline, glaze, dark, band = (110, 62, 48, 255), (243, 222, 184, 255), (212, 172, 126, 255), (112, 146, 110, 255)
    draw.rounded_rectangle((994, 606, 1068, 680), 14, fill=outline)
    draw.rounded_rectangle((1000, 610, 1062, 674), 10, fill=glaze)
    draw.rectangle((1052, 618, 1062, 666), fill=dark)
    draw.rectangle((1000, 654, 1062, 665), fill=band)
    draw.ellipse((994, 596, 1068, 620), fill=outline)
    draw.ellipse((1001, 601, 1061, 615), fill=(150, 92, 54, 255))
    return frame([tummy, rest, mug, turn(near, (0, 0), 0, (14, 8)), far_paw(near, 1072, 8)], 1000, 716)


def raised_arm(size, shoulder, paw):
    """A striped arm with a cream paw, to go behind his body."""
    arm = Image.new('RGBA', size)
    draw = ImageDraw.Draw(arm)
    (x, y), (u, v) = shoulder, paw
    outline, fur, stripe, cream, pad = (150, 58, 28, 255), (236, 140, 58, 255), (206, 92, 38, 255), (253, 232, 196, 255), (238, 158, 130, 255)
    draw.line((x, y, u, v), fill=outline, width=48)
    draw.line((x, y, u, v), fill=fur, width=36)
    middle = [(x + (u - x) * k, y + (v - y) * k) for k in (0.42, 0.6)]
    draw.line((*middle[0], *middle[1]), fill=stripe, width=36)
    draw.ellipse((u - 27, v - 27, u + 27, v + 27), fill=outline)
    draw.ellipse((u - 21, v - 21, u + 21, v + 21), fill=cream)
    draw.ellipse((u - 8, v - 5, u + 8, v + 9), fill=pad)
    return arm


def wave():
    tummy, rest, near = sitting()
    return [frame([raised_arm(rest.size, (1070, 640), paw), tummy, rest, turn(near, (0, 0), 0, (6, 16))], 1000, 716) for paw in ((1146, 566), (1128, 548))]


def cheer():
    tummy, rest, near = sitting()
    # The near arm is part of his side, so hide it under fur before raising a new one.
    side = Image.new('RGBA', rest.size)
    ImageDraw.Draw(side).polygon([(946, 600), (1000, 600), (1000, 664), (946, 664)], fill=(222, 120, 48, 255))
    side = Image.fromarray(np.dstack([np.asarray(side)[..., :3], np.minimum(np.asarray(side)[..., 3], np.asarray(rest)[..., 3])]), 'RGBA')
    arms = [raised_arm(rest.size, (1070, 640), (1144, 536)), raised_arm(rest.size, (950, 640), (890, 536))]
    return [frame([tummy, rest, turn(near, (0, 0), 0, (14, 8)), far_paw(near, 1072, 8)], 1000, 716), frame([*arms, tummy, rest, side], 1000, 716)]


def sorry():
    """Ears down, paws together, looking at the floor."""
    tummy, rest, near = sitting()
    left, right = [(940, 440), (984, 440), (1008, 486), (988, 500), (962, 524), (940, 524)], [(1108, 440), (1062, 440), (1046, 480), (1074, 500), (1092, 520), (1108, 520)]
    ears = [turn(region(rest, left), (976, 512), 62, (-6, 14)), turn(region(rest, right), (1082, 510), -62, (8, 14))]
    # Round off his head where the ears were.
    head = Image.new('RGBA', rest.size)
    draw = ImageDraw.Draw(head)
    draw.ellipse((940, 474, 1106, 610), fill=(158, 66, 32, 255))
    draw.ellipse((946, 480, 1100, 610), fill=(240, 154, 72, 255))
    return frame([*ears, head, tummy, without(without(rest, left), right), turn(near, (0, 0), 0, (30, 0)), far_paw(near, 1054, 0)], 1000, 716)


def settle(cell, row):
    return [cell, breathe(cell, row)]


def blinking(make):
    return make() + with_eyes('shut', make)


sleep = still((80, 150, 395, 356), 240, 350)
rows = [
    settle(sleep, 44),
    walk(),
    [still((850, 90, 1165, 362), 1010, 356)],
    blinking(hammer),
    blinking(typing),
    blinking(lambda: settle(reading(), 46)),
    blinking(lambda: settle(tea(), 46)),
    blinking(wave),
    with_eyes('happy', cheer),
    with_eyes('sorry', lambda: settle(sorry(), 46)),
    tail('hammer'),
    tail('typing'),
    tail('reading'),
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
