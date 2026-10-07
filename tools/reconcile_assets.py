# -*- coding: utf-8 -*-
"""资产落位对账：验证 docs/02 §6 的口径与实际文件系统一致。"""
import os
import re

A_MD5 = [
    "1d7af82a4bcfa1d965e85bf46a90bb29.jpg",  # 58 stickAlpha.color
    "fea245db64f3c20d58337e086797b65a.png",  # 59 stickAlpha.glossy
    "3427c4cbb59a2e2ab0efe1f0ecc91863.babylon",  # 60 stickAlpha.model
    "1a2152a3740bde223ab5523cc9458021.png",  # 61 table-ui
    "50bfb6586540c6eca915efab8949b3fc.jpg",  # 62 pocket-glossy
    "413ac7b2bf52ce05e45f4f6d8497a651.babylon",  # 63 model
    "0b8abbd09ae011d71d4558e0d30e0c85.png",  # 64 mask-table
    "fab6def1bc4a56974cd45ffc0be44b25.jpg",  # 65 ground-tiled
    "912c4020723463fc80e708a4ed8356cf.jpg",  # 66 frame-roughness
    "49d071e163c3ec19a212dd057dad38a1.hdr",  # 67 frame-ref
    "d6e4cbeb6e1babc3e26cb444422bed49.png",  # 68 frame-normal-1024
    "5401661d949732feeeb754ef7f93f5be.jpg",  # 69 frame-light
    "f04dbae40e7d593c7914bf51880dfe87.jpg",  # 70 frame-diffuse
    "19cfc57b94b49b3ebac00319a7b7a0f0.hdr",  # 71 com-irrd1
    "819e348970711b27f3ad5f5ffeeac62e.hdr",  # 72 com-irrd0
    "154a31248c69da93379562cbf6763238.jpg",  # 73 carpet-tiled
    "1d6ef5b7e6c568c14684b0458ea0f5f4.png",  # 74 carpet-overlay
    "d9ffaafe595fd0df1c3eb7f32b7ece5a.jpg",  # 75 carpet-normal
    "dbbde6970d29f635825a2403197b8699.jpg",  # 76 carpet-light
    "b5198a9d33ee6ddd70a2b62c32cbc866.hdr",  # 77 ball-ref-g8.rad
    "bccbcdf0859ab8fd3ba7f7adac09c284.png",  # 78 ball-ao-new
]
assert len(A_MD5) == 21, len(A_MD5)

B_BARE = ["pillars-com.jpg", "items-com.jpg", "room-com.jpg", "corridor-com.jpg",
          "ground-com.jpg", "mainlight-com.jpg", "pocket-normal.jpg"]
C_BARE = ["rgbnt.png"]
SHADERS = ["planebatch.vertex.fx", "planebatch.fragment.fx",
           "powerview.vertex.fx", "powerview.fragment.fx"]
PAGE = ["19fde9655ac9e264f1555d6fdd06c7be.png",
        "71d7e9a206dbcc1777cadd7484cc700e.jpg"]

A_TEX = [f for f in A_MD5 if f.endswith((".jpg", ".png"))]
A_BAB = [f for f in A_MD5 if f.endswith(".babylon")]
A_HDR = [f for f in A_MD5 if f.endswith(".hdr")]
print("A 类 21 拆分: texture=%d babylon=%d hdr=%d  合计=%d"
      % (len(A_TEX), len(A_BAB), len(A_HDR), len(A_TEX) + len(A_BAB) + len(A_HDR)))
print("  A.texture 14 项 ID: " + ", ".join(sorted(
    str(58 + i) for i, f in enumerate(A_MD5) if f in A_TEX)))

expect = {
    "texture": A_TEX + B_BARE + C_BARE,
    "babylon": A_BAB,
    "hdr": A_HDR,
    "shader": SHADERS,
    "config": ["tiger-club-sno-rgb.json"],
    "page": PAGE,
}

total = 0
ok = True
print()
print("%-10s %6s %6s  %s" % ("目录", "实际", "预期", "结果"))
print("-" * 56)
for sub, files in expect.items():
    d = os.path.join("assets", sub)
    actual = sorted(os.listdir(d)) if os.path.isdir(d) else []
    e = sorted(files)
    same = actual == e
    ok = ok and same
    total += len(actual)
    print("%-10s %6d %6d  %s" % (sub, len(actual), len(e), "OK" if same else "不符!"))
    if not same:
        print("   多出:", sorted(set(actual) - set(e)))
        print("   缺少:", sorted(set(e) - set(actual)))

print("-" * 56)
print("assets 合计 %d 项（+ 5 个代码文件 = %d，文档口径 41）" % (total, total + 5))
print()
print("texture %d = A%d + B%d + C%d :" % (
    len(A_TEX) + len(B_BARE) + len(C_BARE),
    len(A_TEX), len(B_BARE), len(C_BARE)),
    len(A_TEX) + len(B_BARE) + len(C_BARE) == len(os.listdir("assets/texture")))
print("对账结果:", "全部一致" if ok else "存在不一致")
