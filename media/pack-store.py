"""Check the listing artwork against the release targets and bundle it locally."""
import json
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

def find_uglifyjs():
    for candidate in (
        shutil.which('uglifyjs'),
        Path.home() / '.local/share/pebble-sdk/SDKs/4.44/node_modules/.bin/uglifyjs',
        Path.home() / 'Library/Application Support/Pebble SDK/SDKs/4.44/node_modules/.bin/uglifyjs',
    ):
        if candidate and Path(candidate).is_file():
            return str(candidate)
    return None

def minify_js(data):
    tool = find_uglifyjs()
    if not tool:
        return data
    res = subprocess.run([tool, '-c', '-m'], input=data, capture_output=True)
    return res.stdout if res.returncode == 0 and res.stdout else data

root = Path(__file__).resolve().parents[1]
pbw = root / 'build' / (root.name + '.pbw')
if not pbw.exists():
    pbw = root / 'build/recall.pbw'
with ZipFile(pbw) as app:
    info = json.loads(app.read('appinfo.json'))
assert info['uuid'] == '86cbed96-adcf-43c8-a535-87dfdaebae13'
output = root / f"build/Recall-{info['versionLabel']}-store.zip"
sizes = {'flint': (144, 168), 'emery': (200, 228), 'gabbro': (260, 260)}
if set(info['targetPlatforms']) != set(sizes):
    raise ValueError('Store builds require all three watch platforms')

# Keep the SDK bundle and its source map for local debugging.
release = output.with_suffix('.pbw')
with ZipFile(pbw) as app:
    required = {'appinfo.json', info['configPage'], 'pebble-js-app.js'}
    for platform in sizes:
        required.update(f'{platform}/{name}' for name in
                        ('manifest.json', 'pebble-app.bin', 'app_resources.pbpack'))
    missing = required.difference(app.namelist())
    if missing:
        raise ValueError(f'Missing store files: {sorted(missing)}')
    entries = []
    for name in app.namelist():
        if name.endswith('.js.map'):
            continue
        data = app.read(name)
        if name == 'pebble-js-app.js':
            data = data.rstrip().removesuffix(b'//# sourceMappingURL=pebble-js-app.js.map')
            data = minify_js(data)
        entries.append((name, data))

sevenzip = shutil.which('7z')
if release.exists():
    release.unlink()
if sevenzip:
    with tempfile.TemporaryDirectory() as stage:
        stage_dir = Path(stage)
        names = []
        for name, data in entries:
            target = stage_dir / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            names.append(name)
        subprocess.run(
            [sevenzip, 'a', '-tzip', '-mm=Deflate', '-mx=9', '-mpass=15', '-mfb=258',
             str(release), *names],
            cwd=stage_dir, check=True, stdout=subprocess.DEVNULL,
        )
else:
    with ZipFile(release, 'w', ZIP_DEFLATED, compresslevel=9) as store:
        for name, data in entries:
            store.writestr(name, data)

with ZipFile(release) as store:
    assert store.testzip() is None
    assert all(f.compress_type == ZIP_DEFLATED for f in store.infolist())
    assert b'pebble-js-app.js.map' not in store.read('pebble-js-app.js')
    assert not any(name.endswith('.js.map') for name in store.namelist())
print(f'{pbw.stat().st_size / 2**20:.2f} MiB -> {release.stat().st_size / 2**20:.2f} MiB. {release}')

images = {'store-icons/icon_small_80.png': (80, 80),
          'store-icons/icon_large_144.png': (144, 144),
          'media/recall.png': (1200, 630),
          'resources/images/menu_icon.png': (25, 25)}
for platform in info['targetPlatforms']:
    images[f'store-assets/banner_{platform}_720x320.png'] = (720, 320)
    for i, name in enumerate(('question', 'answer', 'image', 'decks', 'menu'), 1):
        images[f'store-assets/screens/{platform}_{i}_{name}.png'] = sizes[platform]
for path, expected in images.items():
    data = (root / path).read_bytes()
    assert data[:8] == b'\x89PNG\r\n\x1a\n' and len(data) < 4_400_000, path
    assert struct.unpack('>II', data[16:24]) == expected, path
with ZipFile(output, 'w', ZIP_DEFLATED) as folder:
    folder.write(release, 'recall.pbw', compress_type=ZIP_STORED)
    for path in [*images, 'media/launch.md', 'store-assets/description.txt', 'store-assets/release-notes.txt']:
        folder.write(root / path, path)
with ZipFile(output) as folder:
    assert folder.testzip() is None
print(f'{len(images)} PNGs verified. {output}')
