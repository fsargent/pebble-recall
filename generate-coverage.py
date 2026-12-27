"""Regenerate the importer's character map with uv run --with fonttools generate-coverage.py."""

import hashlib
import json
from pathlib import Path

from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parent
font = root / "resources/DejaVuSans.ttf"
# Pebble reserves U+25AF as the missing-character box.
with TTFont(font) as face:
    codes = sorted(cp for cp in face.getBestCmap() if cp >= 32 and cp != 0x25AF)

ranges = []
for cp in codes:
    if not ranges or cp > ranges[-1][1] + 1:
        ranges.append([cp, cp])
    else:
        ranges[-1][1] = cp

coverage = {"sha256": hashlib.sha256(font.read_bytes()).hexdigest(), "ranges": ranges}
(root / "settings/coverage.json").write_text(json.dumps(coverage, separators=(",", ":")) + "\n")
