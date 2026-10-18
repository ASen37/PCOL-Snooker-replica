/**
 * **接触精度量表**（阶段 0：只测量，不改物理）。
 *
 * ## 为什么需要它
 *
 * 2026-11 主人报「母球贴目标球时，目标球轨迹范围会突然变大、随力度/视角跳变」。
 * 排查发现根因不在显示层，而在**接触时刻被量化**：
 *
 * | | 原版（`1.pretty.js` @7792） | 本工程（现状） |
 * |---|---|---|
 * | 一步怎么走 | **TOI 循环**：只推进到最早接触时刻，在零穿透处求解，再走剩余时间 | **均匀子步细分**（`CcdPlanner`，单份位移 ≤ 0.5R） |
 * | 接触时球在哪 | **精确接触点**（浮点级） | 子步**末尾**，已侵入 ≤11 mm |
 * | `p1`（撞击点） | 连续可微 | 量化到 ≈11 mm ⇒ 接触法线误差十几度 |
 *
 * 实测（主人两台机器的快照）：瞄准角差 **0.5°**，`p1` 理论只该动 `|p1−p0|·Δθ = 1.01 mm`，
 * 实际动了 **11.0 mm（10.9 倍）**；`targetVSq` 从 0.286 跳到 1.817（6.4 倍）。
 *
 * ## 这个文件做什么（阶段 0 的全部职责）
 *
 * 1. **扫描瞄准角**，对每个角度跑一次 `World.predict()`；
 * 2. 与**解析 ghost**对比：`ghost = 目标球心 − u(出杆方向) · 2R`（这是接触点的物理真值）；
 * 3. 输出三个连续性指标：`p1` 的**二阶差分**（跳变的直接度量）、目标球方向的变化、
 *    `targetVSq` 的相对波动；
 * 4. 把当前基线**钉成宽松断言**（不许穿隧、`p1` 误差不许超过一个子步），
 *    并打印完整表格 —— 阶段 1 上 TOI 之后，这里会**收紧**到亚毫米。
 *
 * ⚠️ 本文件**不修改任何产品代码**：它只调用公开的 `World.predict()`。
 */
import { describe, expect, it } from 'vitest';
import meshJson from '../../../../assets/config/tiger-club-sno-rgb.json';
import { getParams } from '../../src/params.js';
import type { CollisionMeshJson } from '../../src/physics/meshLoader.js';
import { createWorld } from '../../src/physics/setup.js';
import { buildStrokeVars } from '../../src/shot.js';

const MESH = meshJson as CollisionMeshJson;
const R = getParams().ball.radius;
const STEP = getParams().solver.stepSize;

/** 一次预测里我们关心的接触量 */
interface Sample {
  /** 瞄准角（弧度） */
  yaw: number;
  /** `|p1 − p0|`（母球到撞击点） */
  reach: number;
  /** `p1` 与解析 ghost 的距离（米） */
  ghostErr: number;
  /** 目标球出射方向（单位向量，水平） */
  targetDir: { x: number; z: number };
  /** 目标球末速度平方（决定「轨迹范围」长度 `min(.5·vSq, .4)`） */
  targetVSq: number;
  /** 扇形张开系数 `1 − cos(母球方向, 目标球方向)` */
  open: number;
  /** 撞击发生在第几个物理步内（`stepsRun` 诊断） */
  stepAtImpact: number;
}

/**
 * 造一个「母球 + 一颗目标球」的世界（其余球全部停用）。
 *
 * 母球放在 `cue`，目标球放在 `target`；两球都在台面高度。
 */
function makeTwoBallWorld(
  cueX: number,
  cueZ: number,
  targetX: number,
  targetZ: number,
): { world: ReturnType<typeof createWorld>; cue: ReturnType<typeof createWorld>['balls'][number] } {
  const world = createWorld({ mesh: MESH });
  const tableY = 0.88; // 台面高度（与 `PLAY_AREA.position.y` 一致）
  const cue = world.balls[0];
  const target = world.balls.find((b) => b.number === 4);
  if (!target) throw new Error('缺少 4 号球（用作目标）');

  // 其余球停用：预测只关心母球与目标球（与原版 `onImpact` 之后停用其他球同理）
  for (const b of world.balls) if (b !== cue && b !== target) world.inactivateBall(b);

  world.placeBall(cue, cueX, tableY + R, cueZ);
  world.placeBall(target, targetX, tableY + R, targetZ);
  return { world, cue };
}

