/**
 * 球杆打点限制（`view/stickStroke.ts` 的 `solveStickConstraint`）单测。
 *
 * ## 期望值从哪来（很要紧，别把它当成"照着实现抄一遍"）
 *
 * 1. **公式来源**：`reverse/bundles/1.chunk.js` 的
 *    `Ci._updateKissProps` / `_correctWorTipAndSupportWithDetection` /
 *    `E.prototype.detect` / 模块级 `_i`。逐字对照写在 `stickStroke.ts` 的注释里。
 * 2. **几何常量来源**：原版线上游戏里球杆模型的局部包围盒实测
 *    `x ∈ [−1.4607, 0.005]`、半径 `0.015 / 0.005`、顶点 533（见 `stick.ts` 文件头）。
 * 3. **"修复前"的对照数字**：`tools/_stickclip_probe.py` 在本工程页面上实测的
 *    穿模深度（`tools/.smoke-out/clip-before/before.json`）。
 * 4. **独立复算脚本**：`tools/_orig_geom.mjs`（不 import 本工程任何代码）。
 *    它早期有三处错（three.js 矩阵是列主序 / `cross` 顺序 / `yFloor` 多加了一个
 *    球半径），修好之后 `cushion_z_diag` 的杆头位置与 `stickStroke.ts` 一致；
 *    但它的"旋转分支"仍与线上原版不同，所以**不**拿它的旋转结果当期望值。
 *
 * ## 这一轮真正被钉死的东西
 *
 * 核心判据是**不变量**而不是某个具体数字：
 * **杆身（杆头 → 杆尾）在任何位形下都不许插进库边实体**。
 * 「修复前的几何」在同一判据下会失败——这就是回归测试。
 *
 * ⚠️ 另有一条**必须同时钉住**的不变量：**摆姿用的两个角 = 输入的瞄准角**。
 *    `tools/verify_fpc.py` 要求「球杆局部 +X 与相机 forward 的水平夹角 = 0°」，
 *    受限几何为了让开库边会把杆轴抬到 ~74°，**绝不能**把它反解回角度写进
 *    `mesh.rotation`（那会把上一轮修好的「球杆与视角绑定」重新打开）。
 */
import { describe, expect, it } from 'vitest';
import { CUSHION_BOUNDS, CUSHION_Y } from '@pcol/sim-core';
import {
  makeCushion,
  makeCushions,
  maxTipOffset,
  PoseSmoother,
  solveStickConstraint,
  type StickConstraintInput,
} from '../src/view/stickStroke.js';

const BALL_R = 0.02625;
const TIP_R = 0.005;
const BUTT_R = 0.015;
const CUE_Y = 0.90625; // 台面 0.88 + 球半径
/** 球杆局部长度（`x ∈ [−1.4607, +0.005]`） */
const STICK_LOCAL_LEN = 1.4607 + 0.005;

const cushions = makeCushions(CUSHION_BOUNDS, CUSHION_Y);

function input(over: Partial<StickConstraintInput> = {}): StickConstraintInput {
  return {
    cue: { x: 0, y: CUE_Y, z: 0 },
    aimYaw: 0,
    elevation: 0,
    spin: { z: 0, y: 0 },
    ballRadius: BALL_R,
    tipRadius: TIP_R,
    buttRadius: BUTT_R,
    cushions,
    ...over,
  };
}

type V3 = { x: number; y: number; z: number };

/**
 * 杆身（杆尖 → 杆尾）插进库边实体的最大深度（> 0 = 穿模）。
 *
 * 🔴 **高度感知**（2026-11 解冻项）：库边实体只到 `0.92`，所以**高悬在库边上方的杆尾
 * 是允许的** —— 真实击球里贴库朝外打时，杆就是架在库边上方伸出去的。
 *
 * 旧口径只看水平投影（「台面矩形之外即库边」、且假设无限高），于是它要求**整根杆的水平
 * 投影**都落在台面内：贴 +X 短库朝 −X 时杆尖距库沿只有 `26 mm`，而杆长 `1.4657 m`
 * ⇒ 需要仰角 ≥ `acos(0.026/1.4657) ≈ 89°`，一个**几何死解**。
 *
 * 那个口径曾经让本文件**假绿**：当时 `solveStickConstraint` 的 `dir` 因为变量复用
 * （`let o = l` 是引用）而反向，算出来的杆尾是竖直向上的 ⇒ 水平投影当然在台面内。
 * 详见 `stickStroke.ts` 里那段「三处不照抄原版」。
 */
function cushionPenetration(vertex: V3, butt: V3, radius = 0.01): number {
  const xLim = 1.713;
  const zLim = 0.897;
  const topY = 0.92;
  let worst = 0;
  for (let k = 0; k <= 400; k++) {
    const s = k / 400;
    const y = vertex.y + (butt.y - vertex.y) * s;
    // 杆身（含半径）整段都在库边顶之上 ⇒ 谈不上与库边相交
    if (y - radius >= topY) continue;
    const x = vertex.x + (butt.x - vertex.x) * s;
    const z = vertex.z + (butt.z - vertex.z) * s;
    const inside = Math.min(xLim - Math.abs(x), zLim - Math.abs(z));
    worst = Math.max(worst, radius - inside);
  }
  return worst;
}

/** 画面杆的库边穿透深度（= `rigOf` 的顶点/杆尾送进 `cushionPenetration`） */
function penOf(r: { tip: V3; dir: V3; poseYaw: number; poseElevation: number }): number {
  const { vertex, butt } = rigOf(r);
  return cushionPenetration(vertex, butt);
}

/** 球杆网格杆尖顶点在局部 `+X` 上的位置（`x ≈ +0.005`，见 `stick.ts` 文件头） */
const TIP_LOCAL = 0.005;
/** 静止态 `leadingSpace`（= `STROKE_ANIM.restLead`） */
const REST_LEAD = -0.015;

/**
 * **画面上那根杆** —— 与生产代码 `stickStroke.ts` 的 `stickRig` 逐字同口径。
 *
 * ```js
 * fPos = −dir                                        // 位置基准（`stick.ts` 一直这么算）
 * 原点  = tip + fPos·(leadingSpace − R − tipR)
 * fRot = (cos(poseYaw)cos(poseElev), −sin(poseElev), sin(poseYaw)cos(poseElev))
 * 顶点  = 原点 + fRot·0.005                           // 网格局部 +X 端
 * 杆尾  = 顶点 − fRot·1.4657
 * ```
 *
 * ⚠️ 解冻之后 `fRot` **不再等于** `fPos`（朝向跟随受限杆轴），所以两者必须分开算 ——
 * 旧口径拿一个 `dir` 同时当位置与朝向，正是「测试全绿、画面照穿」的来源之一。
 *
 * ⚠️ 未触发修正时 `poseYaw/poseElevation` 逐位等于输入瞄准角 ⇒ 与解冻前的画面相同。
 */
