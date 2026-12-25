#!/usr/bin/env python3
"""
앱 아이콘 — 노말 낮 바탕 위 윤슬(활기) 윗몸. 웹 앱(PWA)을 홈 화면에 추가했을 때와 아이폰·안드로이드 앱이 같은 그림을 쓴다
(docs/OPERATIONS.md, docs/NATIVE_RELEASE.md).

    python3 scripts/pwa/make_icons.py

결과 (expo export가 public/을 웹 빌드 맨 위로 옮긴다):
  public/icons/icon-192.png, icon-512.png   — manifest "any"
  public/icons/maskable-512.png             — manifest "maskable" (안드로이드가 원·둥근 네모로 잘라도 얼굴이 남게 더 작게)
  public/icons/apple-touch-icon.png         — iOS 홈 화면 (180)
  assets/images/favicon.png                 — 브라우저 탭 (48, app.json web.favicon)
  assets/images/icon.png                    — 아이폰 앱·App Store (1024, 투명 없음 — 투명이 있으면 올릴 때 거절된다)
  assets/images/android-icon-foreground.png — 안드로이드 적응형 아이콘 앞 그림 (1024, 투명 바탕. 뒤 색은 app.json)

바탕은 노말 낮 화면 바탕(surface.json의 page 색), 그림은 assets/themes/normal/hero/의 lively@2x.png(웹)·lively@3x.png(앱).
필요한 것: Python 3, Pillow. 과금 없음.
"""
from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
HERO = ROOT / 'assets/themes/normal/hero/lively@2x.png'
HERO_3X = ROOT / 'assets/themes/normal/hero/lively@3x.png'
# 모자 위 끝부터 재킷 가운데까지 (640 그림 기준) — 작은 아이콘에서도 얼굴이 읽히게 다리는 빼고, 자른 아래 끝은 아이콘 아래 끝에 붙인다
CROP = (150, 112, 490, 440)
# 안드로이드는 108dp 그림에서 가운데 72dp만 여러 모양으로 잘라 보인다. 그 72dp 안에서 아이폰 아이콘처럼 보이게 놓고,
# 아래로는 다리까지 그림을 이어 어떤 모양으로 잘라도 빈 바닥이 드러나지 않게 한다
ANDROID_SIZE = 1024
ANDROID_VISIBLE = 72 / 108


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


def app_icon(size: int, fill: float) -> Image.Image:
    """icon()과 같은 자리, @3x 원본 — 1024에서 덜 뭉개진다"""
    hero = Image.open(HERO_3X).convert('RGBA').crop(tuple(round(v * 1.5) for v in CROP))
    scale = size * fill / hero.height
    hero = hero.resize((round(hero.width * scale), round(hero.height * scale)), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), paper())
    canvas.alpha_composite(hero, ((size - hero.width) // 2, size - hero.height))
    return canvas.convert('RGB')


def android_foreground(fill: float) -> Image.Image:
    visible = ANDROID_SIZE * ANDROID_VISIBLE
    left, top, right, bottom = (v * 1.5 for v in CROP)
    scale = visible * fill / (bottom - top)
    y = round((ANDROID_SIZE + visible) / 2 - visible * fill)
    hero = Image.open(HERO_3X).convert('RGBA')
    reach = min(hero.height, round(top + (ANDROID_SIZE - y) / scale))
    hero = hero.crop((round(left), round(top), round(right), reach))
    hero = hero.resize((round(hero.width * scale), round(hero.height * scale)), Image.LANCZOS)
    canvas = Image.new('RGBA', (ANDROID_SIZE, ANDROID_SIZE), (0, 0, 0, 0))
    canvas.alpha_composite(hero.crop((0, 0, hero.width, min(hero.height, ANDROID_SIZE - y))), ((ANDROID_SIZE - hero.width) // 2, y))
    return canvas


def main() -> None:
    out = ROOT / 'public/icons'
    out.mkdir(parents=True, exist_ok=True)
    icon(192, 0.88).save(out / 'icon-192.png', optimize=True)
    icon(512, 0.88).save(out / 'icon-512.png', optimize=True)
    icon(512, 0.72).save(out / 'maskable-512.png', optimize=True)
    icon(180, 0.88).save(out / 'apple-touch-icon.png', optimize=True)
    icon(48, 1.0).save(ROOT / 'assets/images/favicon.png', optimize=True)
    app_icon(1024, 0.88).save(ROOT / 'assets/images/icon.png', optimize=True)
    android_foreground(0.84).save(ROOT / 'assets/images/android-icon-foreground.png', optimize=True)
    print('icons →', out.relative_to(ROOT), '+ assets/images/{favicon,icon,android-icon-foreground}.png')


if __name__ == '__main__':
    main()
