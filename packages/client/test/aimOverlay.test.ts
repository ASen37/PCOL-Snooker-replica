/**
 * 瞄准辅助线（`view/aimOverlay.ts`）的**纯逻辑**单元测试。
 *
 * ⚠️ 这里只测**不碰 GPU** 的部分：图集 UV、5 段的尺寸/顶点 z/半宽、扇形张开系数、
 *    `syncPrediction` 的分段算术、颜色常量。真的创建纹理/材质/网格要 WebGL，
 *    本工程一律不写那种单元测试（见 `test/setup/babylonStub.ts`），
 *    改由浏览器探针（`tools/verify_fpc.py` 的案例 + 报告里的截图）验证。
 *
 * 期望值全部来自 `reverse/bundles/1.chunk.js` 的原版代码（各条注释里给了行内引用），
 * 手算一遍后钉死——这样将来谁改了公式，测试会立刻红。
 */
import { describe, expect, it } from 'vitest';
import {
  AIM_COLORS,
  AIM_LINE_Y,
  FELT_CLIP,
  GUNSIGHT_ALPHA,
  GUNSIGHT_ATLAS_SIZE,
  GUNSIGHT_FRAMES,
  PREDICT_MAX_DISTANCE,
  TARGET_FAN_FACTOR,
  aimLineRamp,
  aimMeshName,
  aimSegmentMetrics,
  computeAimSegments,
  cueAfterDistance,
  frameUv,
  frameUvs,
  maskUv,
  power1EaseInOut,
  segmentOpen,
  stripHalfWidths,
  stripIndices,
  stripVertexUvs,
  stripVertexZ,
  targetTrailDistance,
  type AimPrediction,
} from '../src/view/aimOverlay.js';

/** 球半径取物理内核的值（原版 `ballRadius`） */
const R = 0.02625;
/** `aimSegmentMetrics(R)` 的结果，下面几乎每个用例都用 */
const METRICS = aimSegmentMetrics(R);

/** 造一个「预测撞到目标球」的最小上下文 */
function prediction(over: Partial<AimPrediction> = {}): AimPrediction {
  const base: AimPrediction = {
    p0: { x: 0, y: R, z: 0 },
    p1: { x: 1, y: R, z: 0 },
    p2: { x: 1.0525, y: R, z: 0 },
    cue: { x: 1.2, y: R, z: 0 },
    target: { x: 1.2525, y: R, z: 0 },
    impactV1: { x: 1, y: 0, z: 0 },
    targetNumber: 1,
    cueVSq: 0.5,
    targetVSq: 0.5,
    impactOccured: true,
    hasImpactTarget: true,
  };
  return { ...base, ...over };
}

