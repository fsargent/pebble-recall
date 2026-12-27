"""Check the watch resource index, image streams and starter card references."""
from pathlib import Path
from struct import unpack_from

raw = Path('resources/flags.bin').read_bytes()
cards = Path('resources/cards.bin').read_bytes()
names = [row.split('\t')[1] for row in Path('resources/flags.tsv').read_text().splitlines()]
assert len(set(names)) == 100
offsets = [*unpack_from('<200I', raw), len(raw)]
assert offsets[0] == 800
for i, (start, end) in enumerate(zip(offsets, offsets[1:])):
    w, h, color = raw[start:start+3]
    assert 0 < w <= 144 and 0 < h <= 96 and color == (i < 100)
    pixels = raw[start+3:end]
    if color:
        size = 0
        stream = iter(pixels)
        for byte in stream:
            if byte >= 128:
                assert byte > 128 and next(stream) < 64
                size += byte & 127
            else:
                assert byte < 64
                size += 1
        assert size == w*h
    else:
        assert len(pixels) == (w*h+7)//8
    n = i % 100
    left, right = unpack_from('<HH', cards, 2*(416+n))
    assert cards[left:right] == f'\x01{n};Which country?\0{names[n]}\0'.encode()
print('100 flag cards, color and monochrome image streams passed')