/** 跑一次预测并抽出接触量 */
function sample(yaw: number, power = 0.5): Sample {
  // 母球在 (−1.04, −0.145)（原版 D 区开球点），目标球在 (−1.04, 0) —— 正是主人快照的位形
  const { world, cue } = makeTwoBallWorld(-1.04, -0.145, -1.04, 0);
  const target = world.balls.find((b) => b.number === 4)!;
  const ctx = world.predict(
    cue,
    buildStrokeVars(cue, { aimYaw: yaw, aimPitch: 0, power, sideSpin: 0, verticalSpin: 0 }),
  );

  const p0 = ctx.p0;
  const p1 = ctx.p1;
  const reach = Math.hypot(p1.x - p0.x, p1.z - p0.z);

  /*
   * 解析 ghost = **射线与「目标球膨胀 2R」圆的交点**（精确解，不是正碰近似）。
   *
   * 母球球心沿 `u` 走，接触条件是 `|C − T| = 2R`：
   * ```ts
   * s  = (T − P0)·u                     // 最近接近点在射线上的位置
   * h² = |T − P0|² − s²                 // 垂直偏移（h > 2R ⇒ 打不到）
   * t* = s − sqrt(4R² − h²)             // 首次接触的射线参数
   * ghost = P0 + t*·u
   * ```
   * ⚠️ `T − 2R·u` 只在**正碰**时才等于 ghost（之前那版就这么写错了，导致
   *    `ghostErr` 里混进了垂直偏移，最大值 72 mm 全是那个错误）。
   */
  const ux = Math.cos(yaw);
  const uz = Math.sin(yaw);
  const dx = target.position.x - p0.x;
  const dz = target.position.z - p0.z;
  const s = dx * ux + dz * uz;
  const hSq = Math.max(0, dx * dx + dz * dz - s * s);
  const disc = 4 * R * R - hSq;
  // 打不到（h > 2R）时给 NaN，调用方自己跳过
  const ghostT = disc > 0 ? s - Math.sqrt(disc) : Number.NaN;
  const ghostErr = Number.isFinite(ghostT) ? Math.abs(reach - ghostT) : Number.NaN;

  const vx = ctx.impactV1.x;
  const vz = ctx.impactV1.z;
  const vn = Math.hypot(vx, vz) || 1;

  // 目标球出射方向 = p2 → target（与 `aimOverlay` 的第 [4] 段同口径）
  const tx = ctx.target.x - ctx.p2.x;
  const tz = ctx.target.z - ctx.p2.z;
  const tn = Math.hypot(tx, tz) || 1;
  const dot = (vx / vn) * (tx / tn) + (vz / vn) * (tz / tn);

  return {
    yaw,
    reach,
    ghostErr,
    targetDir: { x: tx / tn, z: tz / tn },
    targetVSq: ctx.targetVSq,
    open: 1 - Math.max(-1, Math.min(1, dot)),
    stepAtImpact: ctx.stepAtImpact,
  };
}

/** 扫描一段瞄准角 */
function sweep(fromDeg: number, toDeg: number, stepDeg: number, power = 0.5): Sample[] {
  const out: Sample[] = [];
  for (let d = fromDeg; d <= toDeg + 1e-9; d += stepDeg) {
    out.push(sample((d * Math.PI) / 180, power));
  }
  return out;
}

/** `p1` 的二阶差分（米）：**跳变的直接度量**，平滑时为二阶小量 */
function secondDiffOfReach(samples: readonly Sample[]): number[] {
  const out: number[] = [];
  for (let i = 1; i + 1 < samples.length; i++) {
    out.push(Math.abs(samples[i + 1].reach - 2 * samples[i].reach + samples[i - 1].reach));
  }
  return out;
}

/** 相邻两帧目标球方向的夹角（度）——「扇形方向跳变」的度量 */
function dirJumps(samples: readonly Sample[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1].targetDir;
    const b = samples[i].targetDir;
    const cos = Math.max(-1, Math.min(1, a.x * b.x + a.z * b.z));
    out.push((Math.acos(cos) * 180) / Math.PI);
  }
  return out;
}

const fmt = (v: number, digits = 3): string => v.toFixed(digits);

