# 화면 살림(나무 틀 · 명패 · 카드 앞뒤 · 로고 · 갱도 배경 · 글꼴)을 굽는다 → public/art, public/fonts
# 사용: python3 tools/build_ui.py   (build_art.py 를 먼저 — lamp · seal 을 쓴다)
import os, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates
from build_art import clean, ROOT, OUT

def noise(h, w, sy, sx, seed):
    n = gaussian_filter(np.random.default_rng(seed).standard_normal((h, w)), (sy, sx), mode='wrap')
    return n / (abs(n).max() + 1e-9)

def wood(w, h, seed=0, base=(92, 60, 36), vertical=False):
    """나뭇결 한 장 — 옹이를 피해 휘는 결"""
    if vertical:
        return np.transpose(wood(h, w, seed, base), (1, 0, 2))
    y, x = np.mgrid[0:h, 0:w].astype(float)
    warp = noise(h, w, 14, 60, seed) * 11
    ring = np.sin((y + warp) * .42 + noise(h, w, 8, 90, seed + 1) * 5)
    v = 1 + .13 * ring + .16 * noise(h, w, 1, 26, seed + 2) + .14 * noise(h, w, 20, 120, seed + 3)
    return np.clip(np.array(base)[None, None] * v[..., None], 0, 255)

def bevel(a, e=3, hi=1.35, lo=.5):
    h, w = a.shape[:2]; a = a.copy()
    for i in range(e):
        k = 1 - i / e
        a[i, :] *= 1 + (hi - 1) * k; a[h-1-i, :] *= 1 - (1 - lo) * k
        a[:, i] *= 1 + (hi - 1) * k * .5; a[:, w-1-i] *= 1 - (1 - lo) * k * .6
    return np.clip(a, 0, 255)

def rgba(a, alpha=255):
    return Image.fromarray(np.dstack([a, np.full(a.shape[:2], alpha)]).clip(0, 255).astype('uint8'), 'RGBA')

def rivet(d, x, y, r=5):
    d.ellipse((x-r-1, y-r, x+r+1, y+r+2), fill=(10, 8, 7, 220))
    d.ellipse((x-r, y-r, x+r, y+r), fill=(70, 66, 62, 255))
    d.ellipse((x-r*.7, y-r*.8, x+r*.25, y+r*.1), fill=(150, 142, 132, 255))

def iron(w, h, seed):
    v = 1 + .22 * noise(h, w, 2, 2, seed) + .25 * noise(h, w, 12, 12, seed + 1)
    return bevel(np.array((62, 57, 54))[None, None] * v[..., None], 2, 1.6, .45)

