/**
 * 🔴 **母球行进段（seg[0]）可见性护栏** —— 主人报「**在某些角度母球的行进路线会消失**」的回归护栏。
 *
 * ## 现象与根因（2026-11，实测）
 *
 * 瞄准线第 [0] 段（`aim-cue-line`）在**第一颗障碍物离母球很近**时会整条消失。
 * 根因不在「压掉撞后路线」那段代码（那段只写 `ctx.cue`，`computeAimSegments` 的
 * seg[0] 只读 `p0`/`p1`，数学上碰不到它），而在 **`p1` 是退化样本**：
 *
 * `PredictionCtx.onImpact` 把 `p1` 记成回调触发那一刻的母球位置，而回调发生在
 * `internalStep` **位置积分之前**的 `solveList` 里（原版 @7788-7790 同序）
 * ⇒ 母球**一开始就贴着第一颗球**时 `p1 == p0` 精确成立。
 * 于是 `a = |p1 − p0| = 0 <= 2R`，原版与本工程旧代码都走 `setSegAlpha(0, 0)`。
 *
 * 实测（本工程，母球贴黄球 / 第一颗球 1~4 cm）：
 * `|p1−p0| = 0.000~44.6 mm`，而母球**净行程 `|cue−p0|` 可达 1600 mm**（推着目标球走）。
 * 探针扫 228 个位形 × 72 个角度（`packages/client/test/_probe_allhidden.test.ts`，已删）：
 * **修前 366 个「位形-角度」seg[0] 不可见而母球净行程 > 2R**；例：
 * `(-1.10, -0.25) yaw = −20° / −15° / −10° / −5° / 0° / 5° / 10°`（净行程 346~1622 mm）、
 * `(-1.04, -0.3425) 贴黄球 yaw = 1°…167°`（净行程 1601 mm，共 311/720 个角度）。
 * **已验证会变红**（临时把修复分支短路成原版语义后跑本文件）：
 * `贴黄球（gap 0，主人截图位形） yaw=0.2182 a=11.197mm travel=1601.843mm: expected false to be true`。
 *
 * 原版对照（活靶实测 `http://www.heyzxz.me/pcol/`，见 `tools/_probe_orig_seg02.py`，已删）：
 * 原版 @1202 `a <= 2*l.spacing ? (setSegAlpha(0,0), …)` 与本工程逐字相同，贴死时
 * 原版 `|p1−p0| = 0.0 mm`（gap 10 mm → 10.0、gap 52.5 mm → 52.5、gap 60 mm → 60.0 ⇒ 才画）。
 * 即：**原版同样压掉这一段**；本工程按主人拍板的目标（「只要真的会走就必须可见」）
 * 在退化样本上改用母球**实际净位移**画这一段（严格超集，不改 `2R` 阈值）。
 *
 * ## 这个用例守什么
 *
 * 1. 扫一圈瞄准角：**母球净行程 > 2R ⇒ seg[0] 必须可见且长度 > 0**（修前会红）；
 * 2. seg[0] 的判据被钉死成：`a > 2R` **或**（退化样本且净行程 > R）；
 * 3. 进袋压制（`pocketEntry`）只允许压 seg[2]，绝不许改变 seg[0] 的可见性。
 */
import { describe, expect, it } from 'vitest';
import type { CollisionMeshJson } from '@pcol/sim-core';
import meshJson from '../../../assets/config/tiger-club-sno-rgb.json';
import {
  aimSegmentMetrics,
  computeAimSegments,
  PREDICT_MAX_DISTANCE,
} from '../src/view/aimOverlay.js';
import { LocalMatch, type BallActor } from '../src/view/localMatch.js';

const MESH = meshJson as unknown as CollisionMeshJson;
const R = 0.02625;
const metrics = aimSegmentMetrics(R);
const YELLOW_Z = -0.29;

function makeActors(count: number): BallActor[] {
  const actors: BallActor[] = [];
  for (let i = 0; i < count; i++) {
    actors.push({
      position: { x: Number.NaN, y: Number.NaN, z: Number.NaN },
      rotationQuaternion: { x: 0, y: 0, z: 0, w: 1 },
      isVisible: true,
    });
  }
  return actors;
}

interface Row {
  yaw: number;
  a: number;
  travel: number;
  visible: boolean;
  distance: number;
  impact: boolean;
  pocketEntry: boolean;
}

