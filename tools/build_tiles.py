# 길 카드 그림을 굽는다 — 열린 변 조합(1~15)마다 통하는 굴과 무너진 굴 한 장씩, public/art/tiles.webp 한 판에.
#   가로 16칸(열린 변 비트: 1=위 2=오른쪽 4=아래 8=왼쪽, 0번 칸은 비움), 세로 2칸(위=통함, 아래=막힘)
# 굴 둘레는 잡음으로 울퉁불퉁하되 변에서는 폭이 늘 같다 — 그래야 옆 칸과 이어진다.
# 바깥은 투명하다. 바위는 판 전체에 한 장으로 깔려 있고 굴만 그 위에 파인다.
# 사용: python3 tools/build_tiles.py
import os, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N, SS = 160, 3
M = N * SS
W = .200                                   # 굴 반폭 (칸 = 1)
DIRS = [(0, -1), (1, 0), (0, 1), (-1, 0)]
g = (np.arange(M) + .5) / M - .5
X, Y = np.meshgrid(g, g)
EDGE = np.clip((.5 - np.maximum(abs(X), abs(Y))) / .16, 0, 1)      # 변에서 0, 안쪽에서 1
EDGE = EDGE * EDGE * (3 - 2 * EDGE)

def noise(seed, scale):
    r = np.random.default_rng(seed).standard_normal((M, M))
    n = gaussian_filter(r, scale * M, mode='wrap'); return n / abs(n).max()

dirt = np.asarray(Image.open(f'{ROOT}/art/raw/tex_dirt.png').convert('RGB').resize((M, M), Image.LANCZOS)).astype(float)
MEAN = dirt.mean(axis=(0, 1))

def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)

def seg(ax, ay, bx, by):
    px, py, dx, dy = X - ax, Y - ay, bx - ax, by - ay
    t = np.clip((px * dx + py * dy) / (dx * dx + dy * dy), 0, 1)
    return np.hypot(px - t * dx, py - t * dy)

def field(mask, dead):
    d = np.full((M, M), 9.)
    for i, (dx, dy) in enumerate(DIRS):
        if mask >> i & 1:
            s = .36 if dead else 0
            d = smin(d, seg(dx * s, dy * s, dx * .62, dy * .62), .0001 if dead else .10)
    return d - W

def stone(dr, x, y, r, rnd, dark=1.0):
    k = rnd.randint(6, 8); a0 = rnd.random() * 6.28
    sq = rnd.uniform(.72, 1)
    pts = [(math.cos(a0 + j * 6.283 / k) * r * rnd.uniform(.82, 1.1), math.sin(a0 + j * 6.283 / k) * r * sq * rnd.uniform(.82, 1.1)) for j in range(k)]
    v = rnd.uniform(.78, 1.12) * dark; warm = rnd.uniform(-8, 14)
    base = (112 + warm, 92 + warm * .5, 74)
    c = lambda m: tuple(int(max(0, min(255, b * v * m))) for b in base) + (255,)
    P = lambda ox, oy, s: [((x + px * s + ox + .5) * M, (y + py * s + oy + .5) * M) for px, py in pts]
    dr.polygon(P(r * .10, r * .16, 1.16), fill=(14, 9, 7, 235))
    dr.polygon(P(0, 0, 1), fill=c(.62))
    dr.polygon(P(-r * .06, -r * .10, .84), fill=c(1.0))
    dr.polygon(P(-r * .16, -r * .22, .50), fill=c(1.28))