def save(im, n, q=84):
    im.save(f'{OUT}/{n}.webp', quality=q, method=6); print(n, im.size, os.path.getsize(f'{OUT}/{n}.webp') // 1024, 'KB')

def frame():
    """아홉 조각 갱목 틀 — 360, 조각 48"""
    S, B = 360, 44
    im = Image.new('RGBA', (S, S))
    im.paste(rgba(bevel(wood(S, B, 3))), (0, 0)); im.paste(rgba(bevel(wood(S, B, 5))), (0, S - B))
    l = rgba(bevel(wood(B, S, 7, (84, 54, 32), True))); im.paste(l, (0, 0)); im.paste(rgba(bevel(wood(B, S, 9, (84, 54, 32), True))), (S - B, 0))
    d = ImageDraw.Draw(im, 'RGBA')
    for i in range(6):                                   # 안쪽으로 드리운 그늘
        d.rectangle((B+i-1, B+i-1, S-B-i, S-B-i), outline=(0, 0, 0, 190 - i * 30))
    C = 62
    for cx, cy in ((0, 0), (S - C, 0), (0, S - C), (S - C, S - C)):
        pl = rgba(iron(C, C, cx + cy))
        m = Image.new('L', (C, C), 0); md = ImageDraw.Draw(m)
        pts = [(0, 0), (C, 0), (C, 40), (40, 40), (40, C), (0, C)]
        pts = [(C - x if cx else x, C - y if cy else y) for x, y in pts]
        md.polygon(pts, fill=255)
        im.paste(Image.new('RGBA', (C, C), (0, 0, 0, 150)), (cx, cy), m.filter(ImageFilter.GaussianBlur(3)))
        im.paste(pl, (cx, cy), m)
        for x, y in ((12, 12), (50, 14), (14, 50)): rivet(d, cx + (C - x if cx else x), cy + (C - y if cy else y))
    save(im, 'frame', 88)

def planks():
    W, H = 480, 480; a = np.zeros((H, W, 3)); y = 0; i = 0
    for ph in (96, 88, 104, 92, 100):
        a[y:y+ph] = bevel(wood(W, ph, 40 + i * 5, [(58, 39, 26), (52, 35, 23), (63, 43, 28)][i % 3]), 2, 1.3, .35); y += ph; i += 1
    save(Image.fromarray((a * .86).clip(0, 255).astype('uint8')), 'planks', 76)

def sign(name, base, w=360, h=104):
    """쇠줄에 매단 나무 명패. 아홉 조각 — 양옆 40"""
    a = bevel(wood(w, h, 77, base), 4, 1.4, .42)
    m = Image.new('L', (w * 2, h * 2), 0); rnd = random.Random(4); pts = []
    for x in range(0, 41): pts.append((x * 2 * w / 40, rnd.uniform(2, 7)))
    for yy in range(1, 8): pts.append((w * 2 - rnd.uniform(0, 12), yy * 2 * h / 8))
    for x in range(40, -1, -1): pts.append((x * 2 * w / 40, 2 * h - rnd.uniform(2, 7)))
    for yy in range(7, 0, -1): pts.append((rnd.uniform(0, 12), yy * 2 * h / 8))
    ImageDraw.Draw(m).polygon(pts, fill=255)
    im = rgba(a); im.putalpha(m.resize((w, h), Image.LANCZOS)); d = ImageDraw.Draw(im, 'RGBA')
    for x in (18, w - 18):
        for y in (16, h - 16): rivet(d, x, y, 4)
    save(im, name, 86)

def card():
    W, H = 300, 420
    v = 1 + .05 * noise(H, W, 1, 1, 1) + .10 * noise(H, W, 30, 30, 2) + .05 * noise(H, W, 5, 5, 3)
    y, x = np.mgrid[0:H, 0:W]; e = np.minimum(np.minimum(x, W - 1 - x), np.minimum(y, H - 1 - y))
    v = v * (.62 + .38 * np.clip(e / 46, 0, 1) ** .6)
    im = rgba(np.array((232, 211, 170))[None, None] * v[..., None]); d = ImageDraw.Draw(im, 'RGBA')
    ink = (74, 46, 24, 235)
    d.rectangle((9, 9, W-10, H-10), outline=ink, width=3); d.rectangle((15, 15, W-16, H-16), outline=(74, 46, 24, 120), width=1)
    for cx, cy in ((9, 9), (W-10, 9), (9, H-10), (W-10, H-10)):      # 모서리 마름모
        d.polygon([(cx, cy-12), (cx+12, cy), (cx, cy+12), (cx-12, cy)], fill=(74, 46, 24, 255))
        d.polygon([(cx, cy-6), (cx+6, cy), (cx, cy+6), (cx-6, cy)], fill=(206, 150, 62, 255))
    save(round_(im, 16), 'card_front', 84)
    # 뒷면 — 검붉은 가죽에 곡괭이 문장
    v = 1 + .10 * noise(H, W, 1, 1, 11) + .16 * noise(H, W, 18, 18, 12)
    dia = ((np.floor((x + y) / 22) + np.floor((x - y) / 22)) % 2)
    v = v * (.92 + .13 * dia) * (.5 + .5 * np.clip(e / 70, 0, 1) ** .7)
    im = rgba(np.array((98, 38, 26))[None, None] * v[..., None]); d = ImageDraw.Draw(im, 'RGBA')
    for g, w, c in ((8, 5, (58, 36, 14)), (9, 3, (200, 148, 62)), (18, 1, (200, 148, 62))): d.rectangle((g, g, W-1-g, H-1-g), outline=c + (255,), width=w)
    for cx, cy in ((20, 20), (W-21, 20), (20, H-21), (W-21, H-21)):
        d.polygon([(cx, cy-16), (cx+16, cy), (cx, cy+16), (cx-16, cy)], fill=(58, 24, 14, 255), outline=(214, 164, 74, 255))
    seal = Image.open(f'{OUT}/seal.webp').convert('RGBA').resize((196, 196), Image.LANCZOS)
    sh = Image.new('RGBA', im.size); sh.paste((0, 0, 0, 190), (52, 118), seal.getchannel('A')); im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(7)))
    im.alpha_composite(seal, (52, 112)); save(round_(im, 16), 'card_back', 84)