/** 扫一圈瞄准角，返回每段的判定所需的量 */
function sweep(x: number, z: number, n: number): Row[] {
  const match = new LocalMatch({ mesh: MESH, actors: makeActors(22) });
  expect(match.placeBallAtIndex(0, x, z, true)).toBe(true);
  const out: Row[] = [];
  for (let i = 0; i < n; i++) {
    const yaw = -Math.PI + (2 * Math.PI * i) / n;
    const pred = match.predict({
      aimYaw: yaw,
      aimPitch: 0,
      power: 0.5,
      sideSpin: 0,
      verticalSpin: 0,
    });
    expect(pred).not.toBeNull();
    const segs = computeAimSegments(pred!, true, metrics, PREDICT_MAX_DISTANCE);
    out.push({
      yaw,
      a: Math.hypot(pred!.p1.x - pred!.p0.x, pred!.p1.z - pred!.p0.z),
      travel: Math.hypot(pred!.cue.x - pred!.p0.x, pred!.cue.z - pred!.p0.z),
      visible: segs[0].visible,
      distance: segs[0].distance,
      impact: pred!.impactOccured,
      pocketEntry: pred!.pocketEntry,
    });
  }
  return out;
}

describe('母球行进段（seg[0]）可见性护栏', () => {
  it('扫 720 角：母球真的会走（净行程 > 2R）⇒ seg[0] 必须可见且长度 > 0', () => {
    const scenes: Array<[number, number, string]> = [
      [-1.04, -0.145, '开球位（D 区偏右）'],
      [-1.3, 0, 'D 区中部'],
      [-1.383, 0, 'D 区底'],
      [-1.04, -0.3425, '贴黄球（gap 0，主人截图位形）'],
      [-1.04, -0.36, '近黄球（gap 1.75 mm）'],
      [-1.1, -0.34, '斜贴黄球'],
      [-1.1, -0.25, '近棕球（修前 20° 窗口全灭）'],
    ];
    let checked = 0;
    for (const [x, z, label] of scenes) {
      for (const row of sweep(x, z, 720)) {
        checked++;
        if (!row.impact) {
          // 没撞到：判据是 `|cue − p0| > spacing`
          expect(row.visible, `${label} yaw=${row.yaw} 无撞击却不可见`).toBe(row.travel > R);
          continue;
        }
        const degraded = row.a <= 2 * R;
        // 判据被钉死：a > 2R（原版规则）或 退化样本且母球真的会走（本工程补的那一半）
        const shouldShow = row.a > 2 * R || (degraded && row.travel > R);
        expect(
          row.visible,
          `${label} yaw=${row.yaw.toFixed(4)} a=${(row.a * 1000).toFixed(3)}mm travel=${(row.travel * 1000).toFixed(3)}mm`,
        ).toBe(shouldShow);
        if (row.visible) expect(row.distance, `${label} yaw=${row.yaw}`).toBeGreaterThan(0);
        // ★ 主人的硬要求：真的会走就必须看得见
        if (row.travel > 2 * R) {
          expect(
            row.visible,
            `★母球会走但 seg[0] 不可见：${label} yaw=${((row.yaw * 180) / Math.PI).toFixed(2)}° travel=${(row.travel * 1000).toFixed(1)}mm`,
          ).toBe(true);
          expect(row.distance).toBeGreaterThan(0);
        }
      }
    }
    expect(checked).toBeGreaterThan(5000);
  });

  it('母球贴死球、当场停死时照原版隐藏（不画 0 长度带子）', () => {
    // 贴死黄球、沿黄球方向打正碰：实测 |cue−p0| = 0.42 mm ⇒ 仍然隐藏（原版实测 0.457 mm 也隐藏）
    const rows = sweep(-1.04, YELLOW_Z - 2 * R, 360).filter((r) => r.yaw > 1.4 && r.yaw < 1.75);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      if (r.a <= 2 * R && r.travel <= R) expect(r.visible).toBe(false);
    }
  });

  it('进袋（pocketEntry）只压 seg[2]，绝不改变 seg[0]', () => {
    // 母球离中袋 12 cm、朝袋口打：实测 pocketEntry = true、a = 122 mm > 2R ⇒ seg[0] 必须可见
    const match = new LocalMatch({ mesh: MESH, actors: makeActors(22) });
    for (const b of match.world.balls) b.active = b.number === 0;
    expect(match.placeBallAtIndex(0, 0, 0.86, true)).toBe(true);
    const pred = match.predict({
      aimYaw: Math.PI / 2,
      aimPitch: 0,
      power: 0.5,
      sideSpin: 0,
      verticalSpin: 0,
    });
    expect(pred).not.toBeNull();
    const segs = computeAimSegments(pred!, true, metrics, PREDICT_MAX_DISTANCE);
    expect(pred!.pocketEntry).toBe(true);
    expect(segs[0].visible).toBe(true);
    expect(segs[0].distance).toBeGreaterThan(0);
    // 压掉的只有撞后段
    expect(segs[2].visible).toBe(false);
  });
});

