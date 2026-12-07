#!/usr/bin/env python3
"""
장면 준비 — 그림 워커가 넘긴 깨끗한 원본을 앱 그림으로 옮긴다 (docs/GAME_SYSTEM.md 17절).

    python3 scripts/scenes/prepare_scenes.py <원본 폴더> [--themes normal,hunter,murim]

원본 폴더 모양: <원본 폴더>/<테마>/{outdoor,indoor}-{day,night}.png + scene.json
결과: assets/themes/<테마>/scenes/{outdoor,indoor}-{day,night}@2x.webp, @3x.webp, scene.json

하는 일 (세 테마에 똑같이):
1. 원본을 3:4로 맞춘다 (1170×1560이 아니면 가운데를 잘라 맞추고 알린다).
2. 격자 맞추기: 390×520칸(1칸 = 1pt)으로 줄였다가 최근접으로 키운다.
   칸마다 아홉 점의 가운데값에 가장 가까운 실제 점 하나를 고른다 — 평균을 내면 경계가 뭉개지고
   없던 색이 생겨서, 픽셀 그림답게 원래 있던 색만 남긴다.
3. @3x(1170×1560, 칸 = 3px)와 @2x(780×1040, 칸 = 2px)를 WebP(품질 80)로 쓴다.
4. scene.json을 검사해 옮긴다. 전리품 배율은 0.5나 1로 맞춘다 (64칸 그림이 32pt·64pt에서만 고르게 남는다,
   0.75보다 작으면 0.5). 그리고 밤 그림 맨 아래 색(아래 2% 평균)을 fadeNight로 더한다 —
   밤 장면 아래 흐림이 밝은 낮 색으로 가면 회색 띠가 생겨서, 앱이 밤에는 이 색을 거쳐 흐린다.

격자를 1pt로 정한 이유: 윤슬 점은 1.5pt(하루강호는 640 그림에서 정확히 3px, 노말·상태창은 3px 안팎)이고,
생성 장면의 점은 390pt 폭에서 1pt 안팎이다. 1pt는 @2x·@3x 모두 정수(2px·3px)라 칸이 고르게 남고,
장면의 결을 지키면서 흔들리는 격자만 반듯하게 편다. 2pt로 줄이면 모자이크처럼 뭉개지고,
1.5pt는 @3x에서 4.5px라 칸이 고르지 않다. 장면이 윤슬보다 조금 고와서 윤슬이 앞에 선 것처럼 읽힌다.

필요한 것: Python 3, Pillow (WebP 지원). 과금 없음.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from PIL import Image, features

REPO = Path(__file__).resolve().parents[2]
ASSETS = REPO / "assets" / "themes"

PLACES = ("outdoor", "indoor")
LIGHTS = ("day", "night")
THEMES = ("normal", "hunter", "murim")

# 격자: 390×520칸, 1칸 = 1pt
GRID_W, GRID_H = 390, 520
SOURCE_SIZE = (1170, 1560)
SCALES = {"@2x": 2, "@3x": 3}
WEBP_QUALITY = 80
PROP_COUNT = 3
PROP_SCALES = (0.5, 1.0)
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def fit_aspect(img: Image.Image, name: str) -> Image.Image:
    """3:4가 아니면 가운데를 잘라 3:4로. 크기만 다르면 그대로 (격자 맞추기가 줄인다)"""
    if img.size == SOURCE_SIZE:
        return img
    w, h = img.size
    target_h = round(w * 4 / 3)
    if target_h <= h:
        top = (h - target_h) // 2
        box = (0, top, w, top + target_h)
    else:
        target_w = round(h * 3 / 4)
        left = (w - target_w) // 2
        box = (left, 0, left + target_w, h)
    print(f"  ! {name}: {w}×{h} → 가운데 {box[2] - box[0]}×{box[3] - box[1]}로 잘라 맞춤", file=sys.stderr)
    return img.crop(box)


def snap_grid(img: Image.Image) -> Image.Image:
    """GRID_W×GRID_H로 줄인다. 칸마다 가운데값에 가장 가까운 실제 점 하나"""
    w, h = img.size
    if (w, h) != (GRID_W * 3, GRID_H * 3):
        img = img.resize((GRID_W * 3, GRID_H * 3), Image.Resampling.LANCZOS)
    px = img.load()
    small = Image.new("RGB", (GRID_W, GRID_H))
    out = small.load()
    for cy in range(GRID_H):
        for cx in range(GRID_W):
            cell = [px[cx * 3 + i, cy * 3 + j] for j in range(3) for i in range(3)]
            mid = [sorted(c[k] for c in cell)[4] for k in range(3)]
            out[cx, cy] = min(cell, key=lambda c: (c[0] - mid[0]) ** 2 + (c[1] - mid[1]) ** 2 + (c[2] - mid[2]) ** 2)
    return small


def bottom_color(img: Image.Image) -> str:
    """그림 아래 2% 줄의 평균 색"""
    w, h = img.size
    strip = img.crop((0, h - max(1, h // 50), w, h)).resize((1, 1), Image.Resampling.BOX)
    r, g, b = strip.getpixel((0, 0))[:3]
    return f"#{r:02x}{g:02x}{b:02x}"


def snap_scale(scale: float, where: str) -> float:
    """전리품 배율 → 0.5 또는 1"""
    snapped = 0.5 if scale < 0.75 else 1.0
    if snapped != scale:
        print(f"  · {where}: 전리품 배율 {scale} → {snapped}", file=sys.stderr)
    return snapped


def check_scene_info(info: object, where: str) -> dict:
    """scene.json 약속: 장소 둘, 장소마다 name·props 3개(0–1)·fade(#rrggbb)"""
    if not isinstance(info, dict):
        raise SystemExit(f"{where}: 객체가 아니에요")
    clean: dict = {}
    for place in PLACES:
        spot = info.get(place)
        if not isinstance(spot, dict):
            raise SystemExit(f"{where}: {place}가 없어요")
        name, props, fade = spot.get("name"), spot.get("props"), spot.get("fade")
        if not isinstance(name, str) or not name.strip():
            raise SystemExit(f"{where}: {place}.name이 비었어요")
        if not isinstance(fade, str) or not HEX.match(fade):
            raise SystemExit(f"{where}: {place}.fade는 #rrggbb여야 해요")
        if not isinstance(props, list) or len(props) != PROP_COUNT:
            raise SystemExit(f"{where}: {place}.props는 {PROP_COUNT}개여야 해요")
        for i, prop in enumerate(props):
            for key in ("x", "y", "scale"):
                value = prop.get(key) if isinstance(prop, dict) else None
                if not isinstance(value, (int, float)):
                    raise SystemExit(f"{where}: {place}.props[{i}].{key}가 숫자가 아니에요")
            if not (0 <= prop["x"] <= 1 and 0 <= prop["y"] <= 1 and 0 < prop["scale"] <= 2):
                raise SystemExit(f"{where}: {place}.props[{i}]가 범위를 벗어났어요 (x·y 0–1, scale 0–2)")
        clean[place] = {
            "name": name.strip(),
            "props": [{"x": p["x"], "y": p["y"], "scale": snap_scale(p["scale"], f"{where} {place}")} for p in props],
            "fade": fade.lower(),
        }
    return clean


def dump_scene_info(info: dict) -> str:
    """사람이 읽기 좋게: 전리품 자리는 한 줄에 하나"""
    text = json.dumps(info, ensure_ascii=False, indent=2)
    return re.sub(r"\{\s+(\"x\": [^,]+),\s+(\"y\": [^,]+),\s+(\"scale\": [^\s]+)\s+\}", r"{ \1, \2, \3 }", text) + "\n"


def prepare_theme(src_root: Path, theme: str, out_root: Path) -> int:
    src = src_root / theme
    out = out_root / theme / "scenes"
    out.mkdir(parents=True, exist_ok=True)
    print(f"{theme}:")
    info = check_scene_info(json.loads((src / "scene.json").read_text(encoding="utf-8")), f"{theme}/scene.json")
    total = 0
    for place in PLACES:
        for light in LIGHTS:
            name = f"{place}-{light}"
            path = src / f"{name}.png"
            if not path.exists():
                raise SystemExit(f"{theme}/{name}.png가 없어요")
            grid = snap_grid(fit_aspect(Image.open(path).convert("RGB"), f"{theme}/{name}"))
            if light == "night":
                info[place]["fadeNight"] = bottom_color(grid)
            for suffix, scale in SCALES.items():
                target = out / f"{name}{suffix}.webp"
                grid.resize((GRID_W * scale, GRID_H * scale), Image.Resampling.NEAREST).save(
                    target, "WEBP", quality=WEBP_QUALITY, method=6
                )
                size = target.stat().st_size
                total += size
                print(f"  {target.relative_to(REPO)}  {size // 1024}KB")
    (out / "scene.json").write_text(dump_scene_info(info), encoding="utf-8")
    print(f"  합계 {total / 1024:.0f}KB")
    return total


def main() -> None:
    parser = argparse.ArgumentParser(description="장면 원본 → 격자 맞춘 WebP @2x·@3x")
    parser.add_argument("source", type=Path, help="<테마>/{outdoor,indoor}-{day,night}.png와 scene.json이 있는 폴더")
    parser.add_argument("--themes", default=",".join(THEMES), help="쉼표로 (기본: 세 테마)")
    parser.add_argument("--out", type=Path, default=ASSETS, help="결과 폴더 (기본: assets/themes)")
    args = parser.parse_args()
    if not features.check("webp"):
        raise SystemExit("Pillow가 WebP를 쓰지 못해요 (libwebp 필요)")
    total = sum(prepare_theme(args.source, theme.strip(), args.out) for theme in args.themes.split(",") if theme.strip())
    print(f"모두 {total / 1024 / 1024:.2f}MB")


if __name__ == "__main__":
    main()