def round_(im, r):
    m = Image.new('L', (im.width * 3, im.height * 3), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, m.width - 1, m.height - 1), r * 3, fill=255)
    im.putalpha(m.resize(im.size, Image.LANCZOS)); return im

def logo():
    """금덩이를 깎은 글자. 가운데로 금이 가서 어긋나 있다"""
    f = ImageFont.truetype(f'{ROOT}/raw/fonts/BlackHanSans.ttf', 330)
    W, H = 1300, 460; m = Image.new('L', (W, H), 0); d = ImageDraw.Draw(m); x = 40
    for ch, dy in zip('사보타주', (6, -8, 8, -4)):
        d.text((x, 30 + dy), ch, font=f, fill=255); x += f.getlength(ch) - 2
    a = np.asarray(m).astype(float) / 255
    rnd = random.Random(12)
    xs = [632]; ys = [0]
    while ys[-1] < H: ys.append(ys[-1] + rnd.uniform(22, 46)); xs.append(632 + rnd.uniform(-26, 26) - (ys[-1] - H / 2) * .14)
    cut = np.interp(np.arange(H), ys, xs); X = np.arange(W)[None, :] ; right = X > cut[:, None]
    gap = np.abs(X - cut[:, None]) > 2.6 + 1.2 * noise(H, W, 8, 8, 5)
    a = a * gap
    sh = np.roll(a * right, (8, 3), (0, 1)) ; a = np.maximum(a * ~right, sh)
    inside = a > .5
    dist = distance_transform_edt(inside); hgt = np.minimum(dist, 20) + noise(H, W, 5, 5, 6) * 3.4 + noise(H, W, 2, 2, 7) * 1.2
    gy, gx = np.gradient(gaussian_filter(hgt, 1.2)); nz = 1 / np.sqrt(gx**2 + gy**2 + .45)
    lit = np.clip((-gx * -.5 + -gy * -.75) * nz * -1 * -1, -1, 1)
    lit = (gx * .5 + gy * .8) * nz
    yy = np.linspace(0, 1, H)[:, None]
    top, mid, bot = np.array((255, 226, 138.)), np.array((232, 164, 58.)), np.array((140, 80, 22.))
    base = np.where(yy[..., None] < .5, top + (mid - top) * (yy[..., None] / .5), mid + (bot - mid) * ((yy[..., None] - .5) / .5))
    base = np.broadcast_to(base, (H, W, 3))
    col = base * (.86 + .72 * lit)[..., None] + np.clip(lit - .35, 0, 1)[..., None] * 160
    out = distance_transform_edt(~inside)
    im = np.zeros((H, W, 4)); ol = np.clip(13 - out, 0, 1)
    im[..., :3] = (30, 17, 8); im[..., 3] = ol * 255
    k = np.clip(distance_transform_edt(inside) , 0, 1)[..., None]
    im[..., :3] = im[..., :3] * (1 - k) + col * k
    res = Image.fromarray(im.clip(0, 255).astype('uint8'), 'RGBA')
    bb = res.getbbox(); pad = 26; cv = Image.new('RGBA', (bb[2] - bb[0] + pad * 2, bb[3] - bb[1] + pad * 2))
    s = Image.new('RGBA', cv.size); s.paste((0, 0, 0, 230), (pad, pad + 12), res.crop(bb).getchannel('A')); cv.alpha_composite(s.filter(ImageFilter.GaussianBlur(9)))
    cv.alpha_composite(res.crop(bb), (pad, pad)); save(cv.resize((760, round(cv.height * 760 / cv.width)), Image.LANCZOS), 'logo', 90)

