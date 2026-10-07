# -*- coding: utf-8 -*-
"""
抓取 PCOL-SNOOKER 复刻工程缺失的 18 项资产。

用法：
    python tools/fetch_missing_assets.py            # 正常下载
    python tools/fetch_missing_assets.py --dry-run  # 只做 HEAD 探测，不下载

命名规范沿用原工程（见 docs/02）：
    A 类（webpack 资源模块）  使用 CDN 上的 MD5 原名  -> assets/texture/ 或 assets/babylon/ 或 assets/hdr/
    B 类（babylon 裸名纹理）  人类可读名              -> assets/texture/
    C 类（运行时拼接）        -> assets/shader/ config/ texture/
    页面级（index.html/index.js 直接引用）  -> assets/page/
"""
import os
import sys
import time
import urllib.request
import urllib.error

BASE = "http://cdn.heyzxz.me/pcol_1_0_0/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# (模块ID 或 None, 文件名, 目标子目录, 逻辑名, 说明)
ASSETS = [
    # ---- A 类：球杆贴图（低优先级） ----
    (58, "1d7af82a4bcfa1d965e85bf46a90bb29.jpg", "texture", "stickAlpha.color", "球杆漫反射"),
    (59, "fea245db64f3c20d58337e086797b65a.png", "texture", "stickAlpha.glossy", "球杆光泽/粗糙度"),
    # ---- A 类：阻塞项 ----
    (61, "1a2152a3740bde223ab5523cc9458021.png", "texture", "table-ui", "桌面 UI（球号标注/摆放提示）"),
    (64, "0b8abbd09ae011d71d4558e0d30e0c85.png", "texture", "mask-table", "桌面遮罩（planebatch maskSampler）"),
    # ---- A 类：袋口 / 地面 ----
    (62, "50bfb6586540c6eca915efab8949b3fc.jpg", "texture", "pocket-glossy", "袋口光泽"),
    (65, "fab6def1bc4a56974cd45ffc0be44b25.jpg", "texture", "ground-tiled", "地面 lightmap（uScale=30）"),
    # ---- A 类：木框五件套 ----
    (66, "912c4020723463fc80e708a4ed8356cf.jpg", "texture", "frame-roughness", "木框粗糙度"),
    (68, "d6e4cbeb6e1babc3e26cb444422bed49.png", "texture", "frame-normal-1024", "木框法线 1024"),
    (69, "5401661d949732feeeb754ef7f93f5be.jpg", "texture", "frame-light", "木框光遮挡"),
    (70, "f04dbae40e7d593c7914bf51880dfe87.jpg", "texture", "frame-diffuse", "木框漫反射"),
    # ---- A 类：台呢四件套 ----
    (73, "154a31248c69da93379562cbf6763238.jpg", "texture", "carpet-tiled", "台呢基础漫反射"),
    (74, "1d6ef5b7e6c568c14684b0458ea0f5f4.png", "texture", "carpet-overlay", "台呢叠加层"),
    (75, "d9ffaafe595fd0df1c3eb7f32b7ece5a.jpg", "texture", "carpet-normal", "台呢法线"),
    (76, "dbbde6970d29f635825a2403197b8699.jpg", "texture", "carpet-light", "台呢 lightmap"),
    # ---- A 类：球体 AO ----
    (78, "bccbcdf0859ab8fd3ba7f7adac09c284.png", "texture", "ball-ao-new", "球体 AO"),
    # ---- 页面级 ----
    (None, "19fde9655ac9e264f1555d6fdd06c7be.png", "page", "(loading icon)", "加载转圈图标"),
    (None, "71d7e9a206dbcc1777cadd7484cc700e.jpg", "page", "(opening background)", "开场/错误提示页背景"),
]

# A 类中需要放到 babylon/ 的已全部在手，此处仅作校验
PRESENT = [
    ("assets/babylon/3427c4cbb59a2e2ab0efe1f0ecc91863.babylon", 35361),
    ("assets/babylon/413ac7b2bf52ce05e45f4f6d8497a651.babylon", 602127),
]


def head(url, timeout=20):
    req = urllib.request.Request(url, method="HEAD")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, int(resp.headers.get("Content-Length") or 0)


def download(url, dest, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": "pcol-replica-asset-fetcher/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read()
    with open(dest, "wb") as f:
        f.write(data)
    return len(data)


def main():
    dry = "--dry-run" in sys.argv
    print("=" * 78)
    print("PCOL 复刻工程 · 缺失资产抓取" + ("（DRY RUN，不落盘）" if dry else ""))
    print("源: " + BASE)
    print("=" * 78)

    total = len(ASSETS)
    ok = fail = 0
    results = []

    for idx, (mid, fname, subdir, logical, desc) in enumerate(ASSETS, 1):
        url = BASE + fname
        destdir = os.path.join(ROOT, "assets", subdir)
        dest = os.path.join(destdir, fname)
        tag = ("[%2d/%d]" % (idx, total))
        midtag = ("ID%-3d" % mid) if mid is not None else "page "
        label = "%s %s %-24s" % (tag, midtag, logical)

        try:
            status, clen = head(url)
        except urllib.error.HTTPError as e:
            print("%s  HTTP %s  <- %s" % (label, e.code, desc))
            results.append((logical, fname, "HTTP %s" % e.code, 0))
            fail += 1
            continue
        except Exception as e:
            print("%s  探测失败: %s" % (label, e))
            results.append((logical, fname, "ERR %s" % e, 0))
            fail += 1
            continue

        if status != 200:
            print("%s  HTTP %s  <- %s" % (label, status, desc))
            results.append((logical, fname, "HTTP %s" % status, 0))
            fail += 1
            continue

        if dry:
            print("%s  OK  %8d B  <- %s" % (label, clen, desc))
            results.append((logical, fname, "OK", clen))
            ok += 1
            continue

        os.makedirs(destdir, exist_ok=True)
        try:
            n = download(url, dest)
        except Exception as e:
            print("%s  下载失败: %s" % (label, e))
            results.append((logical, fname, "ERR %s" % e, 0))
            fail += 1
            continue

        # 与 HEAD 的 Content-Length 交叉校验
        match = "=" if (clen == 0 or n == clen) else "!"
        print("%s  OK  %8d B %s  %s  <- %s" % (label, n, match, os.path.relpath(dest, ROOT), desc))
        results.append((logical, fname, "OK", n))
        ok += 1
        time.sleep(0.15)

    print("-" * 78)
    print("成功 %d / 失败 %d / 共 %d" % (ok, fail, total))
    if fail:
        print("\n失败清单：")
        for logical, fname, st, n in results:
            if st != "OK":
                print("  %-24s %s  %s" % (logical, fname, st))

    print("\n已在对（不应重复下载）：")
    for rel, expect in PRESENT:
        p = os.path.join(ROOT, rel)
        actual = os.path.getsize(p) if os.path.exists(p) else -1
        print("  %-58s %8d  %s" % (rel, actual, "OK" if actual == expect else "尺寸不符(期望 %d)" % expect))


if __name__ == "__main__":
    main()
