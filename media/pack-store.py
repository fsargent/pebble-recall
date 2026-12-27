"""Check the listing artwork against the release targets and bundle it locally."""
import json
import struct
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
pbw = root / 'build/recall.pbw'
with ZipFile(pbw) as app:
    info = json.loads(app.read('appinfo.json'))
assert info['uuid'] == '86cbed96-adcf-43c8-a535-87dfdaebae13'
output = root / f"build/Recall-{info['versionLabel']}-store.zip"
sizes = {'flint': (144, 168), 'emery': (200, 228), 'gabbro': (260, 260)}
images = {'store-icons/icon_small_80.png': (80, 80),
          'store-icons/icon_large_144.png': (144, 144),
          'media/recall.png': (1200, 630),
          'resources/images/menu_icon.png': (25, 25)}
for platform in info['targetPlatforms']:
    images[f'store-assets/banner_{platform}_720x320.png'] = (720, 320)
    for i, name in enumerate(('question', 'answer', 'capitals', 'decks', 'guide'), 1):
        images[f'store-assets/screens/{platform}_{i}_{name}.png'] = sizes[platform]
for path, expected in images.items():
    data = (root / path).read_bytes()
    assert data[:8] == b'\x89PNG\r\n\x1a\n' and len(data) < 4_400_000, path
    assert struct.unpack('>II', data[16:24]) == expected, path
with ZipFile(output, 'w', ZIP_DEFLATED) as folder:
    folder.write(pbw, 'recall.pbw')
    for path in [*images, 'media/launch.md', 'store-assets/description.txt', 'store-assets/release-notes.txt']:
        folder.write(root / path, path)
with ZipFile(output) as folder:
    assert folder.testzip() is None
print(f'{len(images)} PNGs verified. {output}')
