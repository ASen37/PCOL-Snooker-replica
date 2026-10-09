#!/usr/bin/env python3
# ⚠️ 本文件由一次性探针 tools/_ref_camera_fit.py **转正**（2026-11）。
#
# 用途：从**原版基准截图**反解出原版当时的**真实相机位姿**。
#
# 为什么值得留：它纠正了一个长期被当成事实的错误假设 ——
#   config（1.chunk.js @201708）里的 `camInitialPosition = (-4.5, 1.7, 5)` **不是**
#   基准截图用的机位。用 4 颗已知球位（BALL_SET 的 2..5 号）做投影拟合：
#       config 机位        RMS = 73.72 px   （四颗球差 60~90 px）
#       线上实测 defCam    RMS =  2.5 px    (-2.913, 1.7, 1.0603)
#   ⇒ 原版开场有一段相机补间，最终停在菜单机位。
#
# 没有它，**任何「与基准图逐像素对比」的结论都不可信**（我们差点据此得出错误结论）。
# 将来做参考图对比（台呢/线宽/UI）之前，先用它把机位钉准。
"""一次性侦察（第十九轮）：拟合原版基准截图**实际使用的相机**。

用 6 颗已知球位的球在截图里的像素位置做最小二乘。先猜两组候选，
再对 (x,y,z) + target 做小范围精修。
"""

from __future__ import annotations

import math

FOV = 0.88
W, H = 1280, 720
UP = (0.0, 1.0, 0.0)

# 从 tools/.smoke-out/_ref_d_crop.png（crop 原点 (540,360)、2 倍）读出的球心像素
OBSERVED = {
    "绿(-1.04,+0.29)": (-1.04, 0.29, (669.0, 451.0)),
    "咖啡(-1.04,0)": (-1.04, 0.00, (762.5, 434.0)),
    "母球(-1.04,-0.145)": (-1.04, -0.145, (804.0, 430.0)),
    "黄(-1.04,-0.29)": (-1.04, -0.29, (846.0, 425.0)),
    "蓝(0,0)": (0.0, 0.00, (637.0, 353.0)),
    "黑(1.42,0)": (1.42, 0.00, (533.0, 344.0)),
}
BALL_Y = 0.88 + 0.02625


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def norm(a):
    l = math.sqrt(dot(a, a)) or 1.0
    return (a[0] / l, a[1] / l, a[2] / l)


def project(p, eye, target):
    z = norm(sub(target, eye))
    x = norm(cross(UP, z))
    y = cross(z, x)
    d = sub(p, eye)
    cx, cy, cz = dot(d, x), dot(d, y), dot(d, z)
    if cz <= 1e-6:
        return None
    ys = 1.0 / math.tan(FOV / 2)
    xs = ys / (W / H)
    ndx = (cx * xs) / cz
    ndy = (cy * ys) / cz
    return ((ndx * 0.5 + 0.5) * W, (1.0 - (ndy * 0.5 + 0.5)) * H)


def error(eye, target):
    e = 0.0
    for _, (bx, bz, (px, py)) in OBSERVED.items():
        s = project((bx, BALL_Y, bz), eye, target)
        if s is None:
            return 1e9
        e += (s[0] - px) ** 2 + (s[1] - py) ** 2
    return math.sqrt(e / len(OBSERVED))


def report(eye, target, label):
    print(f"--- {label}: eye={tuple(round(v,4) for v in eye)} target={tuple(round(v,4) for v in target)}"
          f"   RMS={error(eye, target):.2f} px")
    for name, (bx, bz, (px, py)) in OBSERVED.items():
        s = project((bx, BALL_Y, bz), eye, target)
        if s:
            print(f"     {name:20} 观测({px:6.1f},{py:6.1f}) 投影({s[0]:6.1f},{s[1]:6.1f})"
                  f"  差({s[0]-px:+6.1f},{s[1]-py:+6.1f})")


CANDIDATES = [
    ((-4.5, 1.7, 5.0), (0, 0.88, 0), "config camInitialPosition"),
    ((-2.913047124436316, 1.7, 1.0602624443095734), (0, 0.88, 0), "线上实测 defCam（菜单态）"),
]

best = None
for eye, tgt, label in CANDIDATES:
    report(eye, tgt, label)
    e = error(eye, tgt)
    if best is None or e < best[0]:
        best = (e, eye, tgt, label)

# 精修：坐标下降
e, eye, tgt, label = best
eye = list(eye)
tgt = list(tgt)
step = 0.4
for _ in range(120):
    improved = False
    for arr, i in ((eye, 0), (eye, 1), (eye, 2), (tgt, 0), (tgt, 1), (tgt, 2)):
        for sgn in (1, -1):
            old = arr[i]
            arr[i] = old + sgn * step
            ne = error(tuple(eye), tuple(tgt))
            if ne < e - 1e-9:
                e = ne
                improved = True
            else:
                arr[i] = old
    if not improved:
        step *= 0.5
        if step < 1e-4:
            break

report(tuple(eye), tuple(tgt), f"精修后（从「{label}」出发）")
print(f"\n★ 最佳 RMS = {e:.2f} px")
print(f"  eye    = ({eye[0]:.6f}, {eye[1]:.6f}, {eye[2]:.6f})")
print(f"  target = ({tgt[0]:.6f}, {tgt[1]:.6f}, {tgt[2]:.6f})")
