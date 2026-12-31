"""Builds src/logos.ts, the well-known logos Pip can hang in his room, as small pixel pictures. Needs Pillow; the app itself does not.

Run from agent-pip/: python3 docs/art/make-logos.py
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw


def paper(width=24, height=24):
    image = Image.new('RGBA', (width, height))
    return image, ImageDraw.Draw(image)


def stamp(image, rows, colour, x, y):
    for down, row in enumerate(rows):
        for along, mark in enumerate(row):
            if mark == '#':
                image.putpixel((x + along, y + down), (*bytes.fromhex(colour[1:]), 255))


def solana():
    image, _ = paper(24, 19)
    stops = [(153, 69, 255), (122, 110, 245), (84, 151, 213), (20, 241, 149)]
    for bar, leans in enumerate((1, -1, 1)):
        for row in range(5):
            slant = (4 - row if leans > 0 else row)
            for x in range(slant, slant + 20):
                along = (x + (19 - bar * 7 - row)) / 43 * 3
                low = min(int(along), 2)
                mix = [round(a + (b - a) * (along - low)) for a, b in zip(stops[low], stops[low + 1])]
                image.putpixel((x, bar * 7 + row), tuple(v // 12 * 12 for v in mix) + (255,))
    return image


def bitcoin():
    image, draw = paper()
    draw.ellipse((0, 0, 23, 23), fill='#c96f12')
    draw.ellipse((1, 0, 22, 21), fill='#f7931a')
    draw.arc((2, 1, 21, 20), 190, 280, fill='#ffc067')
    stamp(image, ['..#.#...', '..#.#...', '######..', '.##..##.', '.##..##.', '.#####..', '.##..##.', '.##...##', '.##...##', '.##..##.', '######..', '..#.#...', '..#.#...'], '#fff4e0', 8, 5)
    return image


def ethereum():
    image, draw = paper(18, 26)
    draw.polygon([(8, 0), (0, 12), (8, 17)], fill='#8a93d8')
    draw.polygon([(9, 0), (17, 12), (9, 17)], fill='#5a64b4')
    draw.polygon([(8, 9), (0, 12), (8, 17)], fill='#6b75c8')
    draw.polygon([(9, 9), (17, 12), (9, 17)], fill='#3c4690')
    draw.polygon([(8, 25), (0, 15), (8, 19)], fill='#8a93d8')
    draw.polygon([(9, 25), (17, 15), (9, 19)], fill='#5a64b4')
    return image


S = ['.####.', '##..##', '##....', '.####.', '....##', '##..##', '.####.']


def javascript():
    image, draw = paper(22, 22)
    draw.rectangle((0, 0, 21, 21), fill='#f0d84a')
    draw.line((0, 21, 21, 21), fill='#c9b02e')
    stamp(image, ['...##', '...##', '...##', '...##', '...##', '##.##', '.###.'], '#2b2622', 7, 12)
    stamp(image, S, '#2b2622', 14, 12)
    return image


def typescript():
    image, draw = paper(22, 22)
    draw.rectangle((0, 0, 21, 21), fill='#3178c6')
    draw.line((0, 21, 21, 21), fill='#225a99')
    stamp(image, ['######', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..'], '#f4f8ff', 6, 12)
    stamp(image, S, '#f4f8ff', 14, 12)
    return image


def python():
    image, draw = paper(24, 24)
    draw.rounded_rectangle((6, 0, 17, 11), 2, fill='#4b8bbe')
    draw.rounded_rectangle((0, 6, 17, 11), 2, fill='#4b8bbe')
    draw.rounded_rectangle((0, 6, 5, 17), 2, fill='#4b8bbe')
    draw.line((6, 5, 11, 5), fill='#2f6690')
    draw.point((8, 2), fill='#ffffff')
    half = image.rotate(180)
    for y in range(24):
        for x in range(24):
            r, g, b, solid = half.getpixel((x, y))
            if solid:
                image.putpixel((x, y), {(75, 139, 190): (255, 212, 59, 255), (47, 102, 144): (201, 160, 32, 255)}.get((r, g, b), (255, 255, 255, 255)))
    return image


def react():
    image, draw = paper(26, 24)
    import math
    for turn in (0, 60, 120):
        for step in range(720):
            angle, lean = step * math.pi / 360, math.radians(turn)
            x, y = 12 * math.cos(angle), 4.6 * math.sin(angle)
            px, py = 12.5 + x * math.cos(lean) - y * math.sin(lean), 11.5 + x * math.sin(lean) + y * math.cos(lean)
            image.putpixel((min(25, max(0, round(px))), min(23, max(0, round(py)))), (97, 218, 251, 255))
    draw.rectangle((11, 10, 14, 13), fill='#c8f4ff')
    return image


def docker():
    image, draw = paper(28, 20)
    for row, columns in enumerate([(3,), (1, 2, 3), (0, 1, 2, 3, 4)]):
        for column in columns:
            draw.rectangle((2 + column * 4, 1 + row * 4 - (row == 0), 4 + column * 4, 3 + row * 4), fill='#6fc0f5' if (row + column) % 2 else '#4aa5e8')
    draw.rectangle((0, 12, 22, 14), fill='#2496ed')
    draw.polygon([(0, 12), (24, 12), (20, 17), (15, 19), (6, 19), (2, 17)], fill='#2496ed')
    draw.polygon([(21, 12), (22, 7), (24, 9), (27, 9), (25, 12)], fill='#2496ed')
    draw.point((6, 14), fill='#ffffff')
    draw.line((4, 18, 16, 18), fill='#1a6fb5')
    return image


def grid(image, glow=None):
    image = image.crop(image.getbbox())
    letters, palette, rows = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', {}, []
    for y in range(image.height):
        row = ''
        for x in range(image.width):
            r, g, b, solid = image.getpixel((x, y))
            row += palette.setdefault(f'#{r:02x}{g:02x}{b:02x}', letters[len(palette)]) if solid else '.'
        rows.append(row)
    return {'palette': {letter: colour for colour, letter in palette.items()}, 'rows': rows, **({'glow': glow} if glow else {})}


logos = {'solana': grid(solana(), '#7d5cff'), 'bitcoin': grid(bitcoin()), 'ethereum': grid(ethereum()), 'javascript': grid(javascript()), 'typescript': grid(typescript()), 'python': grid(python()), 'react': grid(react(), '#4fc4ea'), 'docker': grid(docker())}
Path('src/logos.ts').write_text("import type { Art } from './things.ts';\n\n// Built by docs/art/make-logos.py.\nexport const LOGOS: Record<string, Art> = {\n" + ''.join(f'  {name}: {json.dumps(art)},\n' for name, art in logos.items()) + '};\n')