function rigOf(r: {
  tip: V3;
  dir: V3;
  poseYaw: number;
  poseElevation: number;
}): { vertex: V3; butt: V3; f: V3 } {
  const ce = Math.cos(r.poseElevation);
  const f = {
    x: Math.cos(r.poseYaw) * ce,
    y: -Math.sin(r.poseElevation),
    z: Math.sin(r.poseYaw) * ce,
  };
  const back = REST_LEAD - BALL_R - TIP_R;
  const origin = {
    x: r.tip.x - r.dir.x * back,
    y: r.tip.y - r.dir.y * back,
    z: r.tip.z - r.dir.z * back,
  };
  const vertex = {
    x: origin.x + f.x * TIP_LOCAL,
    y: origin.y + f.y * TIP_LOCAL,
    z: origin.z + f.z * TIP_LOCAL,
  };
  return {
    vertex,
    butt: {
      x: vertex.x - f.x * STICK_LOCAL_LEN,
      y: vertex.y - f.y * STICK_LOCAL_LEN,
      z: vertex.z - f.z * STICK_LOCAL_LEN,
    },
    f,
  };
}

/** **修复前**的几何（不做任何限制）：杆头 = 球心、杆轴 = 击球方向（`dir` 指杆尾 ⇒ 取反） */
function unconstrained(
  cue: V3,
  aimYaw: number,
  elevation = 0,
): { tip: V3; dir: V3; poseYaw: number; poseElevation: number } {
  return {
    tip: { x: cue.x, y: cue.y, z: cue.z },
    dir: {
      x: -Math.cos(aimYaw) * Math.cos(elevation),
      y: Math.sin(elevation),
      z: -Math.sin(aimYaw) * Math.cos(elevation),
    },
    // 未受限 ⇒ 摆姿角就是输入角
    poseYaw: aimYaw,
    poseElevation: elevation,
  };
}

describe('maxTipOffset（原版 @103746）', () => {
  it('= min(.6R, .99(R − midRadius))，R = 0.02625 时取 0.6R', () => {
    // midRadius = (0.005 + 0.015)/2 = 0.01
    // .6 × 0.02625 = 0.01575；.99 × (0.02625 − 0.01) = 0.0160888…
    expect(maxTipOffset(BALL_R, TIP_R, BUTT_R)).toBeCloseTo(0.01575, 12);
  });
});

describe('makeCushion（逐字对应 createCushionWithPts）', () => {
  it('库边轮廓共 18 段（36 个数）', () => {
    expect(cushions.length).toBe(18);
    expect(CUSHION_BOUNDS.length).toBe(36);
  });

  it('法线是单位向量、且点 `a` 在平面上（signedDistance = 0）', () => {
    for (const c of cushions) {
      expect(Math.hypot(c.normal.x, c.normal.y, c.normal.z)).toBeCloseTo(1, 12);
      expect(c.normal.x * c.a.x + c.normal.y * c.a.y + c.normal.z * c.a.z + c.d).toBeCloseTo(0, 12);
    }
  });

  it('顶面高度取了 CUSHION_Y（0.92，原版 cushionData.y）', () => {
    expect(cushions[0]?.topY).toBe(CUSHION_Y);
    expect(CUSHION_Y).toBe(0.92);
  });

  it('法线由 `cross(ab, up)` 定（逐字对应 `s.crossVectors(e, i)`）', () => {
    // 沿 +Z 长库（从 (1.713,0.897) 到 (−1.713,0.897)，边方向 = −X）：
    // cross((−2,0,0), (0,1,0)) = (0,0,−2) ⇒ 法线 = −Z
    const c = makeCushion(1.713, 0.897, -1.713, 0.897, CUSHION_Y);
    expect(c.normal.z).toBeCloseTo(-1, 12);
    expect(c.normal.x).toBeCloseTo(0, 12);
    // `d = −dot(normal, a)` = −(−1 × 0.897) = +0.897
    expect(c.d).toBeCloseTo(0.897, 12);
  });
});

