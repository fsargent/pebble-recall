from pathlib import Path
import re
from struct import pack

def minify_css(css):
    css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
    css = re.sub(r'\s+', ' ', css).strip()
    css = re.sub(r'\s*([{};,>~+])\s*', r'\1', css)
    return re.sub(r':\s+', ':', css).replace(';}', '}')

root = Path(__file__).parent / 'resources'
def rows(name, width):
    data = [line.split('\t') for line in (root / name).read_text().splitlines()]
    assert len(data) == 100 and all(len(row) == width and all(row) for row in data)
    return data

words = rows('everyday.tsv', 4)
cards = [(row[i], row[0]) for i in range(1, 4) for row in words] + rows('capitals.tsv', 2)
guide = [line.replace('\\n','\n').split('\t') for line in (root / 'guide.tsv').read_text().splitlines()]
assert len(guide) == 8
# Same guide and saved progress, with labels for each rating layout.
for pass_button, return_button in [('Up', 'Select'), ('Select', 'Up')]:
    cards.extend((front, back.format(pass_button=pass_button, return_button=return_button))
                 for front, back in guide)
flags = rows('flags.tsv', 2)
assert {name for code, name in flags} == {name for name, capital in rows('capitals.tsv', 2)}
cards.extend((f'\x01{i};Which country?', name) for i, (_, name) in enumerate(flags))
header_size = 2 * (len(cards) + 1)
payload = bytearray()
offsets = []
for front, back in cards:
    offsets.append(header_size + len(payload))
    pair = f'{front}\0{back}\0'.encode()
    assert len(pair) <= 962
    payload.extend(pair)
offsets.append(header_size + len(payload))
(root / 'cards.bin').write_bytes(pack(f'<{len(offsets)}H', *offsets) + payload)

import json
(root.parent / 'src/pkjs/starter-text.json').write_text(json.dumps([cards[i:i+100] for i in range(0,400,100)] + [cards[400:408], cards[416:]], separators=(',', ':')))
settings = root.parent / 'settings'
image_name = (settings / 'image-name.js').read_text()
index_html = re.sub(r'(<style[^>]*>)(.*?)(</style>)', lambda m: m.group(1) + minify_css(m.group(2)) + m.group(3),
                    (settings / 'index.html').read_text(), flags=re.S)
page = index_html.replace('/*PARSER*/', image_name + (settings / 'import.js').read_text())

import hashlib
coverage = json.loads((settings / 'coverage.json').read_text())
assert coverage['sha256'] == hashlib.sha256((root/'DejaVuSans.ttf').read_bytes()).hexdigest(), 'Run uv run --with fonttools generate-coverage.py'
starters = []
for name, first, count in [('French',0,100), ('Spanish',100,100), ('Italian',200,100),
                           ('Capitals',300,100), ('Recall guide',400,8), ('Flags',416,100)]:
    size = 80 + count*7 + offsets[first+count] - offsets[first]
    starters.append(dict(action='restore', name=name, count=count, size=size,
                         token=2147483647-len(starters)))
page = page.replace('__STARTERS__', json.dumps(starters, separators=(',', ':')))
page = page.replace('__FONT_RANGES__', json.dumps(coverage['ranges'], separators=(',', ':')))
page = page.replace("/*AUDIO*/", (settings / "audio.js").read_text())
page = page.replace("/*IMAGES*/", (settings / "images.js").read_text())

# Bundle the worker locally. The phone only inflates SQLite when opening an APKG.
from base64 import b64encode
vendor = settings / 'vendor'
page = page.replace('/*ACCOUNT*/', (vendor/'sha256.js').read_text() + '\n;' + (settings/'account.js').read_text())
worker = '\n;\n'.join((vendor / f).read_text() for f in ('fflate.js','fzstd.js','sql.js'))
worker += '\n;' + image_name + (settings / 'apkg.js').read_text().replace('__WASM__', b64encode((vendor/'sql.wasm.gz').read_bytes()).decode())
assert '</script' not in worker.lower()
licenses = '\n'.join(p.read_text() for p in sorted(vendor.glob('*.LICENSE')))
licenses += '\n' + (root/'LICENSE_DEJAVU').read_text() + '\n' + (root/'LICENSE_FLAG_ICONS').read_text()
for license_name in ('LICENSE_LATO', 'LICENSE_PBLKIT', 'LICENSE_HEATSHRINK'):
    licenses += '\n' + (root/license_name).read_text()
page = page.replace('/*WORKER*/', '/*\n' + licenses + '\n*/\n' + worker)
(root.parent / 'config.html').write_text(page.replace('__STATE__', '%7B%7D'))
(root.parent / 'src/pkjs/page.json').write_text(json.dumps({'html': page}, separators=(',', ':')))
