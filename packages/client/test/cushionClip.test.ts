/**
 * 🔴 回归：**球贴库时球杆不许穿库**（2026-11 主人截图）。
 *
 * ## 当时的病
 *
 * 母球贴右侧库、朝**离开库边**的方向瞄（截图那一帧：`cue = (1.747591, 0.904, 0.665172)`、
 * `aimYaw = -3.109177`）时，杆从球心朝外伸出去，**穿透库边 423 mm**，而
 * `solveStickConstraint` 返回 `corrected = false`（一个库边都没命中）。
 *
 * 根因是**数据口径**：`CUSHION_BOUNDS` 的 +x 线在 `x = 1.713`，而碰撞网格里
 * 真正的鼻面在 `x = 1.797`（差 8.4 cm）。球贴库时杆头已在 1.713 外侧 ⇒
 * `detectCushion` 的 `toi = −sd/(axis·normal)` 变负 ⇒ 判成"没接触"。
 *
 * 修法（方案 A）：库边改用 `CUSHION_NOSE_SEGMENTS`（从网格 `side` 组提取的鼻面线段表），
 * 见 `@pcol/sim-core` 的 `makeStickCushionsFromSegments`。
 *
 * 本文件钉住两件事：
 * 1. **贴库 × 朝外瞄**时杆尾必须抬到**库顶之上**（不允许穿库）；
 * 2. 提取出来的线段表**不许漂移**（从 JSON 重算并逐值比对）。
 */
import { describe, expect, it } from 'vitest';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import { CUSHION_NOSE_SEGMENTS, CUSHION_Y, getParams } from '@pcol/sim-core';
import type { CollisionMeshJson } from '../src/physics/meshLoader.js';
import {
  makeCushionsFromSegments,
  solveStickConstraint,
  STROKE_ANIM,
} from '../src/view/stickStroke.js';

const MESH = meshJson as CollisionMeshJson;
const R = getParams().ball.radius;
const TIP_R = 0.005;
const BUTT_R = 0.015;
const CUE_Y = 0.88 + R;

/** 库边顶面高度：杆尾低于它就算"穿库" */
const CUSHION_TOP = CUSHION_Y;
/** 球杆网格长度（局部 `x ∈ [−1.4607, +0.005]`） */
const STICK_LEN = 1.4657;
const TIP_LOCAL = 0.005;

const cushions = makeCushionsFromSegments(CUSHION_NOSE_SEGMENTS, CUSHION_Y);

/** 画面上那根杆的杆尾（与 `stick.ts` 的摆姿公式同口径） */
function buttOf(cueX: number, cueZ: number, aimYaw: number): { x: number; y: number; z: number } {
  const r = solveStickConstraint({
    cue: { x: cueX, y: CUE_Y, z: cueZ },
    aimYaw,
    elevation: 0,
    spin: { z: 0, y: 0 },
    ballRadius: R,
    tipRadius: TIP_R,
    buttRadius: BUTT_R,
    cushions,
  });
  const ce = Math.cos(r.poseElevation);
  const f = {
    x: Math.cos(r.poseYaw) * ce,
    y: -Math.sin(r.poseElevation),
    z: Math.sin(r.poseYaw) * ce,
  };
  const back = STROKE_ANIM.restLead - R - TIP_R;
  const origin = {
    x: r.tip.x - r.dir.x * back,
    y: r.tip.y - r.dir.y * back,
    z: r.tip.z - r.dir.z * back,
  };
  const v = {
    x: origin.x + f.x * TIP_LOCAL,
    y: origin.y + f.y * TIP_LOCAL,
    z: origin.z + f.z * TIP_LOCAL,
  };
  return { x: v.x - f.x * STICK_LEN, y: v.y - f.y * STICK_LEN, z: v.z - f.z * STICK_LEN };
}