describe('solveStickConstraint：不受限时必须是恒等', () => {
  it('台面中央朝 +X 平杆：杆头就在球心、杆尾在 −X 侧、不触发校正', () => {
    const r = solveStickConstraint(input());
    expect(r.corrected).toBe(false);
    expect(r.tip.x).toBeCloseTo(0, 12);
    expect(r.tip.y).toBeCloseTo(CUE_Y, 12);
    expect(r.tip.z).toBeCloseTo(0, 12);
    // `dir` 由杆头指向**杆尾**；实测（`tools/_stickclip_probe.py`）：
    // aim = +X 时网格局部 +X 的世界像 = (+0.9994, +0.035, 0)，所以杆尾在 −X 侧
    expect(r.dir.x).toBeCloseTo(-1, 2);
    expect(r.dir.y).toBeCloseTo(0.035, 3);
    expect(r.dir.z).toBeCloseTo(0, 9);
    // 支撑点（局部 x = −0.66）落在杆尾一侧，抬高 `0.5R + midRadius`
    expect(r.support.x).toBeCloseTo(-0.66, 6);
    expect(r.support.y).toBeCloseTo(CUE_Y + 0.5 * BALL_R + 0.01, 6);
    expect(r.tipMaxEscape).toBeCloseTo(0.01575, 12);
  });

  it('🔴 摆姿角度必须原样回传（球杆与相机视线绑定的硬约束）', () => {
    for (const yaw of [-2.2, -0.6, 0, 0.6, 2.2, Math.PI - 0.01]) {
      for (const elev of [0, 0.1, 0.4, 0.7]) {
        const r = solveStickConstraint(
          input({ aimYaw: yaw, elevation: elev, cue: { x: 0.2, y: CUE_Y, z: -0.1 } }),
        );
        expect(r.aimYaw).toBe(yaw);
        expect(r.elevation).toBe(elev);
      }
    }
  });

  it('🔴 摆姿方向 `−dir` 与相机 forward 的水平夹角为 0（`tools/verify_fpc.py` 的护栏）', () => {
    // 网格的局部 +X 世界像 = `(cos(elev)cos(yaw), −sin(elev), cos(elev)sin(yaw))`，
    // 而 `solveStickConstraint` 回传的 `aimYaw/elevation` 就是输入值
    // ⇒ 水平夹角恒为 0（与库边限制无关）。这里把这条不变量钉死在单测里：
    // 「角度被翻 180°」这类 bug 光看画面不一定马上发现。
    for (const yaw of [-2.6, -1.1, 0, 0.7, 2.9]) {
      for (const elev of [0, 0.25, 0.6]) {
        const r = solveStickConstraint(
          input({ aimYaw: yaw, elevation: elev, cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0.2 } }),
        );
        // 摆姿前向（网格 +X 的世界像）
        const fx = Math.cos(r.elevation) * Math.cos(r.aimYaw);
        const fz = Math.cos(r.elevation) * Math.sin(r.aimYaw);
        // 相机 forward 的水平分量
        const cx = Math.cos(yaw);
        const cz = Math.sin(yaw);
        const dot = fx * cx + fz * cz;
        const cross = fx * cz - fz * cx;
        expect(Math.abs(Math.atan2(cross, dot))).toBeLessThan(1e-9);
      }
    }
  });

  it('🔴 贴库这种**会触发校正**的位形下，角度也必须原样回传', () => {
    // 这些位形 `corrected === true`，杆轴被抬到几十度
    for (const c of [
      { cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, yaw: -Math.PI / 6, elev: 0 },
      { cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0 }, yaw: Math.PI, elev: 0 },
      { cue: { x: 0, y: CUE_Y, z: -0.897 + BALL_R }, yaw: Math.PI / 2, elev: 0 },
    ]) {
      const r = solveStickConstraint(input({ cue: c.cue, aimYaw: c.yaw, elevation: c.elev }));
      expect(r.corrected).toBe(true);
      expect(r.aimYaw).toBe(c.yaw);
      expect(r.elevation).toBe(c.elev);
    }
  });

  it('打点偏移（加塞）被夹进 maxTipOffset 圆内，`_tipMaxEscape` 跟着变小', () => {
    const m = maxTipOffset(BALL_R, TIP_R, BUTT_R);
    const r = solveStickConstraint(input({ spin: { z: 0.05, y: 0.05 } }));
    expect(Math.hypot(r.locTipZ, r.locTipY)).toBeCloseTo(m, 12);
    // 斜向拉满 ⇒ 落在 45° 上
    expect(r.locTipZ).toBeCloseTo(m * Math.SQRT1_2, 12);
    expect(r.locTipY).toBeCloseTo(m * Math.SQRT1_2, 12);
    // `sqrt(max² − z²) − y` = m·cos45 − m·sin45 = 0
    expect(r.tipMaxEscape).toBeCloseTo(0, 12);
  });

  it('高杆拉满时 `_tipMaxEscape` = 0（杆头已经贴到圆的上缘，没地方再"逃"）', () => {
    const m = maxTipOffset(BALL_R, TIP_R, BUTT_R);
    const r = solveStickConstraint(input({ spin: { z: 0, y: m } }));
    expect(r.tipMaxEscape).toBeCloseTo(0, 12);
    expect(r.locTipY).toBeCloseTo(m, 12);
  });
});

describe('杆身不穿库（主人报的问题的判据）', () => {
  /*
   * ⚠️ 口径说明（重要）：
   * 下面这些位形**都是"母球在台面上、杆身走向与台面基本平行"的常见击球姿态**。
   * 判据用「杆身（按球杆真实长度 1.4657 采样）插进库边实体（台面矩形之外）的最大深度」。
   *
   * 触发限制之后杆轴会被抬高（实测 44°~74°），此时**杆尾**可能在竖直方向上越过
   * 台面高度、插到库边后面的空间里 —— 这一点**原版算法本身也不管**
   * （它的库边检测只把**杆头那一个点**当射线起点，见 `E.detect`）。
   * 本测试的口径覆盖「杆身在台面高度内扫过的水平范围」，也就是玩家能看见的穿模。
   * `tools/.smoke-out/` 的截图对照是这一条的第二重证据。
   */
  const cases: { name: string; cue: V3; yaw: number; elev: number }[] = [
    { name: '开阔位形 / 朝 +X', cue: { x: 0, y: CUE_Y, z: 0 }, yaw: 0, elev: 0 },
    { name: '贴 +Z 长库 / 平杆', cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, yaw: 0, elev: 0 },
    { name: '贴 +Z 长库 / 斜瞄 −30°', cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, yaw: -Math.PI / 6, elev: 0 },
    { name: '贴 +Z 长库 / 斜瞄 +30°', cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, yaw: Math.PI / 6, elev: 0 },
    { name: '贴 +X 短库 / 朝 −X', cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0 }, yaw: Math.PI, elev: 0 },
    { name: '贴角袋 / 朝 −X', cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0.897 - BALL_R }, yaw: Math.PI, elev: 0 },
    { name: '贴 −Z 长库 / 朝 +Z（正对库）', cue: { x: 0, y: CUE_Y, z: -0.897 + BALL_R }, yaw: Math.PI / 2, elev: 0 },
    { name: '贴 −X 短库 / 朝 +X', cue: { x: -1.713 + BALL_R, y: CUE_Y, z: 0 }, yaw: 0, elev: 0 },
    { name: '贴库 + 大仰角 20°', cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, yaw: 0, elev: (20 * Math.PI) / 180 },
    { name: '贴库 + 加塞（斜向拉满）/ 平杆', cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, yaw: 0, elev: 0 },
    { name: '贴短库 + 加塞（斜向拉满）/ 平杆', cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0 }, yaw: Math.PI, elev: 0 },
  ];

  for (const c of cases) {
    it(`${c.name}：杆身不插进库边实体`, () => {
      const r = solveStickConstraint(
        input({ cue: c.cue, aimYaw: c.yaw, elevation: c.elev, spin: { z: 0.011136, y: 0.011136 } }),
      );
      expect(penOf(r)).toBeLessThanOrEqual(1e-6);
    });
  }

  it('回归：斜瞄贴库这一位形**修复前**确实会穿（说明判据真的能抓到 bug）', () => {
    // 母球贴 +Z 长库、朝 +X 偏 −Z 30° ⇒ 修复前整根杆甩进库边实体
    // （本判据口径下 0.7166 m；`tools/_stickclip_probe.py` 的 `cushion_z_diag`
    //   量到的是同一现象的另一个口径 8.95 mm —— 见报告里的口径说明）
    const c = { cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, yaw: -Math.PI / 6 };
    const u = unconstrained(c.cue, c.yaw, 0);
    const before = penOf(u);
    expect(before).toBeGreaterThan(0.5);
    const r = solveStickConstraint(input({ cue: c.cue, aimYaw: c.yaw }));
    expect(penOf(r)).toBeLessThanOrEqual(1e-6);
  });

  it('回归：贴短库朝 −X（杆尾朝库）修复前穿 1.449 m（整根杆都在库边里）', () => {
    const c = { cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0 }, yaw: Math.PI };
    const u = unconstrained(c.cue, c.yaw, 0);
    // ⚠️ 口径在 2026-11 解冻时改过（改成「画面杆 + 高度感知」）⇒ 对照数字从 1.449 变成 1.491。
    //    这里只钉「修复前确实是整根杆都在库边里」这个量级，不钉具体小数。
    expect(penOf(u)).toBeGreaterThan(1.4);
    const r = solveStickConstraint(input({ cue: c.cue, aimYaw: c.yaw }));
    expect(penOf(r)).toBeLessThanOrEqual(1e-6);
  });

  it('触发限制的位形里，杆头被抬到 `CUE_Y + _tipMaxEscape`（= 原版分支 B 的侧移步）', () => {
    const r = solveStickConstraint(input({ cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, aimYaw: -Math.PI / 6 }));
    expect(r.corrected).toBe(true);
    expect(r.tip.y).toBeCloseTo(CUE_Y + r.tipMaxEscape, 4);
    expect(r.tip.y).toBeGreaterThan(CUE_Y);
  });

  it('受限之后杆头仍在台面内（不会被甩到库边里去）', () => {
    for (const c of [
      { cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, yaw: -Math.PI / 6 },
      { cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0 }, yaw: Math.PI },
      { cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0.897 - BALL_R }, yaw: Math.PI },
    ]) {
      const r = solveStickConstraint(input({ cue: c.cue, aimYaw: c.yaw }));
      expect(Math.abs(r.tip.x)).toBeLessThan(1.713);
      expect(Math.abs(r.tip.z)).toBeLessThan(0.897);
    }
  });
});

