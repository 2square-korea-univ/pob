#!/usr/bin/env python3
"""
내 캐릭터 꾸러미 — 서버가 셀카 캐릭터를 자르고, 고르기(머리·옷 색)로 윤슬 색을 바꿀 때 쓰는 그림 (docs/GAME_SYSTEM.md 24절).

    python3 scripts/avatar/make_kit.py

입력: assets/themes/normal/hero/<모습>@2x.png (노말 윤슬 여섯 모습, 640×640)
      assets/themes/normal/hero-coat/<모습>@2x.png (첫 레벨업 선물 겨울 코트를 입은 윤슬)
결과: server/avatar-kit/
  - normal/<모습>.png       노말 윤슬 그대로 (운영 컨테이너에는 assets가 없어서 같이 싣는다)
  - normal/<모습>.mask.png  칸 지도 (회색조, 0 = 그대로, 1 = 머리, 2 = 겉옷)
  - normal/coat-<모습>.png, coat-<모습>.mask.png  코트 차림 윤슬과 그 칸 지도 — 고르기 캐릭터의 코트 모습,
                            셀카 캐릭터에 코트를 입힐 때 보내는 코트 견본
  - style-sheet.png         이미지 생성에 같이 보내는 화풍 시트 (1536×1024, 여섯 모습 3×2, 자홍 바탕)
  - kit.json                모습마다 윤슬이 선 자리 (몸 높이·발 줄·발 가운데) — 셀카 캐릭터를 같은 자리에 세운다

칸 나누기 (낱말 대신 색과 자리로):
- 머리: 갈색 계열 덩어리 중 목도리 가운데보다 위(누운 모습은 목도리보다 왼쪽), 모자 가운데보다 아래에 있는 것.
  바깥(투명)에서 8점 안에 닿지 않는 작은 덩어리(얼굴 안의 눈·입)와 가늘고 긴 덩어리(모자·베개 테두리 그늘)는 빼고,
  작은 덩어리는 큰 머리 덩어리 곁에 있을 때만 넣는다(손·지팡이 그늘이 빠진다).
  바지·가방끈·지팡이는 목도리 아래라 빠진다.
- 겉옷: 파랑 (누운 모습의 담요도 파랑이라 같이 바뀐다 — 겉옷과 같은 색 담요로 읽힌다).
외곽선(아주 어두운 갈색)은 어느 칸에도 넣지 않는다 — 어떤 색이든 같은 외곽선이 어울린다.
코트 차림: 코트도 갈색이라 올린 소매가 머리로 잡힌다 — 머리는 노말 윤슬 머리 칸에서 12점 안에 있는 것만 둔다
(코트 그림은 같은 자리에 다시 그린 것이라 머리 자리가 같다).

필요한 것: Python 3, Pillow. 과금 없음. 그림이 바뀌면 다시 돌리고 결과를 확인한다(--preview로 칸을 칠한 그림).
"""
from __future__ import annotations

import argparse
import colorsys
import json
import shutil
from collections import deque
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
HERO = ROOT / 'assets/themes/normal/hero'
COAT = ROOT / 'assets/themes/normal/hero-coat'
OUT = ROOT / 'server/avatar-kit'
MOODS = ['lively', 'full', 'recover', 'rest', 'stiff', 'tired']  # 시트 차례: 위 왼쪽부터
NONE, HAIR, OUTFIT = 0, 1, 2


def hsv(p):
    h, s, v = colorsys.rgb_to_hsv(p[0] / 255, p[1] / 255, p[2] / 255)
    return h * 360, s, v


def classify(p) -> str | None:
    if p[3] < 128:
        return None
    h, s, v = hsv(p)
    if (h <= 18 or h >= 345) and s > 0.45 and v > 0.78:
        return 'hat'
    if (h <= 30 or h >= 345) and 0.3 <= s <= 0.8 and 0.2 <= v <= 0.78:
        return 'brown'
    if 15 <= h <= 45 and 0.15 <= s < 0.5 and v > 0.85:
        return 'skin'
    if 70 <= h <= 160 and s > 0.3:
        return 'green'
    if 190 <= h <= 235 and s >= 0.25 and v >= 0.35:
        return 'blue'
    return 'other'


