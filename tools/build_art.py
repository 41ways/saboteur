# art/raw 의 제미나이 원본을 게임용 그림(public/art/*.webp)으로 만든다.
#  - 오른쪽 아래 반짝이 표시를 걷어 낸다. goals.png 의 빈 바탕 위에 찍힌 표시에서 투명도를 떠서 되돌린다
#  - 그림 둘레에 종이 여백이 그려진 것은 잘라 낸다
#  - 소품은 바탕색을 투명하게 뺀다
# 사용: python3 tools/build_art.py
import os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, OUT = os.path.join(ROOT, 'art/raw'), os.path.join(ROOT, 'public/art')
os.makedirs(OUT, exist_ok=True)
R = 44          # 표시 반지름(넉넉히). 가운데는 오른쪽 아래에서 (120, 120)

def raw(n): return np.asarray(Image.open(f'{RAW}/{n}.png').convert('RGB')).astype(float)

def mark_alpha():
    a = raw('goals'); h, w = a.shape[:2]
    p = a[h-120-R:h-120+R, w-120-R:w-120+R]
    bg = np.median(p.reshape(-1, 3), axis=0)
    al = ((p - bg) / (255 - bg)).mean(axis=2)
    al[al < .03] = 0
    return np.clip(al, 0, .95)[..., None]

MARK = mark_alpha()

def clean(n):
    a = raw(n); h, w = a.shape[:2]
    s = (slice(h-120-R, h-120+R), slice(w-120-R, w-120+R))
    a[s] = np.clip((a[s] - 255 * MARK) / (1 - MARK), 0, 255)
    return Image.fromarray(a.round().astype('uint8'))

def save(im, n, q=82):
    im.save(f'{OUT}/{n}.webp', quality=q, method=6)
    print(n, im.size, os.path.getsize(f'{OUT}/{n}.webp') // 1024, 'KB')

def main():
    # 장면
    t = clean('title').crop((36, 28, 1340, 734))
    save(t, 'title')
    for n in ('win_dig', 'win_sab'):
        save(clean(n).resize((1032, 576), Image.LANCZOS), n)
    save(clean('role_dig').crop((280, 220, 890, 830)).resize((480, 480), Image.LANCZOS), 'role_dig')
    save(clean('role_sab').crop((290, 180, 730, 620)).resize((480, 480), Image.LANCZOS), 'role_sab')

    for n in ('camp', 'finale', 'win_none'):
        save(clean(n).resize((1376, 768), Image.LANCZOS) if n != 'win_none' else clean(n).resize((1032, 576), Image.LANCZOS), n, 78)
    # 역할 카드 — 난쟁이 일곱, 사보타주 다섯 (0번은 혼자 뽑은 큰 그림). 카드 창이 4:4.7 이라 거기 맞춰 자른다
    for role, sheet, cells in (
        ('dig', 'diggers', [(20, 25, .5), (440, 25, .5), (861, 25, .60), (20, 441, .55), (440, 441, .5), (861, 441, .5)]),
        ('sab', 'sabs', [(44, 44, .48), (542, 44, .5), (44, 541, .45), (542, 541, .5)])):
        im = clean(sheet); S = 383 if role == 'dig' else 436
        for i, (x, y, cx) in enumerate(cells):
            h = S * .92; w = h * 4 / 4.7; l = min(max(x + S * cx - w / 2, x + 8), x + S - w - 8)
            save(im.crop((round(l), round(y + S * .035), round(l + w), round(y + S * .035 + h))).resize((320, 376), Image.LANCZOS), f'role_{role}_{i + 1}')

    # 얼굴 — 다섯 칸 두 줄, game.js 의 FACES 순서 그대로
    f = clean('faces'); at = Image.new('RGB', (5 * 128, 2 * 128))
    for i in range(10):
        x, y = 70 + (i % 5) * 254.8, (86, 421)[i // 5]
        at.paste(f.crop((round(x) + 24, y + 16, round(x) + 188, y + 180)).resize((128, 128), Image.LANCZOS), ((i % 5) * 128, (i // 5) * 128))
    save(at, 'faces', 86)

    def sprite(sheet, cols, rows, i, name, glow=False, cut=None):
        w, h = sheet.size; cw = w / cols
        top, bot = (0, cut or h // 2) if i < cols else (cut or h // 2, h)
        a = np.asarray(sheet.crop((round(i % cols * cw), top, round((i % cols + 1) * cw), bot))).astype(float)
        bg = np.median(a.reshape(-1, 3), axis=0)
        d = np.abs(a - bg).sum(axis=2)
        lo, hi = (24, 110) if glow else (24, 60)
        al = np.clip((d - lo) / (hi - lo), 0, 1)
        # 안쪽의 어두운 데가 뚫리지 않게, 바깥에서 닿는 바탕만 뺀다
        solid = d > 40
        from collections import deque
        out = np.zeros(solid.shape, bool); H, W = solid.shape; q = deque()
        for x in range(W): q += [(0, x), (H-1, x)]
        for y in range(H): q += [(y, 0), (y, W-1)]
        while q:
            y, x = q.popleft()
            if not (0 <= y < H and 0 <= x < W) or out[y, x] or d[y, x] > hi: continue
            out[y, x] = True
            q += [(y+1, x), (y-1, x), (y, x+1), (y, x-1)]
        al = np.where(out, al, 1)
        im = np.dstack([a, al * 255]).round().clip(0, 255).astype('uint8')
        ys, xs = np.where(al > .25)
        im = Image.fromarray(im).crop((xs.min() - 4, ys.min() - 4, xs.max() + 5, ys.max() + 5))
        s = max(im.size); sq = Image.new('RGBA', (s, s)); sq.paste(im, ((s - im.width) // 2, (s - im.height) // 2))
        save(sq.resize((176, 176), Image.LANCZOS), name, 86)

    t = clean('tools')
    for i, n in enumerate(['pick', 'lamp', 'cart', 'map', 'pick_x', 'lamp_x', 'cart_x', 'rock']):
        sprite(t, 4, 2, i, n, n == 'lamp')
    ng = clean('nuggets')
    for i, n in enumerate(['nug1', 'nug2', 'nug3', 'pouch']): sprite(ng, 2, 2, i, n)
    g = clean('goals')
    for i, n in enumerate(['gold', 'coal', 'ladder', 'seal']):
        sprite(g, 2, 2, i, n, n == 'gold', cut=340)   # 윗줄이 짧다


if __name__ == '__main__':
    main()
