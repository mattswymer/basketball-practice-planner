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

# Keep the supplied square artwork intact as the adaptive background layer.
# Android scales this layer to the full icon mask; putting the full image in the
# foreground would shrink it into the smaller foreground safe area.
adaptive_dir = ANDROID_RES / "mipmap-anydpi-v26"
adaptive_dir.mkdir(parents=True, exist_ok=True)
adaptive_background = source.resize((432, 432), Image.Resampling.LANCZOS)
adaptive_background.save(ANDROID_RES / "mipmap-xxxhdpi" / "planner_launcher_background.png", optimize=True)

transparent_foreground = Image.new("RGBA", (432, 432), (0, 0, 0, 0))
transparent_foreground.save(ANDROID_RES / "mipmap-xxxhdpi" / "planner_launcher_foreground.png", optimize=True)

adaptive_xml = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/planner_launcher_background" />
    <foreground android:drawable="@mipmap/planner_launcher_foreground" />
</adaptive-icon>
"""
for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
    (adaptive_dir / name).write_text(adaptive_xml, encoding="utf-8")

print("Generated Android launcher icons for mdpi through xxxhdpi and adaptive icons.")