def components(cls, W, H, want):
    seen = [[False] * W for _ in range(H)]
    comps = []
    for y in range(H):
        for x in range(W):
            if cls[y][x] != want or seen[y][x]:
                continue
            q = deque([(x, y)])
            seen[y][x] = True
            pts = []
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < W and 0 <= ny < H and not seen[ny][nx] and cls[ny][nx] == want:
                            seen[ny][nx] = True
                            q.append((nx, ny))
            comps.append(pts)
    return comps


def near_outside(cls, W, H, reach):
    """투명한 점에서 reach 점 안에 있는 자리"""
    dist = [[-1] * W for _ in range(H)]
    q = deque()
    for y in range(H):
        for x in range(W):
            if cls[y][x] is None:
                dist[y][x] = 0
                q.append((x, y))
    while q:
        x, y = q.popleft()
        if dist[y][x] >= reach:
            continue
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and dist[ny][nx] < 0:
                dist[ny][nx] = dist[y][x] + 1
                q.append((nx, ny))
    return [[d >= 0 for d in row] for row in dist]


def centroid(points):
    return sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points)


def build_mask(mood: str, im: Image.Image):
    W, H = im.size
    px = im.load()
    cls = [[classify(px[x, y]) for x in range(W)] for y in range(H)]
    gx, gy = centroid([(x, y) for y in range(H) for x in range(W) if cls[y][x] == 'green'])
    _, hat_y = centroid([(x, y) for y in range(H) for x in range(W) if cls[y][x] == 'hat'])
    edge = near_outside(cls, W, H, 8)
    mask = Image.new('L', (W, H), NONE)
    m = mask.load()
    big, small = [], []
    for pts in components(cls, W, H, 'brown'):
        if len(pts) < 40:
            continue
        if len(pts) < 700 and not any(edge[y][x] for x, y in pts):
            continue  # 얼굴 안 (눈·입)
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        w, h = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
        if h < 25 and w > 3 * h:
            continue  # 모자·베개 테두리 그늘
        cx, cy = centroid(pts)
        is_head = (cx < gx if mood == 'rest' else cy < gy) and cy > hat_y
        if is_head:
            (big if len(pts) >= 300 else small).append(pts)
    hair = {p for pts in big for p in pts}
    near_hair = set()
    for x, y in hair:
        for dx in range(-6, 7, 2):
            for dy in range(-6, 7, 2):
                near_hair.add((x + dx, y + dy))
    for pts in small:
        if any(p in near_hair for p in pts):  # 머리 덩어리 곁의 작은 가닥만 (손·지팡이 그늘은 빠진다)
            hair.update(pts)
    for x, y in hair:
        m[x, y] = HAIR
    for y in range(H):
        for x in range(W):
            if cls[y][x] == 'blue':
                m[x, y] = OUTFIT
    return mask


def coat_mask(mood: str, im: Image.Image, base: Image.Image):
    """코트 차림 칸 지도 — 머리는 노말 윤슬 머리 칸 곁(12점)만 (코트 소매가 머리로 잡히지 않게)"""
    mask = build_mask(mood, im)
    near = base.point(lambda v: 255 if v == HAIR else 0).filter(ImageFilter.MaxFilter(25)).load()
    m = mask.load()
    W, H = im.size
    for y in range(H):
        for x in range(W):
            if m[x, y] == HAIR and not near[x, y]:
                m[x, y] = NONE
    return mask


def placement(im: Image.Image):
    """몸 상자와 발 가운데 (발 줄 위 8% 줄의 보이는 점 가운데)"""
    W, H = im.size
    a = im.getchannel('A').load()
    xs, ys = [], []
    for y in range(H):
        for x in range(W):
            if a[x, y] >= 128:
                xs.append(x)
                ys.append(y)
    top, bottom, left, right = min(ys), max(ys), min(xs), max(xs)
    band = max(4, round((bottom - top) * 0.08))
    feet = [x for x, y in zip(xs, ys) if y > bottom - band]
    return {
        'top': top,
        'bottom': bottom,
        'left': left,
        'right': right,
        'footX': round(sum(feet) / len(feet), 1),
    }


