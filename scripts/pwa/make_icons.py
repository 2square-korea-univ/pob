#!/usr/bin/env python3
"""
웹 앱(PWA) 아이콘 — 노말 낮 바탕 위 윤슬(활기) 윗몸. 홈 화면에 추가했을 때 보이는 그림이다 (docs/OPERATIONS.md).

    python3 scripts/pwa/make_icons.py

결과 (expo export가 public/을 웹 빌드 맨 위로 옮긴다):
  public/icons/icon-192.png, icon-512.png   — manifest "any"
  public/icons/maskable-512.png             — manifest "maskable" (안드로이드가 원·둥근 네모로 잘라도 얼굴이 남게 더 작게)
  public/icons/apple-touch-icon.png         — iOS 홈 화면 (180)
  assets/images/favicon.png                 — 브라우저 탭 (48, app.json web.favicon)

바탕은 노말 낮 화면 바탕(surface.json의 page 색), 그림은 assets/themes/normal/hero/lively@2x.png.
필요한 것: Python 3, Pillow. 과금 없음.
"""
from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
HERO = ROOT / 'assets/themes/normal/hero/lively@2x.png'
# 모자 위 끝부터 재킷 가운데까지 (640 그림 기준) — 작은 아이콘에서도 얼굴이 읽히게 다리는 빼고, 자른 아래 끝은 아이콘 아래 끝에 붙인다
CROP = (150, 112, 490, 440)


def paper() -> str:
    surface = json.loads((ROOT / 'assets/themes/normal/surface/surface.json').read_text())
    return surface['day']['page']


def icon(size: int, fill: float) -> Image.Image:
    """size 네모 바탕에 윗몸을 높이가 size × fill이 되게, 가로 가운데·아래 끝에 붙여 둔다"""
    hero = Image.open(HERO).convert('RGBA').crop(CROP)
    scale = size * fill / hero.height
    hero = hero.resize((round(hero.width * scale), round(hero.height * scale)), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), paper())
    canvas.alpha_composite(hero, ((size - hero.width) // 2, size - hero.height))
    return canvas.convert('RGB')


def main() -> None:
    out = ROOT / 'public/icons'
    out.mkdir(parents=True, exist_ok=True)
    icon(192, 0.88).save(out / 'icon-192.png', optimize=True)
    icon(512, 0.88).save(out / 'icon-512.png', optimize=True)
    icon(512, 0.72).save(out / 'maskable-512.png', optimize=True)
    icon(180, 0.88).save(out / 'apple-touch-icon.png', optimize=True)
    icon(48, 1.0).save(ROOT / 'assets/images/favicon.png', optimize=True)
    print('icons →', out.relative_to(ROOT), '+ assets/images/favicon.png')


if __name__ == '__main__':
    main()