describe('图集帧表（原版 Q.frames，@18473 逐字）', () => {
  it('gs1 / gs2 / gs3 三个矩形与 headH 原样抄录', () => {
    expect(GUNSIGHT_ATLAS_SIZE).toBe(512);
    expect(GUNSIGHT_FRAMES.gs1).toEqual({ x: 286, y: 14, w: 208, h: 208 });
    expect(GUNSIGHT_FRAMES.gs2).toEqual({ x: 148, y: 12, w: 125, h: 176, headH: 30 });
    expect(GUNSIGHT_FRAMES.gs3).toEqual({ x: 12, y: 12, w: 125, h: 176, headH: 30 });
  });

  it('frameUv 的四条边与手算一致（v 是翻转的：图集越靠上 v 越大）', () => {
    // gs2：x=148 y=12 w=125 h=176
    expect(frameUv('gs2')).toEqual({
      uLeft: 148 / 512,
      uRight: 273 / 512,
      vBottom: (512 - 188) / 512,
      vTop: (512 - 12) / 512,
    });
    // gs3：x=12 y=12 w=125 h=176
    expect(frameUv('gs3')).toEqual({
      uLeft: 12 / 512,
      uRight: 137 / 512,
      vBottom: (512 - 188) / 512,
      vTop: (512 - 12) / 512,
    });
    // gs1：x=286 y=14 w=208 h=208
    expect(frameUv('gs1')).toEqual({
      uLeft: 286 / 512,
      uRight: 494 / 512,
      vBottom: (512 - 222) / 512,
      vTop: (512 - 14) / 512,
    });
  });

  it('frameUvs 就是原版 Q.getUVs 的逐字公式（8 个数，左下/右下/右上/左上）', () => {
    for (const name of ['gs1', 'gs2', 'gs3'] as const) {
      const f = GUNSIGHT_FRAMES[name];
      const n = GUNSIGHT_ATLAS_SIZE;
      const r = f.x;
      const a = f.y;
      const o = f.w;
      const l = f.h;
      // 原版：e = [r/s, (n-(a+l))/n, (r+o)/s, (n-(a+l))/n, (r+o)/s, (n-a)/n, r/s, (n-a)/n]
      expect(frameUvs(name)).toEqual([
        r / n,
        (n - (a + l)) / n,
        (r + o) / n,
        (n - (a + l)) / n,
        (r + o) / n,
        (n - a) / n,
        r / n,
        (n - a) / n,
      ]);
    }
  });

  it('strip 顶点 UV：帧底边 → 距底 headH → 距顶 headH → 帧顶边（原版 createLineSeg）', () => {
    const uvs = stripVertexUvs('gs2', false);
    expect(uvs).toHaveLength(12); // 6 个顶点 × 2
    const { uLeft, uRight, vBottom, vTop } = frameUv('gs2');
    const vHead = vBottom + (vTop - vBottom) * (30 / 176);
    const vBody = vBottom + (vTop - vBottom) * (1 - 30 / 176);
    expect(uvs[0]).toBeCloseTo(uLeft, 12);
    expect(uvs[1]).toBeCloseTo(vBottom, 12);
    expect(uvs[2]).toBeCloseTo(uRight, 12);
    expect(uvs[3]).toBeCloseTo(vBottom, 12);
    expect(uvs[5]).toBeCloseTo(vHead, 12);
    expect(uvs[11]).toBeCloseTo(vBody, 12);
    // 手算：gs2 的 vBottom=0.6328125、vTop=0.9765625
    expect(vHead).toBeCloseTo(0.69140625, 12);
    expect(vBody).toBeCloseTo(0.91796875, 12);

    // 带尾帽时多一对「帧顶边」顶点
    const capped = stripVertexUvs('gs2', true);
    expect(capped).toHaveLength(16);
    expect(capped.slice(12)).toEqual([uLeft, vTop, uRight, vTop]);
  });

  it('三角形索引就是原版那两组（6 顶点 2 个四边形 / 8 顶点多一个尾帽）', () => {
    expect(stripIndices(false)).toEqual([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
    expect(stripIndices(true)).toEqual([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4, 4, 5, 7, 4, 7, 6]);
  });
});

describe('5 段的静态尺寸（原版 setRadius，@32315）', () => {
  it('宽度 / 空档 / 头部长度 / 尾帽与原版一致', () => {
    // [0] 母球路线：setSegmentSize(segments[0], t, t) → 宽 R、空档 R、带尾帽
    expect(METRICS[0]).toMatchObject({
      frame: 'gs2',
      kind: 'strip',
      width: R,
      spacing: R,
      withEndCap: true,
    });
    // [1]/[3] 幽灵球：setPlaneSize(..., 2*t) → 2R × 2R
    expect(METRICS[1]).toMatchObject({ frame: 'gs1', kind: 'plane', width: 2 * R, spacing: 0 });
    expect(METRICS[3]).toMatchObject({ frame: 'gs1', kind: 'plane', width: 2 * R, spacing: 0 });
    // [2] 母球撞后：setSegmentSize(segments[2], t, t)
    expect(METRICS[2]).toMatchObject({ frame: 'gs2', width: R, spacing: R, withEndCap: false });
    // [4] 目标球路线：setSegmentSize(segments[4], .5*t, t) → 宽 0.5R
    expect(METRICS[4]).toMatchObject({ frame: 'gs3', width: 0.5 * R, spacing: R });
  });

  it('headLen = headH × width / 帧宽，且**永远查 gs2**（原版硬编码 getFrame("gs2")）', () => {
    expect(METRICS[0].headLen).toBeCloseTo((30 * R) / 125, 12);
    expect(METRICS[2].headLen).toBeCloseTo((30 * R) / 125, 12);
    // 第 [4] 段用的是 gs3，但 headH/w 与 gs2 相同 ⇒ 数值上一致
    expect(METRICS[4].headLen).toBeCloseTo((30 * (0.5 * R)) / 125, 12);
    expect(METRICS[1].headLen).toBe(0);
    expect(METRICS[3].headLen).toBe(0);
  });

  it('段号 → 网格名沿用几何简化版（tools/verify_fpc.py 按名字找网格）', () => {
    expect([0, 1, 2, 3, 4].map(aimMeshName)).toEqual([
      'aim-cue-line',
      'aim-ghost-cue',
      'aim-cue-after-line',
      'aim-ghost-target',
      'aim-target-line',
    ]);
  });
});

describe('strip 的顶点 z（原版 setSegmentSize + setSegmentDistance）', () => {
  it('6 顶点：spacing → spacing+headLen → spacing+distance', () => {
    const m = METRICS[2]; // gs2 无尾帽
    const z = stripVertexZ(m, 0.5);
    const head = m.headLen;
    expect(z).toHaveLength(6);
    expect(z[0]).toBeCloseTo(R, 12);
    expect(z[2]).toBeCloseTo(R + head, 12);
    // 远端 = spacing + distance
    expect(z[4]).toBeCloseTo(R + 0.5, 12);
  });

  it('8 顶点：尾帽那一对的 z = 远端 + headLen', () => {
    const m = METRICS[0];
    const z = stripVertexZ(m, 0.5);
    const head = m.headLen;
    expect(z).toHaveLength(8);
    expect(z[4]).toBeCloseTo(R + 0.5 - head, 12); // 带尾帽时 v4 提前一个 headLen
    expect(z[6]).toBeCloseTo(R + 0.5, 12);
    expect(z[6] - z[4]).toBeCloseTo(head, 12);
  });

  it('距离过短时中间量夹到 0（原版 `i < 0 && (i = 0)`，如实照抄）', () => {
    const m6 = METRICS[2];
    expect(stripVertexZ(m6, 0)).toEqual([
      R,
      R,
      R + m6.headLen,
      R + m6.headLen,
      R + m6.headLen,
      R + m6.headLen,
    ]);
    const m8 = METRICS[0];
    const z = stripVertexZ(m8, 0);
    // 8 顶点：body = max(0 - 2*headLen, 0) = 0 ⇒ v4 在 spacing+headLen，v6 再往后一个 headLen
    expect(z[4]).toBeCloseTo(R + m8.headLen, 12);
    expect(z[6]).toBeCloseTo(R + 2 * m8.headLen, 12);
  });
});

describe('第 [4] 段的「轨迹范围」（原版 setSegmentOpen，@30062）', () => {
  it('张开系数 = 1 − cos(母球方向, 目标球方向)', () => {
    // 正半球：方向相同 → 0
    expect(segmentOpen(1, 0, 1, 0)).toBeCloseTo(0, 12);
    // 90° 切角 → 1
    expect(segmentOpen(1, 0, 0, 1)).toBeCloseTo(1, 12);
    // 45° → 1 − √2/2
    expect(segmentOpen(1, 0, 1, 1)).toBeCloseTo(1 - Math.SQRT1_2, 12);
    // 方向未归一化也照样对（原版 getOrientation2D 会归一化）
    expect(segmentOpen(3, 0, 0, 7)).toBeCloseTo(1, 12);
    // 退化方向 → 0（不产生 NaN）
    expect(segmentOpen(0, 0, 1, 0)).toBe(0);
  });

  it('半宽：默认 width/2，远端叠加 (distance − width) × open × 2.8', () => {
    const m = METRICS[4]; // 宽 0.5R
    const distance = 0.3738;
    const open = 0.7293;
    const halves = stripHalfWidths(m, distance, open);
    const fan = (distance - m.width) * open * TARGET_FAN_FACTOR;
    expect(TARGET_FAN_FACTOR).toBe(2.8);
    expect(fan).toBeCloseTo(0.7365128, 6);
    // 近端 = width/2（不张开）
    expect(halves[0]).toBeCloseTo(m.width / 2, 12);
    // 头尾之间按「沿段方向走过的比例」线性增长
    const span = distance;
    expect(halves[2]).toBeCloseTo(m.width / 2 + (m.headLen / span) * fan, 12);
    expect(halves[4]).toBeCloseTo(m.width / 2 + fan, 12);
  });

  it('open = 0（正半球）时完全不张开', () => {
    const halves = stripHalfWidths(METRICS[4], 0.4, 0);
    for (const h of halves) expect(h).toBeCloseTo((0.5 * R) / 2, 12);
  });
});

describe('长度算术（原版 syncPrediction，@32697）', () => {
  it('母球撞后距离 = min(0.5·|cue−p1|² + 0.5·cueVSq, maxTime − 到撞击点距离)', () => {
    const p = prediction({
      p1: { x: 0.5, y: R, z: 0 },
      cue: { x: 0.8, y: R, z: 0 }, // |cue−p1| = 0.3
      cueVSq: 0.5,
    });
    // 0.5*0.09 + 0.5*0.5 = 0.045 + 0.25 = 0.295；maxTime−0.5 = 1.1 ⇒ 取 0.295
    expect(cueAfterDistance(p, 0.5, 1.6)).toBeCloseTo(0.295, 12);
    // 预算不够时被 maxTime 截断
    expect(cueAfterDistance(p, 1.5, 1.6)).toBeCloseTo(0.1, 12);
  });

  it('第 [4] 段长度 = min(0.5·targetVSq, 0.4)', () => {
    expect(targetTrailDistance(0.5)).toBeCloseTo(0.25, 12);
    expect(targetTrailDistance(9.5)).toBe(0.4);
    expect(targetTrailDistance(0)).toBe(0);
  });

  it('预测预算就是原版的 1.6（单位是米）', () => {
    expect(PREDICT_MAX_DISTANCE).toBe(1.6);
  });
});

describe('5 段状态机（原版 syncPrediction 的四个分支）', () => {
  it('① 没撞到东西：只画母球路线，其余 4 段关掉', () => {
    const p = prediction({
      impactOccured: false,
      hasImpactTarget: false,
      cue: { x: 0, y: R, z: 1.0 }, // 从 p0 走 1.0 m
    });
    const segs = computeAimSegments(p, true, METRICS);
    expect(segs[0].visible).toBe(true);
    expect(segs[0].alpha).toBe(1);
    expect(segs[0].distance).toBeCloseTo(1.0 - R, 12); // a − spacing
    expect(segs[0].dirX).toBeCloseTo(0, 12);
    expect(segs[0].dirZ).toBeCloseTo(1, 12);
    for (const i of [1, 2, 3, 4]) {
      expect(segs[i].visible).toBe(false);
      expect(segs[i].alpha).toBe(0);
    }
    // `setColorValid(!0)`：第 [3] 段颜色复位成白
    expect(segs[3].rgb).toEqual(AIM_COLORS.white);
  });

  it('① 母球路线比 spacing 还短 → 第 [0] 段也关掉', () => {
    const p = prediction({ impactOccured: false, cue: { x: 0, y: R, z: R * 0.5 } });
    const segs = computeAimSegments(p, true, METRICS);
    expect(segs[0].visible).toBe(false);
    expect(segs[0].alpha).toBe(0);
  });

  it('② 撞到库边（没有目标球）：[0][1][2] 段画，[3][4] 关掉', () => {
    const p = prediction({
      hasImpactTarget: false,
      p1: { x: 1.0, y: R, z: 0 },
      cue: { x: 1.1, y: R, z: 0 },
      cueVSq: 0.2,
    });
    const segs = computeAimSegments(p, true, METRICS);
    expect([0, 1, 2].map((i) => segs[i].visible)).toEqual([true, true, true]);
    expect([3, 4].map((i) => segs[i].visible)).toEqual([false, false]);
    // 幽灵球就在 p1
    expect([segs[1].x, segs[1].z]).toEqual([1.0, 0]);
    // 撞后段：0.5*(0.1²+0) + 0.5*0.2 = 0.005 + 0.1 = 0.105，减 spacing 后是距离
    expect(segs[2].distance).toBeCloseTo(Math.min(0.105, 1.6 - 1.0) - R, 12);
  });

  it('③ 撞到目标球：5 段全开，第 [4] 段用「1 − cos」张开', () => {
    // 母球沿 +x 撞上去，目标球沿 +z 走（90° 切角）
    const p = prediction({
      p0: { x: 0, y: R, z: 0 },
      p1: { x: 1, y: R, z: 0 },
      p2: { x: 1.0525, y: R, z: 0 },
      cue: { x: 1.2, y: R, z: 0 },
      target: { x: 1.0525, y: R, z: 0.4 },
      cueVSq: 0.5,
      targetVSq: 0.5,
    });
    const segs = computeAimSegments(p, true, METRICS);
    expect(segs.map((s) => s.visible)).toEqual([true, true, true, true, true]);
    expect(segs[4].open).toBeCloseTo(1, 12);
    expect(segs[4].distance).toBeCloseTo(0.25 - R, 12); // min(0.5*0.5, 0.4) − spacing
    expect([segs[3].x, segs[3].z]).toEqual([1.0525, 0]);
    expect(segs[3].rgb).toEqual(AIM_COLORS.white);
  });

  it('第 [3] 段（目标球幽灵）按合法性染白/染红，第 [4] 段**永远**是黄色', () => {
    const legal = computeAimSegments(prediction(), true, METRICS);
    const illegal = computeAimSegments(prediction(), false, METRICS);
    expect(legal[3].rgb).toEqual(AIM_COLORS.white);
    expect(illegal[3].rgb).toEqual(AIM_COLORS.red);
    expect(legal[4].rgb).toEqual(AIM_COLORS.yellow);
    expect(illegal[4].rgb).toEqual(AIM_COLORS.yellow);
    // 第 [0][1][2] 段恒为白
    for (const segs of [legal, illegal]) {
      expect(segs[0].rgb).toEqual(AIM_COLORS.white);
      expect(segs[1].rgb).toEqual(AIM_COLORS.white);
      expect(segs[2].rgb).toEqual(AIM_COLORS.white);
    }
  });

  it('④ 母球几乎贴着目标球（行程 ≤ 2R）且**当场停死**：第 [0] 段关掉，方向改用 impactV1', () => {
    const p = prediction({
      p0: { x: 0, y: R, z: 0 },
      p1: { x: 0.01, y: R, z: 0 }, // 0.01 < 2R
      cue: { x: 0.0104, y: R, z: 0 }, // |cue − p0| = 10.4 mm ≤ R ⇒ 母球基本没动
      impactV1: { x: 0, y: 0, z: -1 },
      p2: { x: 0.0625, y: R, z: 0 },
    });
    const segs = computeAimSegments(p, true, METRICS);
    expect(segs[0].visible).toBe(false);
    expect(segs[0].alpha).toBe(0);
    expect([segs[0].dirX, segs[0].dirZ]).toEqual([0, -1]);
  });

  /**
   * 🔴 2026-11 修（主人报「某些角度母球的行进路线会消失」）：
   * `p1` 是退化样本（`|p1−p0| ≤ 2R`，母球起手就贴着第一颗球）**但母球真的会走**时，
   * 第 [0] 段改用母球的实际净位移 `cue − p0` 来画（原版在这种位形下是直接压掉的，
   * 实测原版 `|p1−p0| = 0.0 mm` / 母球净行程 1601 mm，见 `aimOverlay.ts` 的注释）。
   */
  it('④′ 母球几乎贴着目标球但**真的会走**：第 [0] 段按实际净位移画出', () => {
    const p = prediction({
      p0: { x: 0, y: R, z: 0 },
      p1: { x: 0.011, y: R, z: 0 }, // 11 mm ≤ 2R（退化样本）
      cue: { x: 0, y: R, z: 0.4 }, // 母球净行程 400 mm
      impactV1: { x: 1, y: 0, z: 0 },
    });
    const segs = computeAimSegments(p, true, METRICS);
    expect(segs[0].visible).toBe(true);
    expect(segs[0].alpha).toBe(1);
    expect([segs[0].dirX, segs[0].dirZ]).toEqual([0, 1]); // 沿实际位移，而不是 impactV1
    expect(segs[0].distance).toBeCloseTo(0.4 - R, 12);
  });

  /**
   * 🔴 2026-11 修（主人报「有时母球的轨迹会出现两个而且有重叠」）：
   * 退化样本时 `p1 ≈ p0`，于是「p0 → cue」（第 [0] 段）与「p1 → cue」（第 [2] 段）
   * 是**同一个向量**，两段 strip 完全重合 ⇒ 看起来是两条母球轨迹叠在一起。
   * 修法：退化时只画第 [0] 段（它已经覆盖母球的整段行程），第 [2] 段关掉。
   */
  it('④″ 母球贴球起手时**只有一条**母球轨迹（第 [2] 段不再重叠）', () => {
    const p = prediction({
      p0: { x: 0, y: R, z: 0 },
      p1: { x: 0.011, y: R, z: 0 }, // 退化样本
      cue: { x: 0, y: R, z: 0.4 },
      impactV1: { x: 1, y: 0, z: 0 },
      cueVSq: 0.5,
    });
    const segs = computeAimSegments(p, true, METRICS);
    expect(segs[0].visible).toBe(true);
    expect(segs[2].visible).toBe(false);
    // 幽灵球那一段仍然在（它不是母球轨迹）
    expect(segs[1].visible).toBe(true);
  });

  it('④‴ 非退化（正常距离撞球）时第 [2] 段照常画（两段是分开的）', () => {
    const p = prediction({
      p0: { x: 0, y: R, z: 0 },
      p1: { x: 1, y: R, z: 0 },
      cue: { x: 1.2, y: R, z: 0.05 },
      cueVSq: 0.5,
    });
    const segs = computeAimSegments(p, true, METRICS);
    expect(segs[0].visible).toBe(true);
    expect(segs[2].visible).toBe(true);
  });

  it('第 [4] 段长度不足 spacing 时关掉（原版 `a <= u.spacing`）', () => {
    const p = prediction({ targetVSq: 0.01 }); // min(0.005, 0.4) = 0.005 < R
    const segs = computeAimSegments(p, true, METRICS);
    expect(segs[4].visible).toBe(false);
    expect(segs[3].visible).toBe(true);
  });

  it('母球撞后距离不足 spacing 时第 [2] 段关掉', () => {
    const p = prediction({ cueVSq: 0, cue: { x: 1.0, y: R, z: 0 } }); // p = 0, f = 0
    const segs = computeAimSegments(p, true, METRICS);
    expect(segs[2].visible).toBe(false);
  });
});

describe('台面遮罩（原版 planebatch 的 maskSampler，逐像素裁）', () => {
  it('白区边界取自实测的遮罩贴图', () => {
    expect(FELT_CLIP).toEqual({ x: 1.816, z: 0.922 });
  });

  it('遮罩 UV = (world − 台面中心) / 台面尺寸 + 0.5（原版 `border` 口径）', () => {
    expect(maskUv(0, 0)).toEqual({ u: 0.5, v: 0.5 });
    // 台面角：x = ±1.83、z = ±0.9295 ⇒ u/v = 0 或 1
    expect(maskUv(1.83, 0).u).toBeCloseTo(1, 12);
    expect(maskUv(-1.83, 0).u).toBeCloseTo(0, 12);
    expect(maskUv(0, 0.9295).v).toBeCloseTo(1, 12);
    expect(maskUv(0, -0.9295).v).toBeCloseTo(0, 12);
  });

  it('实测白区边界落在贴图的黑边上（x=1.816 → u=0.99617 → 512 px 的第 510 列）', () => {
    const u = maskUv(FELT_CLIP.x, 0).u;
    expect(u).toBeCloseTo(1.816 / 3.66 + 0.5, 12);
    expect(u * 512).toBeCloseTo(510, 0); // 距右边 2 px 的黑边
    const v = maskUv(0, FELT_CLIP.z).v;
    expect(v * 512).toBeCloseTo(510, 0);
  });

  it('🔴 只算 UV、不改坐标：台面外的点 UV 落在 [0,1] 之外（交给纹理裁，而不是把顶点搬回来）', () => {
    // 母球瞄进袋口时「撞后路线」整条落在台面外（实测 z ≈ ±0.98）
    expect(maskUv(0, 0.98).v).toBeGreaterThan(1);
    expect(maskUv(0, -0.98).v).toBeLessThan(0);
    // 单调：越靠台面外 UV 越大 ⇒ 纹理黑边（或 CLAMP）把它切成 alpha=0
    expect(maskUv(1.9, 0).u).toBeGreaterThan(maskUv(1.7, 0).u);
    expect(maskUv(1.9, 0).u).toBeGreaterThan(1);
  });

  it('合法球位上的线落在白区内（球心最多到 台面−R）', () => {
    // 库边内沿 |z| = 0.897 ⇒ 球心最大 |z| = 0.897 − R，线宽 R/2，仍 < 0.922
    const ballZ = 0.897 - R;
    const laneEdge = ballZ + R / 2;
    expect(laneEdge).toBeLessThan(FELT_CLIP.z);
    // 幽灵球平面是 2R 见方，边缘 = 球心 + R
    expect(ballZ + R).toBeLessThan(FELT_CLIP.z);
  });
});

describe('常量（原版 H 颜色表 / 抬升量）', () => {
  it('WHITE / YELLOW / RED 逐字来自原版 H（@10100）', () => {
    expect(AIM_COLORS.white).toEqual([218 / 255, 218 / 255, 218 / 255]);
    expect(AIM_COLORS.yellow).toEqual([237 / 255, 181 / 255, 30 / 255]);
    expect(AIM_COLORS.red).toEqual([1, 80 / 255, 15 / 255]);
  });

  it('抬升量 = 原版的 台面 + 1 mm（批处理网格）+ 0.1 mm（gunsight 顶点）', () => {
    expect(AIM_LINE_Y).toBeCloseTo(0.0011, 12);
  });

  it('gunsight 总 alpha = 0.6（原版 `e.alpha = .6 * i`，满瞄准 i = 1）', () => {
    expect(GUNSIGHT_ALPHA).toBe(0.6);
  });
});

/**
 * 问题 A 的回归：**瞄准线不许在进瞄准的第一帧就出来**。
 *
 * 原版 `_onStickRendered`（@157612）：
 * ```js
 * let i = (1 - this._uiFactor) * this._stateTransitionTween.renderedRatio;
 * i = i > .8 ? (i - .8) / .2 : 0;
 * e.gunsight.alpha = .6 * i;
 * ```
 * 本工程对应 `aimLineRamp(fpc.aimTransition)`（`aimTransition` 是**未缓动**比例）。
 */
describe('准星 alpha 的补间门控（原版 `_onStickRendered`，@157612）', () => {
  it('缓动函数 = 原版 `q.Power1.easeInOut`（@10341 逐字）', () => {
    // t<.5 → 2t²
    expect(power1EaseInOut(0)).toBeCloseTo(0, 12);
    expect(power1EaseInOut(0.25)).toBeCloseTo(2 * 0.0625, 12);
    expect(power1EaseInOut(0.499)).toBeCloseTo(2 * 0.499 * 0.499, 12);
    // t≥.5 → 4t − 2t² − 1
    expect(power1EaseInOut(0.5)).toBeCloseTo(0.5, 12);
    expect(power1EaseInOut(0.75)).toBeCloseTo(4 * 0.75 - 2 * 0.5625 - 1, 12);
    expect(power1EaseInOut(1)).toBeCloseTo(1, 12);
    // 越界夹取（原版 tween 的 ratio 本来就在 0..1）
    expect(power1EaseInOut(-1)).toBe(0);
    expect(power1EaseInOut(2)).toBe(1);
    // ⚠️ 与 `view/fpc.ts` 的 smoothstep `x²(3−2x)` **不是同一条曲线**，别混用
    expect(power1EaseInOut(0.25)).not.toBeCloseTo(0.25 * 0.25 * (3 - 0.5), 6);
  });

  it('第一帧（transition = 0）alpha 乘子 = 0 —— 这就是「瞄准线出来太早」的回归', () => {
    expect(aimLineRamp(0)).toBe(0);
  });

  it('门控阈值 = `Power1.easeInOut(t) = 0.8` ⇒ t = 1 − √0.1 ≈ 0.6838', () => {
    const t = 1 - Math.sqrt(0.1);
    expect(power1EaseInOut(t)).toBeCloseTo(0.8, 12);
    // 阈值之下（含端点）恒为 0
    expect(aimLineRamp(t)).toBe(0);
    expect(aimLineRamp(t - 1e-6)).toBe(0);
    expect(aimLineRamp(0.6)).toBe(0);
    expect(aimLineRamp(0.68)).toBe(0);
    // 刚过阈值就开始淡入
    expect(aimLineRamp(0.69)).toBeGreaterThan(0);
    expect(aimLineRamp(0.69)).toBeLessThan(0.05);
  });

  it('补间走完（transition = 1）才到满值 1', () => {
    expect(aimLineRamp(1)).toBeCloseTo(1, 12);
    expect(aimLineRamp(0.9)).toBeCloseTo((power1EaseInOut(0.9) - 0.8) / 0.2, 12);
    expect(aimLineRamp(0.9)).toBeLessThan(1);
  });

  it('单调不减（补间是单向的，alpha 不许回跳）', () => {
    let prev = -1;
    for (let i = 0; i <= 200; i++) {
      const v = aimLineRamp(i / 200);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it('`_uiFactor`（= 出杆动画进度）非 0 时整条准星被压暗', () => {
    // `i = (1 − _uiFactor) × eased`；eased = 1 时 `i > 0.8` ⇔ `_uiFactor < 0.2`
    expect(aimLineRamp(1, 0)).toBeCloseTo(1, 12);
    expect(aimLineRamp(1, 0.19)).toBeCloseTo((0.81 - 0.8) / 0.2, 12);
    expect(aimLineRamp(1, 0.2)).toBe(0);
    expect(aimLineRamp(1, 0.5)).toBe(0);
    // 出杆动画一开始（`pullbackProgress = 1`）整条准星归零 —— 原版 `e.alpha = 0`
    expect(aimLineRamp(1, 1)).toBe(0);
  });

  it('headless 低帧率下（补间每帧推进 1/9）第一次可见发生在第 7 帧、而非第 0 帧', () => {
    // `fpc.updateStateTween` 的 `step = frames/(1.2*60)`，`frames` 被夹到 ≤ 8
    // ⇒ 最低帧率下每帧推进 8/72 = 1/9。这正是探针实测的步长。
    const step = 1 / 9;
    let firstVisible = -1;
    for (let f = 0; f <= 12; f++) {
      if (aimLineRamp(Math.min(1, f * step)) > 0) {
        firstVisible = f;
        break;
      }
    }
    expect(firstVisible).toBe(7);
    expect(aimLineRamp(6 * step)).toBe(0);
    expect(aimLineRamp(7 * step)).toBeGreaterThan(0);
  });
});

/**
 * 🔴 贴球发力时「黄色扇形爆炸 + 跳变」的回归护栏（2026-11 主人实测）。
 *
 * ## 现象
 *
 * 母球与目标球贴近时，目标球后面的黄色轨迹范围会突然变极大，而且随力度/视角改变而跳变。
 * 调试快照逮到的证据：`open = 1.321836`（对应两段夹角 108.8°）——
 * 真实球-球碰撞的切角**不可能 > 90°**，所以 `1 − cos` 的上限本来是 1。
 *
 * ## 根因（与原版 @1202 对照）
 *
 * 原版在 `|p1−p0| ≤ 2·spacing` 的退化分支里：
 * ```js
 * setSegAlpha(0, 0), l.setOrientation2D(t.impactV1.x, t.impactV1.z)
 * ```
 * —— 第 [0] 段**隐藏**，而它的朝向被设成 **`impactV1`（出杆方向）**，
 * 那个朝向**只**被第 [4] 段的 `setSegmentOpen` 读去算张开系数。
 *
 * 我们上一版把这个朝向改成了「母球**净行程** p0 → cue」，而贴球发力时母球可能定杆/缩杆，
 * 净行程指向**斜后方** ⇒ `open` 冲到 1.32 ⇒ 扇形爆炸；力度一变（停 → 跟进）方向翻号 ⇒ 跳变。
 */
describe('贴球（退化位形）的扇形张开系数', () => {
  /** 贴死起手：`|p1−p0| = 0`（≤ 2·spacing），但母球被打得往回缩 */
  const stuck = (): AimPrediction =>
    prediction({
      p0: { x: 0, y: R, z: 0 },
      p1: { x: 0, y: R, z: 0 }, // 退化
      p2: { x: 0.5, y: R, z: 0 },
      cue: { x: -0.4, y: R, z: -0.3 }, // ← 定杆/缩杆：母球往**斜后方**走
      target: { x: 0.9, y: R, z: 0.2 }, // 目标球往前飞
      impactV1: { x: 1, y: 0, z: 0 }, // 出杆方向（永远朝前）
      targetVSq: 1,
    });

  it('open 不许超过 1（净行程指向后方时也不能爆）', () => {
    const seg4 = computeAimSegments(stuck(), true, METRICS)[4];
    expect(seg4.visible).toBe(true);
    expect(seg4.open).toBeGreaterThanOrEqual(0);
    expect(seg4.open).toBeLessThanOrEqual(1);
  });

  it('退化时用 impactV1 定方向：open = 1 − cos(出杆方向, 目标球方向)', () => {
    const p = stuck();
    const seg4 = computeAimSegments(p, true, METRICS)[4];
    const tx = p.target.x - p.p2.x;
    const tz = p.target.z - p.p2.z;
    const tn = Math.hypot(tx, tz);
    // impactV1 = (1, 0)，cos = tx / |t|
    const expected = 1 - tx / tn;
    expect(seg4.open).toBeCloseTo(expected, 12);
  });

  it('正碰（目标球与出杆方向同向）⇒ 扇形几乎不张开；薄球 ⇒ 张开接近 1', () => {
    const full = computeAimSegments(
      prediction({
        p1: { x: 0, y: R, z: 0 },
        p2: { x: 0.05, y: R, z: 0 },
        cue: { x: -0.2, y: R, z: 0 },
        target: { x: 1.2, y: R, z: 0 },
        impactV1: { x: 1, y: 0, z: 0 },
      }),
      true,
      METRICS,
    )[4];
    expect(full.open).toBeLessThan(0.05);

    const thin = computeAimSegments(
      prediction({
        p1: { x: 0, y: R, z: 0 },
        p2: { x: 0.05, y: R, z: 0 },
        cue: { x: -0.2, y: R, z: 0 },
        target: { x: 0.1, y: R, z: 1.2 }, // 几乎垂直飞出去（极薄球）
        impactV1: { x: 1, y: 0, z: 0 },
      }),
      true,
      METRICS,
    )[4];
    expect(thin.open).toBeGreaterThan(0.9);
  });

  it('非退化时仍用 p1−p0 的方向（与原版正常分支一致）', () => {
    const p = prediction(); // |p1−p0| = 1 > 2·spacing
    const segs = computeAimSegments(p, true, METRICS);
    const seg0 = segs[0];
    const seg4 = segs[4];
    const dot =
      (seg0.dirX * seg4.dirX + seg0.dirZ * seg4.dirZ) /
      (Math.hypot(seg0.dirX, seg0.dirZ) * Math.hypot(seg4.dirX, seg4.dirZ));
    expect(seg4.open).toBeCloseTo(1 - dot, 12);
  });
});
