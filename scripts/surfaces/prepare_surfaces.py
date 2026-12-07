#!/usr/bin/env python3
"""
바탕 준비 — 그림 워커가 넘긴 바탕 꾸러미를 검사해 앱 그림으로 옮긴다 (docs/GAME_SYSTEM.md 18절).

    python3 scripts/surfaces/prepare_surfaces.py <꾸러미 폴더> [--themes normal,hunter,murim]

꾸러미 모양: <꾸러미 폴더>/<테마>/surface.json (+ tile-day.png, tile-night.png, ornament.png)
결과: assets/themes/<테마>/surface/surface.json, tile-{day,night}.png(@2x·@3x), ornament.png(@2x·@3x)

surface.json 약속 (그림 워커와 앱 워커가 같이 따른다):
    {
      "day":   {"page", "pageDeep", "card", "cardBorder", "ink", "inkMuted", "accent", "tabBar"},  # '#rrggbb'
      "night": {같은 키},
      "tile":  {"day": "tile-day.png", "night": "tile-night.png", "opacity": 0.06} 또는 null,
      "ornament": "ornament.png" 또는 null,
      "band": {"outdoor": 0–1, "indoor": 0–1}
    }

하는 일:
1. 색 여덟 개가 낮·밤 모두 있는지, '#rrggbb'인지 본다. 대비는 서버 테스트가 본다 (server/tests/surfaces.test.ts).
2. 무늬: 32×32 또는 64×64 정사각형이어야 하고, 이음매 없이 반복되는지(맞은편 가장자리가 이어지는지) 본다.
   1칸 = 1pt(장면과 같은 격자)로 그린다: 원본 = @1x, 최근접 2배·3배 = @2x·@3x.
3. 장식: 1칸 = 2pt로 그린다 (작아서 1pt면 안 보인다): 최근접 2배 = @1x, 4배 = @2x, 6배 = @3x.
   이미 최근접으로 키워 넘긴 그림(예: 48×11칸을 4배로 키운 192×44)은 칸 크기를 찾아 1칸 그림으로 되돌린 뒤 키운다.
4. 옮긴 surface.json에는 그릴 크기(pt)를 더한다: tile.size, ornament.width·height.

필요한 것: Python 3, Pillow. 과금 없음.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from PIL import Image

REPO = Path(__file__).resolve().parents[2]
ASSETS = REPO / "assets" / "themes"
THEMES = ("normal", "hunter", "murim")
KEYS = ("page", "pageDeep", "card", "cardBorder", "ink", "inkMuted", "accent", "tabBar")
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
TILE_SIZES = (32, 64)
TILE_OPACITY_MAX = 0.2
ORNAMENT_MAX = (64, 24)
ORNAMENT_PT_PER_CELL = 2


def fail(msg: str) -> None:
    print(f"멈춤: {msg}", file=sys.stderr)
    sys.exit(1)


def check_colors(theme: str, mode: str, colors: object) -> dict:
    if not isinstance(colors, dict):
        fail(f"{theme}.{mode}: 색 묶음이 없다")
    out = {}
    for key in KEYS:
        value = colors.get(key)
        if not isinstance(value, str) or not HEX.match(value):
            fail(f"{theme}.{mode}.{key}: '#rrggbb'가 아니다 ({value!r})")
        out[key] = value.lower()
    extra = set(colors) - set(KEYS)
    if extra:
        print(f"  {theme}.{mode}: 모르는 키는 버린다 {sorted(extra)}")
    return out


def seamless_gap(img: Image.Image) -> float:
    """
    이어 붙인 자리(맨 오른쪽 열 → 맨 왼쪽 열, 맨 아래 줄 → 맨 위 줄)가 그림 안 어느 이웃 열·줄보다 더 다른 만큼 (0–1).
    이음매 없는 무늬는 이어 붙인 자리도 그림 안의 한 자리처럼 보여서 0이다 (격자 선이 가장자리에 있어도).
    """
    px = img.load()
    w, h = img.size

    def col_diff(a: int, b: int) -> float:
        return sum(sum(abs(x - y) for x, y in zip(px[a, y], px[b, y])) for y in range(h)) / (4 * 255 * h)

    def row_diff(a: int, b: int) -> float:
        return sum(sum(abs(x - y) for x, y in zip(px[x, a], px[x, b])) for x in range(w)) / (4 * 255 * w)

    inner_cols = max(col_diff(x, x + 1) for x in range(w - 1))
    inner_rows = max(row_diff(y, y + 1) for y in range(h - 1))
    return max(0.0, col_diff(w - 1, 0) - inner_cols, row_diff(h - 1, 0) - inner_rows)


def cell_size(img: Image.Image) -> int:
    """최근접으로 k배 키운 그림이면 가장 큰 k (k×k 칸마다 한 색). 아니면 1"""
    w, h = img.size
    for k in range(min(w, h), 1, -1):
        if w % k or h % k:
            continue
        small = img.resize((w // k, h // k), Image.NEAREST)
        if small.resize((w, h), Image.NEAREST).tobytes() == img.tobytes():
            return k
    return 1


def write_scaled(img: Image.Image, out: Path, base: int) -> None:
    """base배를 @1x로, 2·3배를 @2x·@3x로 (최근접)"""
    for suffix, k in (("", base), ("@2x", base * 2), ("@3x", base * 3)):
        target = out.with_name(f"{out.stem}{suffix}{out.suffix}")
        img.resize((img.width * k, img.height * k), Image.NEAREST).save(target, optimize=True)


def prepare(src: Path, theme: str) -> None:
    folder = src / theme
    spec_path = folder / "surface.json"
    if not spec_path.exists():
        print(f"{theme}: 꾸러미 없음 — 건너뛴다 (앱은 흰 바탕으로 그린다)")
        return
    spec = json.loads(spec_path.read_text(encoding="utf8"))
    out_dir = ASSETS / theme / "surface"
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.png"):
        old.unlink()

    result: dict = {"day": check_colors(theme, "day", spec.get("day")), "night": check_colors(theme, "night", spec.get("night"))}

    tile = spec.get("tile")
    if tile is None:
        result["tile"] = None
    else:
        opacity = tile.get("opacity")
        if not isinstance(opacity, (int, float)) or not 0 < opacity <= TILE_OPACITY_MAX:
            fail(f"{theme}.tile.opacity: 0보다 크고 {TILE_OPACITY_MAX} 이하여야 한다 ({opacity!r})")
        size = None
        for mode in ("day", "night"):
            img = Image.open(folder / tile[mode]).convert("RGBA")
            if img.width != img.height or img.width not in TILE_SIZES:
                fail(f"{theme}.tile.{mode}: {TILE_SIZES} 정사각형이어야 한다 ({img.size})")
            if size is not None and img.width != size:
                fail(f"{theme}.tile: 낮·밤 크기가 다르다")
            size = img.width
            gap = seamless_gap(img)
            if gap > 0.08:
                fail(f"{theme}.tile.{mode}: 가장자리가 이어지지 않는다 (차이 {gap:.2f})")
            write_scaled(img, out_dir / f"tile-{mode}.png", 1)
        result["tile"] = {"day": "tile-day.png", "night": "tile-night.png", "opacity": round(float(opacity), 3), "size": size}

    ornament = spec.get("ornament")
    if ornament is None:
        result["ornament"] = None
    else:
        img = Image.open(folder / ornament).convert("RGBA")
        k = cell_size(img)
        if k > 1:
            img = img.resize((img.width // k, img.height // k), Image.NEAREST)
            print(f"  {theme}.ornament: {k}배로 키운 그림 → {img.width}×{img.height}칸")
        if img.width > ORNAMENT_MAX[0] or img.height > ORNAMENT_MAX[1]:
            fail(f"{theme}.ornament: {ORNAMENT_MAX} 칸 이하여야 한다 ({img.size})")
        bbox = img.getbbox()
        if bbox is None:
            fail(f"{theme}.ornament: 비어 있다")
        write_scaled(img, out_dir / "ornament.png", ORNAMENT_PT_PER_CELL)
        result["ornament"] = {
            "file": "ornament.png",
            "width": img.width * ORNAMENT_PT_PER_CELL,
            "height": img.height * ORNAMENT_PT_PER_CELL,
        }

    band = spec.get("band")
    if not isinstance(band, dict):
        fail(f"{theme}.band: 없다")
    result["band"] = {}
    for place in ("outdoor", "indoor"):
        value = band.get(place)
        if not isinstance(value, (int, float)) or not 0 <= value <= 1:
            fail(f"{theme}.band.{place}: 0–1이어야 한다 ({value!r})")
        result["band"][place] = round(float(value), 3)

    (out_dir / "surface.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    print(f"{theme}: 옮김 → {out_dir.relative_to(REPO)}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("src", type=Path)
    parser.add_argument("--themes", default=",".join(THEMES))
    args = parser.parse_args()
    for theme in args.themes.split(","):
        if theme not in THEMES:
            fail(f"모르는 테마 {theme}")
        prepare(args.src, theme)


if __name__ == "__main__":
    main()
