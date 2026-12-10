#!/usr/bin/env python3
"""첫 레벨업 선물 그림을 앱 규격으로 옮긴다 (docs/GAME_SYSTEM.md 24절).

입력 폴더(그림 워커가 넘긴 것, 배경을 뺀 투명 PNG):
  <theme>-<mood>.png   윤슬이 겨울 코트를 입은 모습 (원래 윤슬 @3x를 1024 자홍 바탕에 깔고 편집한 것)
  <theme>-icons.png    선물 셋 아이콘 시트(자홍 바탕 그대로) — 왼쪽부터 아공간 주머니, 겨울 코트, 경험치 버프권

나가는 것:
  assets/themes/<theme>/hero-coat/<mood>@2x.png (640) · @3x.png (960, 정수 최근접 확대)
  assets/themes/<theme>/keepsakes/{pouch,coat,boost}.png (64칸 격자 ×4 = 256)

윤슬은 원래 그림과 키(머리 끝~발끝)를 맞추고, 발 줄과 발 가운데를 원래 그림에 맞춰 놓는다 —
그래야 발 위치 보정(heroFootX)을 원래 값 그대로 쓰고, 입고 벗을 때 윤슬이 제자리에서 옷만 바뀐다.

  python3 -I scripts/keepsakes/prepare_keepsakes.py <입력 폴더>
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
THEMES = ["normal", "hunter", "murim"]
MOODS = ["lively", "rest", "stiff", "full", "tired", "recover"]
ICONS = ["pouch", "coat", "boost"]
ALPHA_CUT = 128


def solid_bbox(im: Image.Image) -> tuple[int, int, int, int]:
    mask = im.getchannel("A").point(lambda a: 255 if a >= ALPHA_CUT else 0)
    box = mask.getbbox()
    if not box:
        raise SystemExit("빈 그림")
    return box


def feet_x(im: Image.Image, box: tuple[int, int, int, int]) -> float:
    """bbox 아래 8% 줄의 불투명 점 가운데 (발 가운데)"""
    l, t, r, b = box
    rows = max(4, (b - t) * 8 // 100)
    a = im.getchannel("A")
    xs = [x for y in range(b - rows, b) for x in range(l, r) if a.getpixel((x, y)) >= ALPHA_CUT]
    return sum(xs) / len(xs)


def hard_alpha(im: Image.Image) -> Image.Image:
    r, g, b, a = im.split()
    a = a.point(lambda v: 255 if v >= ALPHA_CUT else 0)
    return Image.merge("RGBA", (r, g, b, a))


def resize_premultiplied(im: Image.Image, size: tuple[int, int]) -> Image.Image:
    return im.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")


def nearest_3x(im2: Image.Image) -> Image.Image:
    """@2x(640) → @3x(960) 정수 산술 최근접 (src = ((2i+1)·640) // 1920) — 노말 @3x와 같은 방식"""
    src = im2.load()
    out = Image.new("RGBA", (960, 960))
    dst = out.load()
    for y in range(960):
        sy = ((2 * y + 1) * 640) // 1920
        for x in range(960):
            dst[x, y] = src[((2 * x + 1) * 640) // 1920, sy]
    return out


def prepare_hero(src_dir: Path, theme: str, mood: str) -> None:
    orig = Image.open(ROOT / f"assets/themes/{theme}/hero/{mood}@2x.png").convert("RGBA")
    made = Image.open(src_dir / f"{theme}-{mood}.png").convert("RGBA")
    obox = solid_bbox(orig)
    nbox = solid_bbox(made)
    # 편집 입력은 @3x(960)를 1024 바탕에 깐 것이라 기대 배율은 640/960 × 1024/폭. 키 맞춤이 그보다 8% 넘게 어긋나면 기대 배율로
    expected = 640 / 960 * 1024 / made.width
    scale = (obox[3] - obox[1]) / (nbox[3] - nbox[1])
    if abs(scale / expected - 1) > 0.08:
        print(f"  {theme}-{mood}: 키 맞춤 {scale:.3f}이 기대 {expected:.3f}와 멀어 기대 배율로")
        scale = expected
    crop = made.crop(nbox)
    w, h = round(crop.width * scale), round(crop.height * scale)
    body = hard_alpha(resize_premultiplied(crop, (w, h)))
    bbox = solid_bbox(body)
    dx = feet_x(orig, obox) - (feet_x(body, bbox))
    left = round(dx)
    top = obox[3] - bbox[3]
    canvas = Image.new("RGBA", (640, 640))
    canvas.alpha_composite(body, (max(0, left), max(0, top)), (max(0, -left), max(0, -top)))
    out_dir = ROOT / f"assets/themes/{theme}/hero-coat"
    out_dir.mkdir(parents=True, exist_ok=True)
    canvas.save(out_dir / f"{mood}@2x.png", optimize=True)
    nearest_3x(canvas).save(out_dir / f"{mood}@3x.png", optimize=True)


def flood_key(im: Image.Image, reach: float = 120.0, near: float = 36.0) -> Image.Image:
    """자홍 바탕 빼기 — 가장자리에서 이어진 바탕만 지운다. 주머니의 보라처럼 자홍에 가까운 색이 그림 안에 있어도 남는다.
    그림에 갇힌 바탕(끈 사이 등)은 자홍에 아주 가까운 점(near)만 지운다."""
    rgb = im.convert("RGB")
    w, h = rgb.size
    px = rgb.load()
    border = [px[x, y] for x in range(0, w, 7) for y in (0, h - 1)] + [px[x, y] for y in range(0, h, 7) for x in (0, w - 1)]
    key = tuple(sorted(c[i] for c in border)[len(border) // 2] for i in range(3))
    dist = lambda c: sum((c[i] - key[i]) ** 2 for i in range(3)) ** 0.5  # noqa: E731
    clear = [[False] * w for _ in range(h)]
    stack = [(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)]
    while stack:
        x, y = stack.pop()
        if clear[y][x] or dist(px[x, y]) > reach:
            continue
        clear[y][x] = True
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not clear[ny][nx]:
                stack.append((nx, ny))
    out = im.convert("RGBA")
    o = out.load()
    for y in range(h):
        for x in range(w):
            if clear[y][x] or dist(px[x, y]) <= near:
                o[x, y] = (0, 0, 0, 0)
    return out


def prepare_icons(src_dir: Path, theme: str) -> None:
    # 아이콘 시트는 배경을 빼지 않은 원본(자홍 바탕)을 받는다 — 색 빼기(despill)는 보라 주머니를 어둡게 만든다
    sheet = flood_key(Image.open(src_dir / f"{theme}-icons.png"))
    third = sheet.width // 3
    out_dir = ROOT / f"assets/themes/{theme}/keepsakes"
    out_dir.mkdir(parents=True, exist_ok=True)
    for i, name in enumerate(ICONS):
        cell = sheet.crop((i * third, 0, (i + 1) * third, sheet.height))
        crop = cell.crop(solid_bbox(cell))
        k = 52 / max(crop.size)
        w, h = max(1, round(crop.width * k)), max(1, round(crop.height * k))
        small = hard_alpha(resize_premultiplied(crop, (w, h)))
        # 색을 줄여 픽셀 그림답게 (전리품 아이콘은 40~130색)
        alpha = small.getchannel("A")
        rgb = small.convert("RGB").quantize(colors=48, method=Image.Quantize.MEDIANCUT).convert("RGB")
        small = Image.merge("RGBA", (*rgb.split(), alpha))
        grid = Image.new("RGBA", (64, 64))
        grid.alpha_composite(small, ((64 - w) // 2, (64 - h) // 2))
        grid.resize((256, 256), Image.NEAREST).save(out_dir / f"{name}.png", optimize=True)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    src_dir = Path(sys.argv[1])
    for theme in THEMES:
        for mood in MOODS:
            prepare_hero(src_dir, theme, mood)
        prepare_icons(src_dir, theme)
        print(f"{theme}: 윤슬 코트 {len(MOODS)} · 선물 아이콘 {len(ICONS)}")


if __name__ == "__main__":
    main()
