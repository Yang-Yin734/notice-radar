"""生成应用图标（Android mipmap + 网页 favicon 用的 PNG）。

设计说明
--------
雷达图：深蓝底上一组同心圆环，一道从圆心扫出去的扇形波束，波束末端一个红点。
红点是"扫到了新通知"。

这份几何严格移植自项目最初那版 `docs/icon-source.html`（512×512 SVG），
2026-11 换回它：比起"通知单"，雷达更能说明这个 App 在干什么 —— 一直在扫，
扫到就亮一个点。

为什么用 numpy 逐像素算而不是拿 Pillow 画圆画弧：
  · 三环的 55% 透明度、扇形的对角渐变，Pillow 的 draw 做不出来
  · 逐像素 + 4 倍超采样，边缘比任何 drawable 都干净，且不依赖运行时
  · 参数全部来自原 SVG，改一个数字就等于改了设计，可复现

用法：
    python tools/make-icon.py
"""
import os
import sys

import numpy as np
from PIL import Image

# ---- 超采样 ----
SS = 4
BASE = 108                      # 设计网格：与 VectorDrawable 的 viewport 一致
N = BASE * SS                   # 432
SCALE = BASE / 512.0            # 512 SVG 坐标 -> 108 网格

# ---- 几何（原 SVG 的 512 网格参数）----
# 画布中心：512 网格的对角交点是 (256, 256)。
# 原 icon-source.html 的雷达圆心在 (256, 272)，比画布中心低 16 —— 在网页大图上不明显，
# 缩成手机桌面图标后就是"上边留白 21、下边留白 15"，肉眼一眼看出偏下。
# 所以这里把圆心对到画布中心，DOT_Y 同步减 16，保持红点相对雷达的位置不变。
CENTER = 256.0
CX, CY = CENTER, CENTER
R_OUT, R_MID, R_IN = 168.0, 118.0, 68.0
STROKE = 10.0
CORNER = 112.0
DOT_X, DOT_Y, DOT_R = 357.0, 180.0, 20.0
HALO_R = 34.0
CORE_R = 13.0

# 雷达相对底色放大。底色（圆角矩形渐变）不动，只放大雷达本身：
# 自适应图标的前景会被系统按 72/108 裁切，若雷达只占安全区 66，四周就空一大圈，
# 看起来"比原版小"。放大到外环顶住裁切边，视觉上才和满幅的原版一致。
ZOOM = 1.07
# 扇形：从圆心到 (256,104)，弧扫到 (400,188) —— 约 59.7°
SWEEP_FROM = -90.0
SWEEP_TO = -30.256

# ---- 配色（原 SVG 原值）----
BG_A = (0x2B, 0x3A, 0x55)       # 左上
BG_B = (0x16, 0x20, 0x2F)       # 右下
RING = (0x4D, 0xAB, 0xF7)
SWEEP_A = (0x74, 0xC0, 0xFC)
SWEEP_B = (0x1C, 0x7E, 0xD6)
CORE = (0xE9, 0xEC, 0xEF)
DOT = (0xFF, 0x6B, 0x6B)
RING_ALPHA = 0.55
SWEEP_ALPHA = 0.85
HALO_ALPHA = 0.28

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")
DOCS = os.path.join(ROOT, "docs")

SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}


def _canvas():
    """返回 432×432 上每个像素中心的 512 坐标系 (xs, ys)。"""
    y, x = np.mgrid[0:N, 0:N]
    xs = ((x + 0.5) / SS / SCALE).astype(np.float32)
    ys = ((y + 0.5) / SS / SCALE).astype(np.float32)
    return xs, ys


def _rounded_mask(xs, ys, radius=CORNER):
    """512 网格上的圆角矩形遮罩（0..1）。"""
    r = radius
    # 到最近圆心的距离：只在四角区域才起作用
    dx = np.clip(np.maximum(r - xs, xs - (512.0 - r)), 0, None)
    dy = np.clip(np.maximum(r - ys, ys - (512.0 - r)), 0, None)
    d = np.sqrt(dx * dx + dy * dy)
    inside = d <= r
    # 边缘一像素做线性过渡（超采样后还会再缩，够用）
    edge = np.clip((r - d) / (512.0 / N), 0.0, 1.0)
    return np.where(inside, np.clip(edge, 0.0, 1.0), 0.0).astype(np.float32)