def cave():
    W, H = 1600, 900
    rk = np.asarray(clean('tex_rock')).astype(float) * np.array([1.5, 1.2, .98])
    r2 = np.concatenate([rk, rk[:, ::-1]], 1); a = r2[:H, :W].copy()
    y, x = np.mgrid[0:H, 0:W].astype(float)
    L = np.full((H, W), .13)
    col = np.ones((H, W, 3))
    for lx, ly, p, s in ((150, 150, 1.05, 330), (W - 150, 150, 1.05, 330), (W / 2, H * .46, .42, 560)):
        g = p * np.exp(-((x - lx) ** 2 + ((y - ly) * 1.15) ** 2) / (2 * s * s) * 1.6); L += g
    a = a * L[..., None] * np.array([1.06, .95, .80])
    im = Image.fromarray(a.clip(0, 255).astype('uint8')).convert('RGBA')
    def beam(w, h, seed, vertical=False):
        return rgba(bevel(wood(w, h, seed, (74, 47, 27), vertical), 6, 1.3, .3))
    def drop(b, pos, sh=24):
        s = Image.new('RGBA', im.size); s.paste((0, 0, 0, 200), (pos[0] + 6, pos[1] + 16)+(pos[0] + 6 + b.width, pos[1] + 16 + b.height)); im.alpha_composite(s.filter(ImageFilter.GaussianBlur(sh))); im.alpha_composite(b, (max(0, pos[0]), max(0, pos[1])))
    drop(beam(70, H, 21, True), (0, 0)); drop(beam(70, H, 23, True), (W - 70, 0)); drop(beam(W, 62, 25), (0, 0))
    for sx in (1, -1):                                   # 버팀목
        b = beam(250, 40, 29 + sx).rotate(45 * sx, expand=True, resample=Image.BICUBIC)
        im.alpha_composite(b, (30 if sx > 0 else W - 30 - b.width, 30))
    lamp = Image.open(f'{OUT}/lamp.webp').convert('RGBA').resize((132, 132), Image.LANCZOS)
    d = ImageDraw.Draw(im, 'RGBA')
    for lx in (150, W - 150):
        d.line((lx, 50, lx, 120), fill=(16, 12, 10, 255), width=5); im.alpha_composite(lamp, (lx - 66, 98))
    # 등불 둘레 — 나무까지 물들이고, 먼 데는 누른다
    v = np.asarray(im.convert('RGB')).astype(float)
    glow = sum(np.exp(-((x - lx) ** 2 + (y - 168) ** 2) / (2 * 120 ** 2)) for lx in (150, W - 150))
    v = v * np.clip(.50 + .75 * (L - .13), .42, 1.25)[..., None] + glow[..., None] * np.array((96, 58, 18))
    save(Image.fromarray(v.clip(0, 255).astype('uint8')), 'cave', 72)

def og():
    """공유 썸네일 — 타이틀 그림에 로고를 얹는다"""
    t = Image.open(f'{OUT}/title.webp').convert('RGB'); t = t.resize((1200, round(t.height * 1200 / t.width)), Image.LANCZOS)
    t = t.crop((0, (t.height - 630) // 2, 1200, (t.height - 630) // 2 + 630)).convert('RGBA')
    l = Image.open(f'{OUT}/logo.webp').convert('RGBA').resize((560, round(232 * 560 / 760)), Image.LANCZOS)
    t.alpha_composite(l, (36, 220)); t.convert('RGB').save(f'{OUT}/og.jpg', quality=86); print('og')

def font():
    from fontTools import subset
    chars = set(chr(c) for c in range(0x20, 0x7f))
    for hi in range(0xB0, 0xC9):
        for lo in range(0xA1, 0xFF):
            try: chars.add(bytes([hi, lo]).decode('euc-kr'))
            except UnicodeDecodeError: pass
    chars |= set('…·—–‘’“”×→←↑↓')
    o = subset.Options(); o.flavor = 'woff2'; f = subset.load_font(f'{ROOT}/raw/fonts/BlackHanSans.ttf', o)
    s = subset.Subsetter(o); s.populate(text=''.join(sorted(chars))); s.subset(f); subset.save_font(f, f'{ROOT}/public/fonts/bhs.woff2', o)
    print('bhs', os.path.getsize(f'{ROOT}/public/fonts/bhs.woff2') // 1024, 'KB')

if __name__ == '__main__':
    frame(); planks(); sign('sign', (96, 63, 38)); sign('sign_on', (164, 108, 50)); card(); logo(); cave(); og(); font()
