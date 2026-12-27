"""Build the committed watch resource from MIT-licensed flag-icons 7.10.0.

npm install --prefix build/flagtools --ignore-scripts flag-icons@7.10.0
uv run --with pillow generate-flags.py   # requires rsvg-convert
"""
from io import BytesIO
from pathlib import Path
from struct import pack
from subprocess import check_output

from PIL import Image

icons = Path('build/flagtools/node_modules/flag-icons/flags/4x3')
codes = [line.split('\t')[0] for line in Path('resources/flags.tsv').read_text().splitlines()]
assert len(set(codes)) == len(codes) == 100
bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]


def encode(image, color):
    w, h = (112, 84) if color else (80, 60)
    out = bytearray([w, h, int(color)])
    pixels = image.resize((w, h), Image.Resampling.LANCZOS).convert('RGB').tobytes()
    if color:
        values = [(r+42)//85*16 + (g+42)//85*4 + (b+42)//85
                  for r, g, b in zip(*[iter(pixels)]*3)]
        i = 0
        while i < len(values):
            n = 1
            while n < 127 and i+n < len(values) and values[i+n] == values[i]:
                n += 1
            if n >= 3:
                out.extend([128+n, values[i]])
            else:
                out.extend([values[i]]*n)
            i += n
    else:
        for i, (r, g, b) in enumerate(zip(*[iter(pixels)]*3)):
            if i % 8 == 0:
                out.append(0)
            if (299*r + 587*g + 114*b)/1000 > 16*bayer[(i//w%4)*4+i%4]+8:
                out[-1] |= 1 << (i%8)
    return out


images = []
for code in codes:
    png = check_output(['rsvg-convert', '-w', '448', str(icons / (code+'.svg'))])
    images.append(Image.open(BytesIO(png)).convert('RGBA'))
offsets = []
data = bytearray()
for color in (True, False):
    for image in images:
        offsets.append(8*len(images) + len(data))
        data.extend(encode(image, color))
Path('resources/flags.bin').write_bytes(pack('<200I', *offsets) + data)