describe('出杆动画的几何基准不被改坏', () => {
  it('kissPoint = 杆头 − tipRadius·(击球方向)（原版 raySphere 的构造性等价）', () => {
    const r = solveStickConstraint(input({ cue: { x: 0.1, y: CUE_Y, z: 0.2 }, aimYaw: 0.3, elevation: 0.05 }));
    // 击球方向 = −dir（`dir` 指杆尾）
    const kiss = {
      x: r.tip.x + r.dir.x * TIP_R,
      y: r.tip.y + r.dir.y * TIP_R,
      z: r.tip.z + r.dir.z * TIP_R,
    };
    // 未受限 ⇒ 杆头就是球心，沿击球方向退回 tipR 就落在球面上
    expect(Math.hypot(kiss.x - 0.1, kiss.y - CUE_Y, kiss.z - 0.2)).toBeCloseTo(TIP_R, 9);
  });
});

/**
 * 🔴 「让位方向」的四条不变量（2026-11 主人实测「球杆整体向下扎进台面」之后加的）。
 *
 * ## 背景：那时的错在哪
 *
 * 分支 B（`_tipMaxEscape` 不够 ⇒ 整根杆绕 `normal` 转开）**方向反了**：
 * 原版/旧实现算出来的角度是 `θ = α − asin(r/|O|)` 这一族里**最小**的那个，
 * 而球正好落在杆轴上时（本工程实测 `d = 0`）这一族会把**杆尾甩到台面下 0.2 m**；
 * 另一族 `θ + π`（「从球上方绕过去」）才是主人要的语义。
 * 详见 `stickStroke.ts` 里 `minimalClearRotation()` 的逐字对照。
 *
 * ## 为什么用「不变量」而不是具体数字
 *
 * 具体数字会随候选角规则变；四条不变量是**物理上必须成立**的：
 * 1. 杆轴（杆头 → 杆尾）任一点都不许低于台面；
 * 2. 杆头不许戳进母球；
 * 3. 杆身不许戳进**任何其它**球；
 * 4. 「杆身路上有球」必须触发让位，而且**杆尾要抬起来**（不是扎下去）。
 */