describe('球贴库时球杆不许穿库（方案 A 的护栏）', () => {
  /** 母球贴库的球心位置（鼻面 − R，留 1 mm 余量） */
  const nearRail: Record<string, [number, number]> = {
    '+x': [1.797 - R - 0.001, 0.3],
    '-x': [-(1.797 - R - 0.001), 0.3],
    '+z': [0.3, 0.897 - R - 0.001],
    '-z': [0.3, -(0.897 - R - 0.001)],
  };

  it('🔴 截图那一帧（贴 +x 库、朝外瞄）：杆尾必须在库顶之上', () => {
    // 截图位形原样：`cue = (1.747591, 0.665172)`、`aimYaw = -3.109177`（朝 −x，即离开库边）
    const b = buttOf(1.747591, 0.665172, -3.109177);
    expect(b.y).toBeGreaterThan(CUSHION_TOP);
  });

  it('🔴 四边库 × 朝外瞄（0°/±30°）：杆尾全部在库顶之上', () => {
    for (const [name, [cx, cz]] of Object.entries(nearRail)) {
      // 朝外 = 离开那一边；四条边各测三个角度
      const base =
        name === '+x' ? 0 : name === '-x' ? Math.PI : name === '+z' ? Math.PI / 2 : -Math.PI / 2;
      for (const d of [0, 0.52, -0.52]) {
        const b = buttOf(cx, cz, base + d);
        expect(
          b.y,
          `${name} 贴库、aimYaw=${((base + d) * 180).toFixed(1)}° 时杆尾高度 ${b.y.toFixed(3)} 应高于库顶 ${CUSHION_TOP}`,
        ).toBeGreaterThan(CUSHION_TOP);
      }
    }
  });

  it('鼻面线段表不许漂移：从碰撞网格重算必须逐值相同', () => {
    const side = MESH.side as
      { p: number[]; q: { n: [number, number, number]; i: number[] }[] } | undefined;
    expect(side, 'mesh 里应有 side 组').toBeTruthy();
    const verts = side!.p;
    const polys = side!.q;
    const groups = new Map<string, { n: [number, number]; d: number; s0: number; s1: number }>();
    for (const poly of polys) {
      const [nx, ny, nz] = poly.n;
      if (Math.abs(ny) > 0.5) continue; // 只看竖直面
      const idx = poly.i;
      const pts = idx.map((k) => [verts[3 * k], verts[3 * k + 2]] as [number, number]);
      const d = -(nx * pts[0][0] + nz * pts[0][1]);
      if (d <= 0) continue; // 法线不朝台内
      const tx = -nz;
      const tz = nx;
      const key = `${nx.toFixed(6)}|${nz.toFixed(6)}|${d.toFixed(6)}`;
      let g = groups.get(key);
      if (!g) {
        g = { n: [nx, nz], d, s0: Number.POSITIVE_INFINITY, s1: Number.NEGATIVE_INFINITY };
        groups.set(key, g);
      }
      for (const [x, z] of pts) {
        const s = x * tx + z * tz;
        g.s0 = Math.min(g.s0, s);
        g.s1 = Math.max(g.s1, s);
      }
    }
    const flat: number[] = [];
    for (const g of groups.values()) {
      const tx = -g.n[1];
      const tz = g.n[0];
      const px = -g.d * g.n[0];
      const pz = -g.d * g.n[1];
      flat.push(px + tx * g.s0, pz + tz * g.s0, px + tx * g.s1, pz + tz * g.s1);
    }
    // 输出顺序无所谓，按「段」做无序比对（四舍五入到 1e-4）
    const pack = (arr: number[]): string[] => {
      const out: string[] = [];
      for (let i = 0; i + 3 < arr.length; i += 4) {
        out.push(
          arr
            .slice(i, i + 4)
            .map((v) => v.toFixed(4))
            .join(','),
        );
      }
      return out.sort();
    };
    expect(pack(flat)).toEqual(pack([...CUSHION_NOSE_SEGMENTS]));
  });
});