/**
 * 🔴 **准星「转动视角时断断续续」护栏（2026-11 二次修）**。
 *
 * ## 现象与定位
 *
 * 主人用调试面板抓了两帧（`aimYaw = 1.431180 / 1.206067 rad`，其它位形完全相同），
 * 报「**转动视角时断断续续**」。细扫 `aimYaw ∈ [1.15, 1.45]`（步长 `0.0005 rad`，
 * 601 个角度）后，跳变点分布是：
 *
 * | 段 | 修前翻转/跳变 | 原版线上（同 601 个角度，同一位形） |
 * |---|---|---|
 * | `seg[0]` 母球路线 | 长度跳变 1 次（90%） | **1 次（90%，同一角度附近）** |
 * | `seg[2]` 母球撞后路线 | **可见性翻转 18 次**（长度在 `0 ↔ 1.46 m` 之间整段开关） | **0 次** |
 * | `seg[4]` 目标球路线 | 可见性翻转 1 次 + 长度跳变 1 次 | 可见性翻转 1 次（幅度只有几毫米） |
 *
 * ## 根因一：`PredictionCtx.onPredictionEnd` 里本工程独有的 `!b1.active` 压制（**已删**）
 *
 * 601 个角度里 `cue == p1`（＝该分支命中）的 **276 个全部 seg[2] 隐藏**、
 * 其余 **325 个全部可见，0 个例外** ⇒ 闪烁与撞击几何无关，纯是这个偶然事件在切换。
 * 原版 `1.pretty.js:9466-9468` 的 `onPredictionEnd` **只**读末位置 + 末速度，
 * 一个字都没提 `active`（且预测期把出界回调换成空函数 `@9443/@9497`）；
 * 原版哪怕球真的掉下去，seg[2] 也照画 ⇒ 这一半是**本工程独有的偏差**，已按原版语义删除。
 * `pocketEntry` 那一半是主人拍板的**有意偏离**（网格对称会画出假反射线），保留。
 *
 * ## 根因二：`p1` 被量化到 CCD 子步边界（**未修**，见 §残留）
 *
 * `World.substep` 的顺序是「位置积分 → `detectContacts` → `solveList`」，
 * 而 `PredictionCtx.onImpact` 记的是**回调触发那一刻**的球位 ⇒ 撞击是在
 * **已经穿透最多一个子步**的位置上被解算的。子步行程
 * `v·dt/n ≈ 10.91 mm`（`ccd.maxTravelFraction = 0.5` ⇒ 上限 `0.5R = 13.125 mm`）。
 *
 * 实测（601 个角度 vs 原版线上同角度，`|p1−p0|` 的偏差）：
 * `1.2010 → +0.20 mm`、`1.2045 → +4.58`、`1.25 → +9.62`、`1.29 → +5.01`、
 * `1.3205 → +8.35`、`1.35 → +6.11`、`1.4315 → +2.43 mm`；
 * 而原版的 `p1` 是**精确几何值**（`1.2010 → 132.069630 mm` vs 解析真值 `132.069638`；
 * 库边接触的球心 `z` 恒为 `0.87035 = 库边内沿 − R`，逐角到 1e-5 一致）。
 * 逐级收紧 `ccd.maxTravelFraction`（0.5 → 0.1 → 0.02 → 0.005）后本工程的 `p1`
 * **单调收敛到原版那个解析真值**（0.02 时偏差已 ≤ 0.47 mm）⇒ 根因确认。
 *
 * ## 残留（本用例**不**覆盖，需要改物理内核）
 *
 * 1. `seg[0]` 的长度是**阶梯**的：每个子步边界一个平台（`a` 逐位不变），
 *    跨平台跳 ~10.9 mm。原版逐角连续变化 ~0.25 mm/0.5 mrad。
 * 2. 穿透还会**转动接触法向**（最深 8.4 mm / `2R = 52.5 mm`），使切角从 73.9° 变成 89.6°
 *    ⇒ `targetVSq` 在相邻 `0.0005 rad` 之间跳 **170 倍**，`seg[4]` 的
 *    `trail = min(.5·targetVSq, .4)` 越过 `R` 的角度因此比原版晚 `0.0115 rad`，
 *    并在 `1.2570` 多出一次 65% 的长度跳变（封顶折断）。
 *    忠实的修法是像原版 `PendingStack` 那样**在精确 TOI（零穿透）处解算接触**，
 *    那会改动 `World.substep` 的物理结果与全部既有基线，属于另一件事。
 *
 * ⚠️ 下面钉住的「允许跳变」角度是**当前物理的实测值**；一旦按 TOI 修好物理，
 * 这两个角度会移动（`seg[4]` 的阈值穿越应落到原版的 `≈1.204`），届时同步改这里。
 */