def _lerp(a, b, t):
    return a + (b - a) * t


def draw_icon(scale=1.0, rounded=True):
    """画一张 432×432 的 RGBA 图。

    scale < 1 把内容整体缩到中心（maskable 用）；rounded=False 时底色铺满全幅
    （adaptive icon / maskable 的底不能有透明角）。
    """
    xs, ys = _canvas()
    n = N

    # 内容坐标系：围绕网格中心缩放
    c = 54.0 / SCALE                     # 512 坐标下的网格中心
    xs = c + (xs - c) / scale
    ys = c + (ys - c) / scale

    # 雷达专用坐标系：围绕画布中心放大 ZOOM 倍，底色不受影响
    xs2 = CENTER + (xs - CENTER) / ZOOM
    ys2 = CENTER + (ys - CENTER) / ZOOM

    rgb = np.zeros((n, n, 3), np.float32)
    alpha = np.zeros((n, n), np.float32)

    def over(color, a):
        """把一层颜色按 alpha 合成到画布上。"""
        a = np.clip(a, 0.0, 1.0)
        for i in range(3):
            rgb[..., i] = rgb[..., i] * (1 - a) + color[i] * a
        alpha[:] = alpha * (1 - a) + a

    # ---- 1) 底：对角线性渐变 #2b3a55 -> #16202f ----
    t = np.clip((xs + ys) / 1024.0, 0.0, 1.0)[..., None]
    base_rgb = _lerp(np.array(BG_A, np.float32), np.array(BG_B, np.float32), t)
    if rounded:
        mask = _rounded_mask(xs, ys)
        rgb[:] = base_rgb
        alpha[:] = mask
    else:
        rgb[:] = base_rgb
        alpha[:] = 1.0

    # ---- 2) 三环 ----
    dist = np.sqrt((xs2 - CX) ** 2 + (ys2 - CY) ** 2)
    ring = np.zeros_like(dist)
    for r in (R_OUT, R_MID, R_IN):
        ring = np.maximum(ring, (np.abs(dist - r) <= STROKE / 2.0).astype(np.float32))
    over(RING, ring * RING_ALPHA)

    # ---- 3) 扇形波束（对角渐变，越往外越淡）----
    ang = np.degrees(np.arctan2(ys2 - CY, xs2 - CX))
    in_wedge = (ang >= SWEEP_FROM) & (ang <= SWEEP_TO) & (dist <= R_OUT)
    sweep_t = np.clip((xs + ys) / 1024.0, 0.0, 1.0)
    sweep_a = in_wedge.astype(np.float32) * (1.0 - sweep_t) * SWEEP_ALPHA
    sweep_rgb = _lerp(np.array(SWEEP_A, np.float32), np.array(SWEEP_B, np.float32), sweep_t[..., None])
    # 扇形要一层单独的颜色，这里手动合成
    for i in range(3):
        rgb[..., i] = rgb[..., i] * (1 - sweep_a) + sweep_rgb[..., i] * sweep_a
    alpha[:] = alpha * (1 - sweep_a) + sweep_a

    # ---- 4) 圆心 ----
    over(CORE, (dist <= CORE_R).astype(np.float32))

    # ---- 5) 红点 + 光晕 ----
    ddot = np.sqrt((xs2 - DOT_X) ** 2 + (ys2 - DOT_Y) ** 2)
    over(DOT, (ddot <= HALO_R).astype(np.float32) * HALO_ALPHA)
    over(DOT, (ddot <= DOT_R).astype(np.float32))

    arr = np.dstack([rgb, alpha * 255.0]).clip(0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def save_square(im, size, path):
    out = im.resize((size, size), Image.LANCZOS)
    out.save(path, "PNG", optimize=True)
    return out


def main():
    full = draw_icon(1.0, rounded=True)        # 传统图标：圆角 + 透明角
    safe = draw_icon(0.78, rounded=False)      # maskable：满幅底 + 内容进安全区

    for folder, size in SIZES.items():
        d = os.path.join(RES, folder)
        os.makedirs(d, exist_ok=True)
        save_square(full, size, os.path.join(d, "ic_launcher.png"))
        save_square(safe, size, os.path.join(d, "ic_maskable.png"))
        print(f"  {folder}/ic_launcher.png  {size}x{size}")

    os.makedirs(DOCS, exist_ok=True)
    save_square(full, 512, os.path.join(DOCS, "icon-512.png"))
    save_square(full, 192, os.path.join(DOCS, "icon-192.png"))
    save_square(safe, 512, os.path.join(DOCS, "icon-maskable-512.png"))
    save_square(full, 180, os.path.join(DOCS, "apple-touch-icon.png"))
    save_square(full, 32, os.path.join(DOCS, "favicon-32.png"))
    print("  docs/icon-512.png / icon-192.png / icon-maskable-512.png / apple-touch-icon.png / favicon-32.png")

    full.resize((64, 64), Image.LANCZOS).save(
        os.path.join(DOCS, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48), (64, 64)],
    )
    print("  docs/favicon.ico")

    # ---- 自检：环、扇形、圆心、红点、透明角 ----
    px = full.load()
    def at(gx, gy):
        return px[int(gx * SS), int(gy * SS)][:3]

    corner = px[1, 1]

    # 512 坐标 -> 108 网格（雷达放大了 ZOOM 倍：512 坐标 v 落在画布 CENTER+(v-CENTER)*ZOOM）
    def g(x512, y512):
        return at((CENTER + (x512 - CENTER) * ZOOM) * SCALE,
                  (CENTER + (y512 - CENTER) * ZOOM) * SCALE)

    # 取样点避开正上方：那里被扫描扇形叠了一层，颜色会偏浅蓝而不是环本身的蓝
    ring = g(CX + R_MID, CY)          # 中环正右方
    core = g(CX, CY)                  # 圆心
    dot = g(DOT_X, DOT_Y)             # 红点
    print(f"check corner={corner} ring={ring} core={core} dot={dot}")

    assert corner[3] == 0, f"corner should be transparent, got {corner}"
    assert core[0] > 220 and core[1] > 220 and core[2] > 220, f"core not #E9ECEF: {core}"
    assert dot[0] > 200 and dot[1] < 140 and dot[2] < 140, f"dot not red: {dot}"
    # 环形是半透明蓝叠在深蓝底上（#4DABF7 α0.55 over #2B3A55 → 约 (55,112,163)），
    # 不能要求"纯亮蓝"，只要求明显比底色更亮更蓝
    assert ring[2] > 130 and ring[2] > ring[0] + 60, f"ring not blue: {ring}"

    # ---- 48px 可读性：中环那一圈必须还在（沿水平半径数亮度跃迁）----
    for size in (48, 96):
        small = full.resize((size, size), Image.LANCZOS).convert("RGB")
        p = small.load()

        def to_px(v512):
            gx = CENTER + (v512 - CENTER) * ZOOM
            return int(round(gx * SCALE * size / BASE))

        cy = to_px(CY)
        row = [p[x, cy] for x in range(size)]
        # 环的位置：R_MID 半径处应比两侧更蓝更亮
        xr = min(max(to_px(CX + R_MID), 1), size - 2)
        lum = lambda c: 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
        peak = lum(row[xr])
        side = (lum(row[max(xr - 3, 0)]) + lum(row[min(xr + 3, size - 1)])) / 2
        print(f"  {size}px ring lum peak={peak:.0f} side={side:.0f} delta={peak - side:.0f}")
        assert peak > side, f"at {size}px the ring is not visible"

    print("OK: icon generated")


if __name__ == "__main__":
    sys.exit(main())