describe('接触精度量表（阶段 0 基线）', () => {
  it('两球正碰：p1 与解析 ghost 的误差（现状 = 子步量化级）', () => {
    // 正碰：瞄准从母球指向目标球（−x 侧 → +z 方向）
    const yaw = Math.atan2(0 - -0.145, -1.04 - -1.04); // = π/2（朝 +z）
    const s = sample(yaw);
    console.info(
      `\n[正碰] yaw=${fmt((s.yaw * 180) / Math.PI, 2)}° |p1−p0|=${fmt(s.reach * 1000, 2)} mm ` +
        `ghostErr=${fmt(s.ghostErr * 1000, 2)} mm targetVSq=${fmt(s.targetVSq)} open=${fmt(s.open)} ` +
        `stepAtImpact=${s.stepAtImpact}`,
    );
    // ✅ 阶段 1 验收：TOI 处零穿透 ⇒ 误差亚 0.1 mm（阶段 0 基线是 7.13 mm）
    expect(s.ghostErr).toBeLessThan(1e-4);
    // 不许穿隧：撞击点必须在母球起点与目标球之间（不许越过目标球）
    expect(s.reach).toBeGreaterThan(0);
    expect(s.reach).toBeLessThan(Math.hypot(-1.04 - -1.04, 0 - -0.145));
  });

  it('0.5° 扫描（= 主人两次快照的角度差）：p1 二阶差分与 targetVSq 波动', () => {
    const samples = sweep(105, 111, 0.5);
    const d2 = secondDiffOfReach(samples);
    const jumps = dirJumps(samples);
    const vsq = samples.map((s) => s.targetVSq);
    const vsqMin = Math.min(...vsq);
    const vsqMax = Math.max(...vsq);

    console.info('\n[0.5° 扫描]');
    for (const s of samples) {
      console.info(
        `  yaw=${fmt((s.yaw * 180) / Math.PI, 2)}°  reach=${fmt(s.reach * 1000, 1)} mm  ` +
          `ghostErr=${fmt(s.ghostErr * 1000, 1)} mm  targetVSq=${fmt(s.targetVSq)}  ` +
          `open=${fmt(s.open)}  dir=(${fmt(s.targetDir.x, 3)}, ${fmt(s.targetDir.z, 3)})`,
      );
    }
    console.info(
      `  二阶差分 max=${fmt(Math.max(...d2) * 1000, 2)} mm · ` +
        `相邻方向跳变 max=${fmt(Math.max(...jumps), 1)}° · ` +
        `targetVSq ${fmt(vsqMin)}..${fmt(vsqMax)}（${fmt(vsqMax / Math.max(vsqMin, 1e-9), 1)}×）`,
    );

    // 阶段 0：只钉「物理上必须成立」的东西
    for (const s of samples) {
      expect(Number.isFinite(s.targetVSq)).toBe(true);
      expect(s.open).toBeGreaterThanOrEqual(0);
      expect(s.open).toBeLessThanOrEqual(1.0000001);
    }
    /*
     * 阶段 1：接触点已经连续（每个 0.5° 档位的 `reach` 都不再重复）。
     *
     * ⚠️ 0.5° 采样下「方向跳变 6°」是**真实物理**（薄球的出射方向本来就随切角变化很快），
     *    不是量化 —— 连续性的判据看下面的 0.1° 细扫。
     */
    const uniqueReach = new Set(samples.map((s) => s.reach.toFixed(6)));
    expect(uniqueReach.size).toBe(samples.length);
    for (const s of samples) expect(s.ghostErr).toBeLessThan(2e-4);
  });

  it('0.1° 细扫：连续性指标（阶段 1 的验收基准）', () => {
    const samples = sweep(107.5, 108.5, 0.1);
    const d2 = secondDiffOfReach(samples);
    const jumps = dirJumps(samples);
    console.info(
      `\n[0.1° 细扫] ${samples.length} 点 · p1 二阶差分 max=${fmt(Math.max(...d2) * 1000, 2)} mm · ` +
        `方向跳变 max=${fmt(Math.max(...jumps), 1)}° · ` +
        `ghostErr max=${fmt(Math.max(...samples.map((s) => s.ghostErr)) * 1000, 1)} mm`,
    );
    expect(samples.length).toBeGreaterThan(8);
    /*
     * ✅ 阶段 1 验收（量表的**核心判据**）：
     *   - 倾斜点误差 ≤ 0.1 mm（阶段 0：10.9 mm 锯齿）
     *   - 二阶差分 ≤ 0.2 mm（阶段 0：10.88 mm）
     *   - 相邻方向跳变 ≤ 0.5°（阶段 0：11.3°）
     */
    expect(Math.max(...samples.map((s) => s.ghostErr))).toBeLessThan(1e-4);
    expect(Math.max(...d2)).toBeLessThan(2e-4);
    expect(Math.max(...jumps)).toBeLessThan(0.5);
  });

  it('确定性与不变量：同参数两次预测逐位一致；撞击点不越界', () => {
    const a = sample((108 * Math.PI) / 180);
    const b = sample((108 * Math.PI) / 180);
    expect(b.reach).toBe(a.reach);
    expect(b.ghostErr).toBe(a.ghostErr);
    expect(b.targetVSq).toBe(a.targetVSq);
    // 量化粒度不可能是负的，且不会超过一步的位移
    const maxStepTravel = 4 * STEP; // 留给「撞前速度」的余量
    expect(a.ghostErr).toBeLessThan(maxStepTravel);
  });
});