def tile(mask, dead):
    rnd = random.Random(mask * 2 + dead + 7)
    f = field(mask, dead) + noise(mask + 50 * dead, .035) * .032 * EDGE
    floor = np.clip(-f / .006 + .5, 0, 1)
    rgb = MEAN + (dirt - MEAN) * (.35 + .65 * EDGE[..., None])
    # 벽 밑 그늘 + 왼쪽 위에서 오는 빛의 그림자
    ao = np.clip(-f / .10, 0, 1) ** .7
    sh = np.roll(np.roll(np.pad(f, 0), int(.035 * M), 0), int(.02 * M), 1)
    sh = np.where(np.minimum(X, Y) > -.46, sh, f)
    shade = (.42 + .58 * ao) * (1 - .30 * gaussian_filter(np.clip(sh / .012 + .5, 0, 1), .012 * M) * EDGE)
    rgb = rgb * shade[..., None] * np.array([.94, .90, .84])
    img = np.zeros((M, M, 4))
    # 굴 둘레 — 파인 자리의 어두운 테
    rim = np.clip((.066 - f) / .022, 0, 1)
    img[..., :3] = np.array([22, 15, 11]); img[..., 3] = rim * 235
    a = floor[..., None]
    img[..., :3] = img[..., :3] * (1 - a) + rgb * a
    img[..., 3] = np.maximum(img[..., 3], floor * 255)
    im = Image.fromarray(img.clip(0, 255).astype('uint8'), 'RGBA')
    dr = ImageDraw.Draw(im, 'RGBA')
    # 바닥 잔돌
    for _ in range(26):
        x, y = rnd.uniform(-.47, .47), rnd.uniform(-.47, .47)
        if f[int((y + .5) * M), int((x + .5) * M)] < -.06: stone(dr, x, y, rnd.uniform(.006, .014), rnd, .95)
    # 벽을 두른 돌
    ys, xs = np.where(abs(f - .026) < .006)
    idx = list(range(len(xs))); rnd.shuffle(idx); put = []
    for i in idx:
        x, y = g[xs[i]], g[ys[i]]
        if max(abs(x), abs(y)) > .472: continue
        r = rnd.uniform(.032, .066)
        if any((x - a) ** 2 + (y - b) ** 2 < ((r + c) * .80) ** 2 for a, b, c in put): continue
        put.append((x, y, r))
    for x, y, r in sorted(put, key=lambda p: p[1]): stone(dr, x, y, r, rnd)
    if dead:
        # 가운데가 무너졌다 — 부러진 갱목과 큰 돌
        for ang in (rnd.uniform(.4, .9), rnd.uniform(2.1, 2.7)):
            c, s = math.cos(ang), math.sin(ang); L, T = .25, .034
            q = lambda o, w: [((a * c * L - b * s * w + o + .5) * M, (a * s * L + b * c * w + o + .5) * M) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            dr.polygon(q(.012, T * 1.3), fill=(14, 9, 6, 220)); dr.polygon(q(0, T), fill=(84, 54, 32, 255)); dr.polygon(q(-.006, T * .5), fill=(128, 86, 50, 255))
        big = []
        for _ in range(400):
            a, d = rnd.random() * 6.283, rnd.random() ** .6 * .23
            r = rnd.uniform(.05, .115) * (1.1 - d)
            x, y = math.cos(a) * d, math.sin(a) * d
            if any((x - p) ** 2 + (y - q) ** 2 < ((r + s) * .72) ** 2 for p, q, s in big): continue
            big.append((x, y, r))
        for x, y, r in sorted(big, key=lambda p: p[1]): stone(dr, x, y, r, rnd, .92)
    return im.resize((N, N), Image.LANCZOS)

if __name__ == '__main__':
    at = Image.new('RGBA', (16 * N, 2 * N))
    for dead in (0, 1):
        for m in range(1, 16): at.paste(tile(m, dead), (m * N, dead * N))
    out = f'{ROOT}/public/art/tiles.webp'
    at.save(out, quality=84, method=6); print(at.size, os.path.getsize(out) // 1024, 'KB')
    # 바위 — 갈색으로 눌러 판 전체에 한 장
    from build_art import clean
    rk = np.asarray(clean('tex_rock')).astype(float) * np.array([1.45, 1.16, .94])
    Image.fromarray(rk.clip(0, 255).astype('uint8')).resize((768, 768), Image.LANCZOS).save(f'{ROOT}/public/art/rock_board.webp', quality=74)
    print(os.path.getsize(f'{ROOT}/public/art/rock_board.webp') // 1024, 'KB')
