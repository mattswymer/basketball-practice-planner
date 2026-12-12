#!/usr/bin/env python3
"""Generate Android launcher resources from the checked-in app icon source."""

from __future__ import annotations

import base64
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ANDROID_RES = ROOT / "android" / "app" / "src" / "main" / "res"
ICON_SOURCE = ROOT / ".github" / "assets" / "app-icon.webp.b64"
BACKGROUND = "#163DB0"
DENSITIES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

encoded = ICON_SOURCE.read_text(encoding="ascii").strip()
source = Image.open(BytesIO(base64.b64decode(encoded))).convert("RGBA")

for folder, size in DENSITIES.items():
    destination = ANDROID_RES / folder
    destination.mkdir(parents=True, exist_ok=True)
    icon = source.resize((size, size), Image.Resampling.LANCZOS).convert("RGB")
    icon.save(destination / "ic_launcher.png", optimize=True)
    icon.save(destination / "ic_launcher_round.png", optimize=True)

# Adaptive icon foregrounds are displayed inside Android's mask-safe area.
# Crop away some of the source's outer blue canvas so the basketball remains
# a useful size after the launcher applies its circular/squircle mask.
foreground_dir = ANDROID_RES / "mipmap-xxxhdpi"
width, height = source.size
side = int(min(width, height) * 0.88)
left = (width - side) // 2
top = (height - side) // 2
foreground = source.crop((left, top, left + side, top + side))
foreground = foreground.resize((432, 432), Image.Resampling.LANCZOS)
foreground.save(foreground_dir / "ic_launcher_foreground.png", optimize=True)

adaptive_dir = ANDROID_RES / "mipmap-anydpi-v26"
adaptive_dir.mkdir(parents=True, exist_ok=True)
adaptive_xml = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/planner_icon_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
"""
for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
    (adaptive_dir / name).write_text(adaptive_xml, encoding="utf-8")

values_dir = ANDROID_RES / "values"
values_dir.mkdir(parents=True, exist_ok=True)
(values_dir / "planner_icon_background.xml").write_text(
    f'''<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="planner_icon_background">{BACKGROUND}</color>
</resources>
''',
    encoding="utf-8",
)

print("Generated Android launcher icons for mdpi through xxxhdpi and adaptive icons.")