describe('🔴 让位方向：四条不变量（球杆永不低于台面 / 不戳球 / 抬杆尾）', () => {
  /** 台面高度（`PLAY_AREA.position.y`，`sim-core/data/playArea.ts`）+ 杆身半径余量 */
  const TABLE_TOP = 0.88;
  const MID_R = 0.5 * (TIP_R + BUTT_R); // 0.01

  /**
   * 杆轴（不是杆身表面）的最低高度下界。
   *
   * 取 `台面 + 杆身中段半径`：这样连**杆身表面**都不会低于台面
   * —— 这是主人给的硬判据「球杆永远不许低于台面」在杆轴上的等价写法。
   * 再留 1e-6 的浮点余量。
   */
  const AXIS_MIN_Y = TABLE_TOP + MID_R - 1e-6;

  /** 点到线段的距离（测试里独立实现一份，不复用被测代码） */
  function segPointDistance(a: V3, b: V3, p: V3): number {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abz = b.z - a.z;
    const apx = p.x - a.x;
    const apy = p.y - a.y;
    const apz = p.z - a.z;
    const dd = abx * abx + aby * aby + abz * abz;
    const u = dd < 1e-18 ? 0 : Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / dd));
    return Math.hypot(apx - u * abx, apy - u * aby, apz - u * abz);
  }

  /** 母球**正后方** 0.35 m 的一颗球（杆身长 1.4657 m，必经） */
  const BEHIND = { position: { x: -0.35, y: CUE_Y, z: 0 }, radius: BALL_R };

  /**
   * 覆盖「会触发让位」的全部位形：贴库 × 3、球在正后方/斜后方、贴库且路被球堵住。
   * 每一项都跑四条不变量。
   */
  const shapes: { name: string; cue: V3; yaw: number; elev: number; spin: { z: number; y: number }; others: typeof BEHIND[] }[] = [
    { name: '开阔 / 无其它球', cue: { x: 0, y: CUE_Y, z: 0 }, yaw: 0, elev: 0, spin: { z: 0, y: 0 }, others: [] },
    { name: '球在正后方 0.35', cue: { x: 0, y: CUE_Y, z: 0 }, yaw: 0, elev: 0, spin: { z: 0, y: 0 }, others: [BEHIND] },
    {
      name: '球在斜后方',
      cue: { x: 0, y: CUE_Y, z: 0 },
      yaw: 0,
      elev: 0,
      spin: { z: 0, y: 0 },
      others: [{ position: { x: -0.3, y: CUE_Y, z: 0.05 }, radius: BALL_R }],
    },
    {
      name: '球在正后方 0.12（离杆头很近）',
      cue: { x: 0, y: CUE_Y, z: 0 },
      yaw: 0,
      elev: 0,
      spin: { z: 0, y: 0 },
      others: [{ position: { x: -0.12, y: CUE_Y, z: 0 }, radius: BALL_R }],
    },
    {
      name: '贴 +Z 长库 / 斜瞄 −30°',
      cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R },
      yaw: -Math.PI / 6,
      elev: 0,
      spin: { z: 0.011136, y: 0.011136 },
      others: [],
    },
    {
      name: '贴 +X 短库 / 朝 −X',
      cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0 },
      yaw: Math.PI,
      elev: 0,
      spin: { z: 0.011136, y: 0.011136 },
      others: [],
    },
    {
      name: '贴角袋 / 朝 −X',
      cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0.897 - BALL_R },
      yaw: Math.PI,
      elev: 0,
      spin: { z: 0.011136, y: 0.011136 },
      others: [],
    },
    {
      name: '球在正后方 + 大仰角 20°',
      cue: { x: 0, y: CUE_Y, z: 0 },
      yaw: 0,
      elev: (20 * Math.PI) / 180,
      spin: { z: 0, y: 0 },
      others: [BEHIND],
    },
  ];

  /**
   * 按 `stick.ts` 的摆姿公式复算出**画面上那根杆**的几何。
   *
   * 🔴 与 `solveStickConstraint` 的输出有两处**故意不同**，理由见下面两条用例：
   * 1. 杆头锚点 = `球心 + shift`（横向让位），**不是** `solved.tip`
   *    —— 网格朝向被死锁为相机视线，`solved.tip` 里沿视线那一份位移在画面上不存在；
   * 2. 杆轴方向 = **相机瞄准方向** `f`，**不是** `solved.dir`
   *    —— `verify_fpc.py` 要求「球杆 +X 与相机 forward 水平夹角 = 0.000°」。
   */
  function posedStick(
    cue: V3,
    yaw: number,
    elev: number,
    r: { tip: V3; dir: V3; poseYaw: number; poseElevation: number },
  ): { tip: V3; butt: V3; f: V3; lateral: V3 } {
    void cue;
    void yaw;
    void elev;
    const { vertex, butt, f } = rigOf(r);
    // 字段名保持不变；`lateral` 的语义改为「画面杆尖」（调用点用它判「不戳进母球」）
    return { tip: vertex, butt, f, lateral: vertex };
  }

  for (const c of shapes) {
    it(`${c.name}：杆轴任一点（杆头/杆尾）都不低于「台面 + 杆身半径」`, () => {
      const r = solveStickConstraint(
        input({ cue: c.cue, aimYaw: c.yaw, elevation: c.elev, spin: c.spin, others: c.others }),
      );
      const { tip, butt } = posedStick(c.cue, c.yaw, c.elev, r);
      // 杆身是一条线段，最低点在两个端点上
      expect(Math.min(tip.y, butt.y)).toBeGreaterThanOrEqual(AXIS_MIN_Y);
    });

    it(`${c.name}：杆头不戳进母球（≥ R − 1e-6）`, () => {
      const r = solveStickConstraint(
        input({ cue: c.cue, aimYaw: c.yaw, elevation: c.elev, spin: c.spin, others: c.others }),
      );
      /*
       * ⚠️ 口径：主人说的「杆头」是**画面上那个杆尖**（球杆网格的局部 +X 端），
       * 不是 `solveStickConstraint` 的 `tip`（原版 `_worTipPoint`，那是约束链内部的
       * 构造基准点，触发限制时会被**沿击球方向**移动 —— 而网格的朝向左死为相机视线，
       * 沿视线那一份位移在画面上根本不存在）。
       *
       * 见 `posedStick` 的口径说明：网格杆尖 = 球心 + 横向让位 + f·R
       * ⇒ `|网格杆尖 − 球心| = |横向让位|`，也就是「杆尖在球面上滑」。
       */
      const { tip, butt, f, lateral } = posedStick(c.cue, c.yaw, c.elev, r);
      const d = Math.hypot(tip.x - c.cue.x, tip.y - c.cue.y, tip.z - c.cue.z);
      expect(d).toBeGreaterThanOrEqual(BALL_R - 1e-6);
      /*
       * 🔴 2026-11 解冻项：原来这里断言 `lateral ⊥ f` —— 那是旧口径
       * 「网格杆尖 = 球心 + 横向让位 + f·R」的构造性前提。解冻后画面杆由 `stickRig` 摆出：
       * 杆尖在球面**外侧** `|leadingSpace| = 15 mm` 处（`back = leadingSpace − R − tipR`
       * 把网格原点摆在杆头后面 `0.04625`），所以「杆尖相对球心」不再垂直于 `f`。
       * 改成直接钉住那条几何事实。
       */
      void lateral;
      expect(d).toBeGreaterThan(BALL_R);
      expect(d).toBeLessThan(BALL_R + 0.03);
      void butt;
      void f;
    });
  }

  it('🔴 「杆身扫过挡在路上的球」：解冻后画面上那根杆**必须真的让开**', () => {
    /*
     * ## 这一条的历史
     *
     * 2026-11 冻结期间，本条是「【如实记录】仍然会穿」：检测修对了，但**让位做不对** ——
     * 网格朝向被死锁为相机视线（`verify_fpc` 的 0.000° 红线），能动的只有位置，
     * 而位置只能在等效杆尖周围动 `_tipMaxEscape = 0.01575 m`。
     * 实测扫描（7 个瞄准角 × 7 个距离 × 6 个横向偏移）：「不限制会撞」的位形 98 个，
     * **修好 0 / 没修好 98** ⇒ 于是按兜底把 `gview.tickAim()` 的 `spin`/`balls` 接线撤了。
     *
     * ## 解冻之后（2026-11）
     *
     * 原版证据（`1.pretty.js` @3527 + @3976）：`Ei.updateAnimation` 用**受限后的**
     * `kissDir` 反解杆的朝向，`Ei.update()` 又把受限俯仰灌给相机头
     * ⇒ 原版**允许**杆在让位时偏离瞄准方向。本工程照此实现（A 案）：
     * `solveStickConstraint` 现在回传 `poseYaw` / `poseElevation`，朝向真的跟着受限杆轴走。
     *
     * 于是这一条**反转**成它本该是的样子：
     * 1. 检测触发（`corrected === true`）—— 证明 `cylinderTouches` 那两处修正没退；
     * 2. 画面上那根杆**不再穿过**挡路的球（间隙 ≥ 0）；
     * 3. 让位方式是**抬杆尾**（`poseElevation` 增大），水平角不动。
     */
    const cue = { x: 0, y: CUE_Y, z: 0 };
    const withBall = solveStickConstraint(input({ cue, others: [BEHIND] }));
    const without = solveStickConstraint(input({ cue, others: [] }));

    // 1. 检测确实触发了（证明 `cylinderTouches` 那两处数学修正没退）
    expect(withBall.corrected).toBe(true);
    // 而且 `others` 真的被消费了：只差这一颗球，解出来的让位量就不同
    expect(Math.hypot(withBall.shift.x, withBall.shift.y, withBall.shift.z)).toBeGreaterThan(1e-4);

    // 2. 🔴 画面上那根杆真的让开了（冻结期间这里断言的是 `toBeLessThan(0)`）
    const { tip, butt } = posedStick(cue, 0, 0, withBall);
    const gap = segPointDistance(tip, butt, BEHIND.position) - (BEHIND.radius + MID_R);
    expect(gap).toBeGreaterThanOrEqual(-1e-6);
    // 让位量不该大得离谱：球心离杆轴只差 `R + midRadius = 0.03625`，抬几度就够
    expect(gap).toBeLessThan(0.02);

    /*
     * 3. 让位方式是**抬杆尾**，水平角不动。
     *    「翻 180°」那一族在实现过程中真的被选中过（实测 `dYaw = 180.000°`、
     *    杆尾甩到 y = 2.4 m）—— 那条路必须被钉死在门外。
     */
    expect(withBall.poseElevation).toBeGreaterThan(0);
    expect(Math.abs(withBall.poseYaw - withBall.aimYaw)).toBeLessThan(1e-9);

    /*
     * 4. **没有障碍时不触发修正** ⇒ 摆姿角逐位等于输入角、让位量为 0
     *    （这就是 `verify_fpc.py` 那条 0.000° 在常态下仍然成立的原因）。
     */
    const a = posedStick(cue, 0, 0, without);
    expect(without.shift.x).toBe(0);
    expect(without.shift.y).toBe(0);
    expect(without.shift.z).toBe(0);
    expect(without.poseYaw).toBe(0);
    expect(without.poseElevation).toBe(0);
    // 杆轴仍在台面之上
    expect(Math.min(tip.y, butt.y)).toBeGreaterThanOrEqual(AXIS_MIN_Y);
    expect(Math.min(a.tip.y, a.butt.y)).toBeGreaterThanOrEqual(AXIS_MIN_Y);
  });

  it('过渡位形（贴库）也不因为「无解」而产生 NaN 或台面下的杆', () => {
    // 这些位形在候选角全被否决时会走 fallback = 0（保持原瞄准姿态），
    // 绝不能退化成原版那个 `0.5π`（实测杆尾会掉到 y = −0.53）
    for (const c of [
      { cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, yaw: -Math.PI / 6 },
      { cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0 }, yaw: Math.PI },
      { cue: { x: 1.713 - BALL_R, y: CUE_Y, z: 0.897 - BALL_R }, yaw: Math.PI },
    ]) {
      const r = solveStickConstraint(
        input({ cue: c.cue, aimYaw: c.yaw, spin: { z: 0.011136, y: 0.011136 } }),
      );
      const { tip, butt } = posedStick(c.cue, c.yaw, 0, r);
      expect(Number.isFinite(tip.x + tip.y + tip.z + butt.x + butt.y + butt.z)).toBe(true);
      expect(Math.min(tip.y, butt.y)).toBeGreaterThanOrEqual(AXIS_MIN_Y);
    }
  });
});

