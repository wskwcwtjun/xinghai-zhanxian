#!/usr/bin/env python3
"""把 assets-b64/ 里的 base64 文本还原成 assets/sprites/*.webp"""
import base64, pathlib
root = pathlib.Path(__file__).parent
out = root / "assets/sprites"
out.mkdir(parents=True, exist_ok=True)
for f in sorted((root / "assets-b64/sprites").glob("*.b64")):
    (out / f.name[:-4]).write_bytes(base64.b64decode(f.read_text()))
    print("restored", f.name[:-4])
print("done. 打开 index.html 即可游玩（建议用本地服务器: python3 -m http.server）")