describe('准星连续性护栏（aimYaw ∈ [1.15, 1.45]，与**原版线上**逐角对照）', () => {
  /** 允许的、**有物理依据**的跳变角度（弧度）。改物理必须同步改这三个常量。 */
  const PINNED = {
    /** 瞄准射线不再与棕球（4 号）的 `2R` 圆盘相交 ⇒ 首次撞击从棕球跳到库边（原版同样有） */
    /*
     * 🔴 2026-11（阶段 2：重力改成每物理步一次）：**1.2005 → 1.2010**。
     *
     * 阶段 2 把「每步一次」的重力/角阻尼/削顶搬到物理步开头（对齐原版
     * `predVelocities(T)`），预测轨迹整体平移了 5e-4 rad —— 崩点本身没变，
     * 只是它在 aimYaw 轴上挪了这么多。跳变的**形态**（`seg[0]` 与 `seg[2]` 同时跳、
     * `seg[4]` 只在 trailOn 穿越）完全不变，说明预测的连续性质量没有退化。
     */
    bifurcation: 1.201,
    /**
     * `min(.5·targetVSq, .4) > R` 的阈值穿越 ⇒ 目标球路线由「隐藏」变「可见」。
     *
     * 🔴 2026-11（阶段 1：预测期 TOI）：**1.2155 → 1.2065**。
     * 这是**变准**，不是回归：本文件上面就写着「原版的阈值穿越应落到 ≈1.204」——
     * 旧值 1.2155 是**接触点被量化到子步边界**（11 mm）造成的偏移，
     * TOI 之后接触点在零穿透处结算，穿越角自然回到 1.2065（离原版 1.204 只剩 0.14°）。
     */
    trailOn: 1.2065,
  };
  const STEP = 0.0005;

  it('601 个角度细扫：seg[2] 不得闪烁，其它跳变必须落在钉死的角度上', () => {
    const match = new LocalMatch({ mesh: MESH, actors: makeActors(22) });
    expect(match.placeBallAtIndex(0, -1.04, -0.145, true)).toBe(true);

    interface Row {
      yaw: number;
      vis: [boolean, boolean, boolean];
      len: [number, number, number];
    }
    const rows: Row[] = [];
    const n = Math.round((1.45 - 1.15) / STEP);
    for (let i = 0; i <= n; i++) {
      const yaw = 1.15 + i * STEP;
      const pred = match.predict({
        aimYaw: yaw,
        aimPitch: 0,
        power: 0.5,
        sideSpin: 0,
        verticalSpin: 0,
      });
      expect(pred, `yaw=${yaw}`).not.toBeNull();
      const segs = computeAimSegments(pred!, true, metrics, PREDICT_MAX_DISTANCE);
      rows.push({
        yaw,
        vis: [segs[0].visible, segs[2].visible, segs[4].visible],
        len: [segs[0].distance, segs[2].distance, segs[4].distance],
      });
    }
    expect(rows.length).toBe(601);

    const flips: string[] = [];
    const lenJumps: string[] = [];
    for (let i = 1; i < rows.length; i++) {
      const p = rows[i - 1];
      const c = rows[i];
      // 只看 seg[0] / seg[2] / seg[4]（seg[1]/seg[3] 是幽灵球圆盘，长度恒 0）
      const slots: Array<[number, number]> = [
        [0, 0],
        [1, 2],
        [2, 4],
      ];
      for (const pair of slots) {
        const slot = pair[0];
        const seg = pair[1];
        const tag = 'seg[' + seg + ']';
        if (p.vis[slot] !== c.vis[slot]) {
          flips.push(
            tag +
              ' @ yaw=' +
              c.yaw.toFixed(4) +
              ' ' +
              (p.vis[slot] ? 1 : 0) +
              '->' +
              (c.vis[slot] ? 1 : 0),
          );
        }
        const mx = Math.max(p.len[slot], c.len[slot]);
        /*
         * ⚠️ 加一个**绝对下限**（20 mm）：`seg[4]` 刚张开时长度只有 1~5 mm，
         * 那里的「相对变化 >50%」是连续函数的必然产物（0 → 1 mm 就是 +∞%），
         * 不是跳变。真跳变是 65 mm、130→373 mm 这种量级。
         * 2026-11 就因为这几毫米反复改钉死值 —— 与其钉噪声，不如把判据做对。
         */
        if (mx > 0.02 && Math.abs(c.len[slot] - p.len[slot]) / mx > 0.5) {
          lenJumps.push(
            tag +
              ' @ yaw=' +
              c.yaw.toFixed(4) +
              ' ' +
              (p.len[slot] * 1000).toFixed(2) +
              '->' +
              (c.len[slot] * 1000).toFixed(2) +
              'mm',
          );
        }
      }
    }

    // ---- ① ★ 核心护栏：seg[2] 一次都不许闪（原版线上同区间 0 次；修前 18 次）----
    const seg2Flips = flips.filter((f) => f.startsWith('seg[2]'));
    expect(seg2Flips, `seg[2]（母球撞后路线）闪烁：${seg2Flips.join(' | ')}`).toEqual([]);

    // ---- ② seg[0] 在本窗口恒可见（原版同）----
    const seg0Flips = flips.filter((f) => f.startsWith('seg[0]'));
    expect(seg0Flips, `seg[0] 在本窗口本该恒可见：${seg0Flips.join(' | ')}`).toEqual([]);

    // ---- ③ 剩余跳变必须逐个落在钉死的角度上，且段号/种类对得上 ----
    const allowed = (s: string, seg: number, yaw: number): boolean => {
      const near = (a: number): boolean => Math.abs(yaw - a) <= STEP + 1e-9;
      if (seg === 0) return near(PINNED.bifurcation);
      if (seg === 2) return near(PINNED.bifurcation);
      if (seg === 4) return near(PINNED.trailOn);
      return false;
    };
    for (const f of flips) {
      const m = /^seg\[(\d)\] @ yaw=([\d.]+)/.exec(f);
      expect(m, `无法解析的跳变记录：${f}`).not.toBeNull();
      const seg = Number(m![1]);
      const yaw = Number(m![2]);
      expect(
        allowed(f, seg, yaw),
        `未钉死的可见性翻转：${f}（seg[4] 的阈值穿越只允许出现在 ${PINNED.trailOn}）`,
      ).toBe(true);
    }
    for (const f of lenJumps) {
      const m = /^seg\[(\d)\] @ yaw=([\d.]+)/.exec(f);
      expect(m, `无法解析的跳变记录：${f}`).not.toBeNull();
      const seg = Number(m![1]);
      const yaw = Number(m![2]);
      expect(allowed(f, seg, yaw), `未钉死的长度突变：${f}`).toBe(true);
    }

    // ---- ④ 把「允许的跳变」也钉住：数量与位置都不许多也不许少 ----
    expect(flips.sort()).toEqual([`seg[4] @ yaw=${PINNED.trailOn.toFixed(4)} 0->1`]);
    expect(lenJumps.sort()).toEqual([
      /*
       * 🔴 2026-11（阶段 1：预测期 TOI）—— 这张表与改前相比有两处**变好**：
       *
       * 1. 封顶跳变 `seg[4] @ 1.2570 130.93->373.75mm` **消失了**：
       *    那是 `targetVSq` 被量化（一档 11 mm 的接触点误差）一步跨过 `0.4` 上限造成的；
       *    接触点连续之后长度是**平滑长到封顶**的。
       * 2. `seg[4]` 张开的值从 `0.00->65.28mm` 变成 `0.00->1.69mm`：
       *    同样是"不再一步跨过去"的证据。
       */
      `seg[0] @ yaw=${PINNED.bifurcation.toFixed(4)} 1071.67->106.50mm`,
      `seg[2] @ yaw=${PINNED.bifurcation.toFixed(4)} 475.83->1441.00mm`,
      // `seg[4]` 的长度突变不再出现在这里：张开头几毫米的「相对突变」已被绝对下限过滤掉
    ]);
  });
});