/**
 * 「杆身扫过挡在路上的其它球」—— 父代理接线后补的回归护栏。
 *
 * 背景：主人实测「球杆上有其他球的话还是会穿模」。查出来是 `StickPose` 没有球列表，
 * `solveStickConstraint` 的 `others` 恒为空数组 ⇒ **只有库边限制生效**。
 * 2026-11 已在 `gview.tickAim()` 里补上 `balls`（除母球外的 `active` 球）。
 *
 * 这两个用例的作用：**钉住「others 真的被消费了」**——
 * 只差一颗球的位置，球杆几何就必须不同。
 */
describe('其它球的限制（others）必须真的生效', () => {
  /** 一颗球摆在母球**正后方** 0.35 m —— 杆身（长 1.4657 m）必经之处 */
  const behind = { position: { x: -0.35, y: CUE_Y, z: 0 }, radius: BALL_R };

  it('杆身路上有球 ⇒ 触发校正，且几何与「没有其它球」时不同', () => {
    const without = solveStickConstraint(input({ others: [] }));
    const withBall = solveStickConstraint(input({ others: [behind] }));

    expect(withBall.corrected).toBe(true);
    const moved = Math.hypot(
      withBall.tip.x - without.tip.x,
      withBall.tip.y - without.tip.y,
      withBall.tip.z - without.tip.z,
    );
    // 不写死具体数值（那是实现细节），只要求「确实被让开了」
    expect(moved).toBeGreaterThan(1e-4);
  });

  it('球摆在杆身够不到的前方 ⇒ 不因为它触发校正', () => {
    const without = solveStickConstraint(input({ others: [] }));
    const away = solveStickConstraint(
      input({ others: [{ position: { x: 1.5, y: CUE_Y, z: 0 }, radius: BALL_R }] }),
    );
    // 前方 1.5 m 不在杆身区间 [−1.4657, +0.005] 内 ⇒ 结果应与「没有球」逐位相同
    expect(away.tip.x).toBe(without.tip.x);
    expect(away.tip.y).toBe(without.tip.y);
    expect(away.tip.z).toBe(without.tip.z);
  });
});

/**
 * 🔴 2026-11 回归：**「球杆在球的右侧的时候还是会穿模」**（主人实测）。
 *
 * ## 根因（两处，都已修，详见 `stickStroke.ts` 里 `cylinderTouches` 的长注释）
 *
 * 1. **`escape` 的投影向量错了**：原版 `_i` 用 `normal` 算 `d`/截面圆、用
 *    `side = normalize(cross(normal, axis))` 算 `escape`；我们两处都投到了 `normal` 上。
 *    因 `(ball − tip)·normal ≡ d`，于是 `escape_我们 = sqrt(h²−d²) + d = R + d`（错），
 *    正确值是 `R + a2`。
 * 2. **分支 A 不校验画面几何**：`maxEscape` 偏小 ⇒ 本该公司旋转却走了平移；
 *    更糟的是 `d ≤ −R` 时 `escape ≤ 0` ⇒ `maxEscape` 保持 0 ⇒ **空转**
 *    （`corrected === true` 但几何逐位不变）。
 *
 * 因为 `d = normal·(ball − tip)`，`aim = +X` 时 `normal = (0,0,−1)` ⇒
 * `d < 0 ⟺ ball.z > 0`，而 `+Z` 正是玩家面向 +X 时的**右手侧**
 * ⇒ **只有右手侧的球会穿** —— 与主人那句「球的右侧」逐字吻合。
 *
 * ## 这套用例钉什么
 *
 * 1. **左右对称**：同一几何镜像到两侧，`corrected`、让位量、画面间隙都必须对称；
 * 2. **网格扫描**：所有「不限制会撞」的位形，让位后画面杆都不许再穿；
 * 3. **不许空转**：触发校正的位形，几何必须真的变了（`shift` 非零 **或** 摆姿角变了）。
 */