def region_base(im: Image.Image, mask: Image.Image, label: int):
    """칸의 바탕색 — 가장 많은 색 (HSV)"""
    px = im.load()
    mk = mask.load()
    counts: dict[tuple[int, int, int], int] = {}
    W, H = im.size
    for y in range(H):
        for x in range(W):
            if mk[x, y] == label:
                c = px[x, y][:3]
                counts[c] = counts.get(c, 0) + 1
    top = max(counts.items(), key=lambda kv: kv[1])[0]
    h, s, v = hsv(top + (255,))
    return {'rgb': '#%02x%02x%02x' % top, 'h': round(h, 1), 's': round(s, 3), 'v': round(v, 3)}


def style_sheet(images: dict[str, Image.Image]) -> Image.Image:
    sheet = Image.new('RGBA', (1536, 1024), (255, 0, 255, 255))
    for i, mood in enumerate(MOODS):
        im = images[mood]
        fig = im.crop(im.getbbox())
        fig = fig.resize((round(fig.width * 0.8), round(fig.height * 0.8)), Image.NEAREST)
        if fig.width > 480:
            k = 480 / fig.width
            fig = fig.resize((480, round(fig.height * k)), Image.NEAREST)
        cx = (i % 3) * 512 + 256
        by = (i // 3) * 512 + 512 - 28
        sheet.alpha_composite(fig, (cx - fig.width // 2, by - fig.height))
    return sheet.convert('RGB')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--preview', help='칸을 칠한 확인 그림을 여기 쓴다')
    args = parser.parse_args()
    (OUT / 'normal').mkdir(parents=True, exist_ok=True)
    images = {m: Image.open(HERO / f'{m}@2x.png').convert('RGBA') for m in MOODS}
    kit = {'size': 640, 'grid': 3, 'moods': {}, 'base': {}}
    masks = {}
    for mood in MOODS:
        im = images[mood]
        mask = build_mask(mood, im)
        masks[mood] = mask
        shutil.copyfile(HERO / f'{mood}@2x.png', OUT / 'normal' / f'{mood}.png')
        mask.save(OUT / 'normal' / f'{mood}.mask.png', optimize=True)
        kit['moods'][mood] = placement(im)
        coat = Image.open(COAT / f'{mood}@2x.png').convert('RGBA')
        shutil.copyfile(COAT / f'{mood}@2x.png', OUT / 'normal' / f'coat-{mood}.png')
        coat_mask(mood, coat, mask).save(OUT / 'normal' / f'coat-{mood}.mask.png', optimize=True)
    kit['base'] = {
        'hair': region_base(images['lively'], masks['lively'], HAIR),
        'outfit': region_base(images['lively'], masks['lively'], OUTFIT),
    }
    style_sheet(images).save(OUT / 'style-sheet.png', optimize=True)
    (OUT / 'kit.json').write_text(json.dumps(kit, ensure_ascii=False, indent=2) + '\n')
    if args.preview:
        sheet = Image.new('RGB', (640 * 3, 640 * 2), (255, 255, 255))
        for i, mood in enumerate(MOODS):
            im = images[mood]
            vis = Image.new('RGB', im.size, (255, 255, 255))
            v = vis.load()
            px = im.load()
            mk = masks[mood].load()
            for y in range(im.height):
                for x in range(im.width):
                    if px[x, y][3] < 128:
                        continue
                    g = sum(px[x, y][:3]) // 3
                    v[x, y] = {HAIR: (230, 40, 40), OUTFIT: (40, 80, 230)}.get(mk[x, y], (g, g, g))
            sheet.paste(vis, ((i % 3) * 640, (i // 3) * 640))
        sheet.save(args.preview)
    print(json.dumps(kit['base'], ensure_ascii=False))


if __name__ == '__main__':
    main()