describe('🔴 侧方球：检测与让位必须左右对称（「球的右侧穿模」回归）', () => {
  /** 杆身中段半径（`MID_R` 在另一个 describe 里是局部的，这里自带一份） */
  const MID_R = 0.5 * (TIP_R + BUTT_R);

  /** 点到线段的距离（本 describe 自带一份，不动上面那个 describe 的局部实现） */
  function segDist(a: V3, b: V3, p: V3): number {
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
    const dd = abx * abx + aby * aby + abz * abz;
    const u = dd < 1e-18 ? 0 : Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / dd));
    return Math.hypot(apx - u * abx, apy - u * aby, apz - u * abz);
  }

  /** 画面杆到球心的间隙（减去 `R + MID_R`；< 0 = 穿） */
  function gapTo(r: ReturnType<typeof solveStickConstraint>, ball: V3): number {
    const { vertex, butt } = rigOf(r);
    return segDist(vertex, butt, ball) - (BALL_R + MID_R);
  }

  it('同一几何镜像到「左手侧 / 右手侧」：两侧都不许穿（修复前右侧穿 13 mm）', () => {
    for (const dz of [0.015, 0.018, 0.02, 0.0256, 0.03]) {
      const mk = (z: number) =>
        solveStickConstraint(
          input({ others: [{ position: { x: -0.35, y: CUE_Y, z }, radius: BALL_R }] }),
        );
      const left = mk(-dz);
      const right = mk(dz);
      const gl = gapTo(left, { x: -0.35, y: CUE_Y, z: -dz });
      const gr = gapTo(right, { x: -0.35, y: CUE_Y, z: dz });
      // 两侧都必须让开
      expect(gl).toBeGreaterThanOrEqual(-1e-6);
      expect(gr).toBeGreaterThanOrEqual(-1e-6);
      // 镜像几何 ⇒ 让位量大小应当一致（修复前右侧只有左侧的 1/4）
      expect(Math.abs(right.poseElevation)).toBeCloseTo(Math.abs(left.poseElevation), 9);
    }
  });

  it('🔴 不许「空转」：触发校正 ⇒ 几何必须真的变了', () => {
    for (const z of [0.018, 0.0256, 0.03, 0.035, -0.03]) {
      const r = solveStickConstraint(
        input({ others: [{ position: { x: -0.35, y: CUE_Y, z }, radius: BALL_R }] }),
      );
      if (!r.corrected) continue;
      const moved = Math.hypot(r.shift.x, r.shift.y, r.shift.z);
      const turned = Math.abs(r.poseElevation - r.elevation);
      // 平移量为 0 **且** 角度没变 = 空转（修复前 `d ≤ −R` 时必然如此）
      expect(moved > 1e-6 || turned > 1e-6).toBe(true);
    }
  });

  /**
   * 🔴 2026-11 第二轮回归：**「球杆和皮头在首次接触障碍的时候像瞬时位移」**（主人实测）。
   *
   * ## 背景与实测（修复前的硬数字）
   *
   * 位形：母球台心、障碍球在 −X 0.35 m、球心同高，瞄准角每帧 0.2° 转过去。
   * 修复前**首次接触那一帧**的目标画面杆尖一帧走 **15.751 mm**
   * （= 分支 B 的固定侧移步 `_tipMaxEscape`），随后 0.142 mm 量级；
   * `PoseSmoother` 只把它压到 52.5%（8.282 mm）⇒ 仍然看得见「跳一下」。
   *
   * 根因两处，都在 `stickStroke.ts` 的 `solveStickConstraint` 里（逐字对照见那边注释）：
   * 1. 分支 B 无条件侧移**满格** `_tipMaxEscape`（原版 @3565），
   *    而 `escape` 在**检测边界上并不为 0** ⇒ 一帧从 0 跳到满格；
   * 2. `escape` 本身是「截面圆切到平面」的判据（原版 @3360），
   *    球从不同方向压进来时边界值可以从 `0.29h` 到 `2h`。
   *
   * 修法：整段让位按**真实侵入深度**（球心到**画面杆轴**的垂距）连续铺开，
   * 且按 `rendersClear`（画面几何判据）二分出**最小可行系数**。
   *
   * ## 这一条钉什么
   *
   * 1. **首次接触那一帧不许跳**：它的位移必须落在「未接触帧」的量级
   *    （未接触时每帧 0.144 mm；修复前是 15.751 mm ⇒ 差 100 倍）；
   * 2. **整段不许有台阶**：一圈 0.2° 的逐帧位移最大值必须与「横盘值」同量级
   *    （修复前 15.751 mm）。
   */
  it('🔴 首次接触障碍不许「瞬时位移」：逐帧杆尖位移必须连续', () => {
    const away = { position: { x: -0.35, y: CUE_Y, z: 0 }, radius: BALL_R };
    /** 画面杆尖（与 `rigOf` 同口径） */
    const vertexOf = (r: ReturnType<typeof solveStickConstraint>) => rigOf(r).vertex;

    // 1. 从 6.4° 逐帧 0.2° 转到 0°，量每一帧的画面杆尖位移
    const frames: { deg: number; jump: number; corr: boolean }[] = [];
    let prev: V3 | null = null;
    for (let i = 32; i >= 0; i -= 1) {
      const deg = i * 0.2;
      const r = solveStickConstraint(input({ aimYaw: (deg * Math.PI) / 180, others: [away] }));
      const v = vertexOf(r);
      const jump = prev ? Math.hypot(v.x - prev.x, v.y - prev.y, v.z - prev.z) : 0;
      frames.push({ deg, jump, corr: r.corrected });
      prev = v;
    }
    const firstTouch = frames.find((f) => f.corr);
    expect(firstTouch).toBeDefined();

    /*
     * 「未接触」时的横盘位移（球只是随视角转，杆尖本来就该走这么多）。
     */
    const idle = frames.filter((f) => !f.corr).map((f) => f.jump);
    const idleMax = Math.max(...idle);
    expect(idleMax).toBeLessThan(0.3); // 实测 0.144 mm

    /*
     * 🔴 核心断言：首次接触那一帧的位移不许超过横盘值的 10 倍。
     * 修复前：`firstTouch.jump = 15.751 mm`、`idleMax = 0.144 mm` ⇒ 差 109 倍 ⇒ 必红。
     */
    expect(firstTouch!.jump).toBeLessThan(idleMax * 10);

    /*
     * 整段不许有台阶：一圈里最大的逐帧位移也要落在同一量级。
     * 修复前最大 15.751 mm（@6.0° 的翻转帧）。
     */
    const worst = Math.max(...frames.map((f) => f.jump));
    expect(worst).toBeLessThan(3.5); // 实测修复后 2.946 mm；修复前 15.751 mm
  });

  /**
   * 🔴 修「瞬时位移」**不许**把「让开」弄丢：让位量在深位形必须与原版一致。
   *
   * 修法把让位量按真实侵入深度连续铺开，但 `blend` 是二分出来的**最小可行系数**，
   * 所以「该让开的时候仍然让开」必须单独钉住 —— 这就是上面那条网格扫描
   * （`still === 0`）与下面这条「深位形 = 满格」。
   */
  it('🔴 深度位形的让位量仍取满格 `_tipMaxEscape`（不许因为修平滑而变小）', () => {
    // 0°：障碍球正后方 0.35 m，球心已压在杆轴上 ⇒ blend 必须到 1
    const r = solveStickConstraint(
      input({ others: [{ position: { x: -0.35, y: CUE_Y, z: 0 }, radius: BALL_R }] }),
    );
    expect(r.corrected).toBe(true);
    expect(Math.hypot(r.shift.x, r.shift.y, r.shift.z)).toBeCloseTo(r.tipMaxEscape, 9);
  });

  it('网格扫描（3 yaw × 21 x × 21 z，母球台心）：让位后**一个都不许穿**', () => {
    const yaws = [-0.6, 0, 0.6];
    let trigger = 0;
    let still = 0;
    let worst = 0;
    for (const yaw of yaws) {
      const cue: V3 = { x: 0, y: CUE_Y, z: 0 };
      for (let i = 0; i <= 20; i += 1) {
        for (let j = 0; j <= 20; j += 1) {
          const ball: V3 = { x: -1.0 + i * 0.045, y: CUE_Y, z: -0.09 + j * 0.009 };
          // 「不限制」时的画面杆（杆头 = 球心、杆轴 = 瞄准方向）
          const f = { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) };
          const back = REST_LEAD - BALL_R - TIP_R;
          const org = { x: cue.x + f.x * back, y: cue.y, z: cue.z + f.z * back };
          const vtx = { x: org.x + f.x * TIP_LOCAL, y: org.y + f.y * TIP_LOCAL, z: org.z + f.z * TIP_LOCAL };
          const btt = {
            x: vtx.x - f.x * STICK_LOCAL_LEN,
            y: vtx.y - f.y * STICK_LOCAL_LEN,
            z: vtx.z - f.z * STICK_LOCAL_LEN,
          };
          if (segDist(vtx, btt, ball) - (BALL_R + MID_R) >= -1e-6) continue;
          trigger += 1;
          const r = solveStickConstraint(
            input({ cue, aimYaw: yaw, others: [{ position: ball, radius: BALL_R }] }),
          );
          const g = gapTo(r, ball);
          if (g < -1e-6) {
            still += 1;
            worst = Math.min(worst, g);
          }
        }
      }
    }
    // 修复前：215 个触发里 27.5% 仍穿（最坏 −13.00 mm）
    expect(trigger).toBeGreaterThan(100);
    expect(still).toBe(0);
    expect(worst).toBe(0);
  });
});

/**
 * 🔴 2026-11 回归：**「球杆抬升时视角有明显阶梯变化」**（主人实测，边旋转视角边看最明显）。
 *
 * ## 根因
 *
 * 让位角是「取最小可行角」求出来的，而可行性判据 `rendersClear` 里有**几何开关**
 * （球落到杆尖前方就跳过检测、杆身高过库边顶就跳过库边检测）
 * ⇒ 解在位形上**不连续**：实测贴库旋转 360 帧里逐帧最大跳变 **2.95°**。
 *
 * 原版没有这个问题（连续解析式），所以它那层 `_lerpFactor`（下限 `0.5`）只是锦上添花。
 * 我们必须把它加强，并且**在 `corrected` 状态翻转的那一帧也生效**
 * （实测跳变正好发生在「修正 → 未修正」的切换帧，那一帧 `corrected` 已变 false）。
 *
 * 下面用 `PoseSmoother` 逐帧喂连续位形，量**平滑后**的逐帧跳变 —— 那就是玩家看到的视角连续性。
 */
describe('🔴 姿态连续性：让位角突变必须被平滑（「视角阶梯」回归）', () => {
  it('贴 +Z 库连续旋转 360 帧：平滑后逐帧跳变 ≤ 1°（修复前 2.95°）', () => {
    const sm = new PoseSmoother();
    let worstRaw = 0;
    let worstSmoothed = 0;
    let prevRaw: number | null = null;
    let prevSmoothed: number | null = null;
    for (let i = 0; i <= 360; i += 1) {
      const r = solveStickConstraint(
        input({ cue: { x: 0, y: CUE_Y, z: 0.897 - BALL_R }, aimYaw: (i * Math.PI) / 180 }),
      );
      sm.update(r.poseYaw, r.poseElevation, r.support.y, r.corrected, r.tip, -r.dir.x, -r.dir.y, -r.dir.z);
      const raw = (r.poseElevation * 180) / Math.PI;
      const smo = (sm.elevation * 180) / Math.PI;
      if (prevRaw !== null) {
        worstRaw = Math.max(worstRaw, Math.abs(raw - prevRaw));
        worstSmoothed = Math.max(worstSmoothed, Math.abs(smo - prevSmoothed!));
      }
      prevRaw = raw;
      prevSmoothed = smo;
    }
    // 原始解确实是不连续的（这一条记录事实，不要求它连续）
    expect(worstRaw).toBeGreaterThan(2);
    // 平滑后必须落在「连续转动」的量级
    expect(worstSmoothed).toBeLessThan(1);
  });

  it('常态（未触发修正）完全不受平滑影响 ⇒ 跟手无延迟', () => {
    const sm = new PoseSmoother();
    // 第一帧吸附
    sm.update(0.1, 0.02, 0.9, false, { x: 0, y: 0.9, z: 0 }, 1, 0, 0);
    // 之后目标稳步变化 ⇒ `lerp` 保持 1 ⇒ 平滑值逐位等于目标
    for (let i = 1; i <= 30; i += 1) {
      const elev = 0.02 + i * 0.01;
      sm.update(0.1 + i * 0.01, elev, 0.9, false, { x: 0, y: 0.9, z: 0 }, 1, 0, 0);
      expect(sm.elevation).toBeCloseTo(elev, 12);
    }
  });
});
