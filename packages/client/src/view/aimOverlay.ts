/**
 * 瞄准辅助线（**几何简化版**，但分段与配色照原版）。
 *
 * ## 原版方案（`docs/10` §23.5）与它的 5 段
 *
 * 原版把瞄准线、力度条、respoot 图标**全部**画在 `table2d` 这一层里——
 * 它是一个自定义的 `MeshBatch`（`1.chunk.js` @20580 的 `it`），
 * 用 `planebatch` 着色器批处理几十个带 UV 的小平面：
 *
 * ```js
 * new K("MeshBatchMat", e, "planebatch", {
 *   attributes: ["position","uv","alpha","color"],
 *   uniforms: ["world","viewProjection","border","textureSampler","maskSampler"],
 *   needAlphaBlending: !0 });
 * a.setTexture("sourceSampler", i /* table-ui.png *\/);
 * ```
 *
 * 瞄准线本身是 `table2d` 的子节点（`vt`，准星 `gunsight`），靠
 * `syncPrediction(ctx, ballOn, maxTime)`（@32697）把预测结果拆成 **5 段**平面：
 *
 * ```js
 * syncPrediction(t, e, i) {
 *   const l = segments[0], h = segments[1], c = segments[2], d = segments[3], u = segments[4];
 *   const _ = t.p0;  l.copyPositionXYZ(_.x, 0, _.z);
 *   if (!t.impactOccured) {                       // ← 没撞到：只画母球路线
 *     segAlpha(1..4, 0);  n = t.cue.x - _.x; r = t.cue.z - _.z; a = hypot(n, r);
 *     a <= l.spacing ? segAlpha(0, 0) : (segAlpha(0, 1), l.setOrientation2D(n/a, r/a, !0),
 *                                        setSegmentDistance(l, a - l.spacing));
 *     setColorValid(!0); return }
 *   n = t.p1.x - _.x; r = t.p1.z - _.z; a = hypot(n, r);   // ← 第 1 段：母球 → 撞击点
 *   …
 *   segAlpha(1, 1); h.copyPositionXYZ(t.p1.x, 0, t.p1.z);  // ← 第 2 段：幽灵球（2R 平面）
 *   var p = .5 * ((n = t.cue.x - t.p1.x) * n + (r = t.cue.z - t.p1.z) * r), f = .5 * t.cueVSq;
 *   if ((a = Math.min(p + f, i - a)) <= c.spacing) segAlpha(2, 0)     // ← 第 3 段：母球撞后路线
 *   else { c.copyPositionXYZ(t.p1.x, 0, t.p1.z); c.setOrientation2D(n, r); setSegmentDistance(c, a - c.spacing) }
 *   if (!t.hasImpactTarget) { segAlpha(3, 0); segAlpha(4, 0); setColorValid(!0); return }
 *   segAlpha(3, 1); d.copyPositionXYZ(t.p2.x, 0, t.p2.z);   // ← 第 4 段：目标球幽灵（2R）
 *   setColorValid(Math.pow(2, t.targetNumber) & e)
 *   a = Math.min(.5 * t.targetVSq, .4)                      // ← 第 5 段：目标球路线
 *   … u.setOrientation2D(t.target.x - t.p2.x, t.target.z - t.p2.z); setSegmentDistance(u, a - u.spacing) }
 * ```
 *
 * 尺寸由 `gunsight.setRadius(ballRadius)` 定（@32200）：
 * `segments[1] / segments[3]` 做成 `2R × 2R` 的平面（幽灵球），
 * `segments[0] / segments[2]` 宽 `R`，`segments[4]` 宽 `0.5R`。
 *
 * ## 本实现的取舍（**允许的简化**）
 *
 * | 原版 | 本实现 |
 * |---|---|
 * | 5 段 `planebatch` 平面 + `table-ui.png` 图集 | 4 条 `LinesMesh` + 2 个幽灵球圆圈 |
 * | `border` uniform 裁剪到台面内 | 不裁剪（预测本身只走到首次撞击或 1.6 **米**） |
 * | 路径是有宽度的渐变带 | 细线（够看清方向与端点） |
 * | `setColorValid(2^targetNumber & ballOn)` | 目标球线按「是不是当前目标球」染黄/红 |
 *
 * 分段语义**完全一致**（母球路线 / 幽灵球 / 母球撞后路线 / 目标球幽灵 / 目标球路线），
 * 所以将来换成原版批处理时，替换点仍然只有 `AimOverlay` 这一个类。
 */
import { PLAY_AREA } from '@pcol/sim-core';
import { BABYLON, color3, type BabylonNS } from '../engine/babylon.js';

/**
 * 预测的「时间」上限。
 *
 * 🔴 **原版传的就是 1.6**：`1.chunk.js` @132142
 * ```js
 * s.state === Ni.STATE_AIM && 0 !== s.nPhysicsChanged && this._tipMotion.isReady() &&
 *   (s.nPhysicsChanged = 0, t = i.predict(s.getStrokeVars(), 1.6),
 *    e.gunsight.syncPrediction(t, this._model.getContext("ballOn"), 1.6))
 * ```
 * 而它的循环条件是 `h < i`，`h += a.onStepped()`，`onStepped()` 返回的是
 * **母球这一步走过的距离**（`this.cue.distanceTo(this._b1.position)`）——
 * 所以 **1.6 的单位是「米」，不是秒**（原版如此，`sim-core` 如实复刻）。
 */
export const PREDICT_MAX_DISTANCE = 1.6;

/** 预测结果里瞄准线真正要用的字段（`sim-core` 的 `PredictionCtx` 结构兼容） */
export interface AimPrediction {
  readonly p0: { x: number; y: number; z: number };
  readonly p1: { x: number; y: number; z: number };
  readonly p2: { x: number; y: number; z: number };
  /** 预测结束时的母球位置（没撞到东西时就是路线终点） */
  readonly cue: { x: number; y: number; z: number };
  readonly target: { x: number; y: number; z: number };
  readonly targetNumber: number;
  /** 母球最终速度平方（原版用它算「撞后还能走多远」） */
  readonly cueVSq: number;
  /** 目标球最终速度平方 */
  readonly targetVSq: number;
  readonly impactOccured: boolean;
  readonly hasImpactTarget: boolean;
}

/**
 * 瞄准线相对**台面**的抬升量（米）。
 *
 * ⚠️ 注意是「相对台面」而不是「相对球心」：原版把瞄准线当作 `table2d` 批处理里
 *    一片贴在**台呢上**的平面（`planebatch` 的 `border` uniform 就是台面矩形），
 *    所以它必须躺在台面上。一开始误写成「球心高度 + 偏移」，
 *    结果线浮在台呢上方 2.7 cm，几乎与球心同高，从瞄准视角看过去正好被球杆压住。
 *    这里取台面高度 + 0.8 mm（够远离 z-fighting，又看不出来）。
 */
export const AIM_LINE_Y = 0.0008;

/** 瞄准线的颜色（对齐原版 `H.BLUE` / `H.YELLOW` 的口径，见 `view/ballShadows.ts` 的同一批常量） */
export const AIM_COLORS = {
  /** 母球路径：原版 `powerview` 的 `highlightColor` 也用这个蓝 */
  cue: [0.18, 0.71, 0.99] as const,
  /** 母球撞后的去向 */
  cueAfter: [0.55, 0.82, 0.99] as const,
  /** 目标球路径合法 */
  targetOk: [0.95, 0.85, 0.25] as const,
  /** 目标球路径**不是**当前目标球（打进就是犯规） */
  targetBad: [0.85, 0.2, 0.15] as const,
  /** 幽灵球（母球撞上目标球那一瞬间的位置） */
  ghost: [0.92, 0.92, 0.92] as const,
  /** 目标球被撞那一刻的位置（原版 `segments[3]`） */
  ghostTarget: [0.6, 0.95, 0.6] as const,
};

export interface AimOverlay {
  setVisible(visible: boolean): void;
  /** 用一次预测结果刷新线条；`prediction` 为 null 时全部隐藏 */
  update(prediction: AimPrediction | null, targetIsLegal: boolean): void;
  dispose(): void;
}

/** 幽灵球圆圈的段数（够圆又够省） */
const GHOST_SEGMENTS = 28;

/**
 * 建瞄准辅助线。
 *
 * @param scene 场景
 * @param ballRadius 球半径（幽灵球用 `2R` 直径，与原版 `gunsight.setRadius(ballRadius)` 同口径）
 */
export function createAimOverlay(scene: BabylonNS.Scene, ballRadius: number): AimOverlay {
  /** 一条可更新的两点折线（所有直线段都用它） */
  const makeLine = (name: string, rgb: readonly [number, number, number]): BabylonNS.LinesMesh => {
    const mesh = BABYLON.MeshBuilder.CreateLines(
      name,
      { points: [new BABYLON.Vector3(0, 0, 0), new BABYLON.Vector3(0, 0, 0)], updatable: true },
      scene,
    );
    mesh.color = color3(rgb[0], rgb[1], rgb[2]);
    mesh.isPickable = false;
    // 与其它透明物一起后画（原版 `table2d` 也是高渲染组的做法）
    mesh.renderingGroupId = 1;
    mesh.setEnabled(false);
    return mesh;
  };

  /** 幽灵球圆圈：形状固定（半径 `2R` 的圆），每帧只改 `position` */
  const makeCircle = (name: string, rgb: readonly [number, number, number]): BabylonNS.LinesMesh => {
    const pts: BabylonNS.Vector3[] = [];
    for (let i = 0; i <= GHOST_SEGMENTS; i++) {
      const a = (i / GHOST_SEGMENTS) * Math.PI * 2;
      pts.push(
        new BABYLON.Vector3(Math.cos(a) * ballRadius * 2, AIM_LINE_Y, Math.sin(a) * ballRadius * 2),
      );
    }
    const mesh = BABYLON.MeshBuilder.CreateLines(name, { points: pts }, scene);
    mesh.color = color3(rgb[0], rgb[1], rgb[2]);
    mesh.isPickable = false;
    mesh.renderingGroupId = 1;
    mesh.setEnabled(false);
    return mesh;
  };

  const cueLine = makeLine('aim-cue-line', AIM_COLORS.cue);
  const cueAfterLine = makeLine('aim-cue-after-line', AIM_COLORS.cueAfter);
  const targetLine = makeLine('aim-target-line', AIM_COLORS.targetOk);
  const ghostCue = makeCircle('aim-ghost-cue', AIM_COLORS.ghost);
  const ghostTarget = makeCircle('aim-ghost-target', AIM_COLORS.ghostTarget);

  const all = [cueLine, cueAfterLine, targetLine, ghostCue, ghostTarget];
  const p0 = [new BABYLON.Vector3(0, 0, 0), new BABYLON.Vector3(0, 0, 0)];
  const p1 = [new BABYLON.Vector3(0, 0, 0), new BABYLON.Vector3(0, 0, 0)];
  const p2 = [new BABYLON.Vector3(0, 0, 0), new BABYLON.Vector3(0, 0, 0)];

  /** 线所在的**世界 y**：台面 + 一点点抬升（见 `AIM_LINE_Y` 的说明） */
  const lineY = PLAY_AREA.position.y + AIM_LINE_Y;

  let visible = false;

  const setAll = (on: boolean): void => {
    for (const m of all) m.setEnabled(on);
  };

  const setLine = (
    mesh: BabylonNS.LinesMesh,
    pts: BabylonNS.Vector3[],
    from: { x: number; z: number },
    dir: { x: number; z: number },
    length: number,
  ): boolean => {
    const len = Math.hypot(dir.x, dir.z);
    if (len < 1e-6 || length < 0.005) {
      mesh.setEnabled(false);
      return false;
    }
    pts[0].set(from.x, lineY, from.z);
    pts[1].set(from.x + (dir.x / len) * length, lineY, from.z + (dir.z / len) * length);
    BABYLON.MeshBuilder.CreateLines(mesh.name, { points: pts, instance: mesh }, scene);
    mesh.setEnabled(true);
    return true;
  };

  return {
    setVisible(next: boolean): void {
      visible = next;
      setAll(next);
    },

    update(prediction: AimPrediction | null, targetIsLegal: boolean): void {
      if (!visible || !prediction) {
        setAll(false);
        return;
      }

      const { p0: start, p1: impact, p2: targetHit, cue, target } = prediction;

      // ---- 第 1 段：母球路线 `p0 → (撞击点 | 预测终点)` ----
      const pathEnd = prediction.impactOccured ? impact : cue;
      const cueLen = Math.hypot(pathEnd.x - start.x, pathEnd.z - start.z);
      setLine(cueLine, p0, start, { x: pathEnd.x - start.x, z: pathEnd.z - start.z }, cueLen);

      if (!prediction.impactOccured) {
        cueAfterLine.setEnabled(false);
        targetLine.setEnabled(false);
        ghostCue.setEnabled(false);
        ghostTarget.setEnabled(false);
        return;
      }

      // ---- 第 2 段：幽灵球（母球撞上目标球那一刻的位置） ----
      ghostCue.position.set(impact.x, lineY, impact.z);
      ghostCue.setEnabled(true);

      // ---- 第 3 段：母球撞后路线（原版 `min(.5*(cue−p1)·d + .5*cueVSq, maxTime − d)`）----
      const distToImpact = cueLen;
      const along = (cue.x - impact.x) * (pathEnd.x - start.x) + (cue.z - impact.z) * (pathEnd.z - start.z);
      const afterLen = Math.min(
        0.5 * along + 0.5 * prediction.cueVSq,
        PREDICT_MAX_DISTANCE - distToImpact,
      );
      setLine(
        cueAfterLine,
        p1,
        impact,
        { x: cue.x - impact.x, z: cue.z - impact.z },
        afterLen,
      );

      if (!prediction.hasImpactTarget) {
        targetLine.setEnabled(false);
        ghostTarget.setEnabled(false);
        return;
      }

      // ---- 第 4 段：目标球幽灵（原版 `segments[3]`，`2R` 平面） ----
      ghostTarget.position.set(targetHit.x, lineY, targetHit.z);
      ghostTarget.setEnabled(true);

      // ---- 第 5 段：目标球路线（原版 `min(.5*targetVSq, .4)`）----
      const targetLen = Math.min(0.5 * prediction.targetVSq, 0.4);
      setLine(
        targetLine,
        p2,
        targetHit,
        { x: target.x - targetHit.x, z: target.z - targetHit.z },
        targetLen,
      );
      const c = targetIsLegal ? AIM_COLORS.targetOk : AIM_COLORS.targetBad;
      targetLine.color = color3(c[0], c[1], c[2]);
    },

    dispose(): void {
      for (const m of all) m.dispose();
    },
  };
}
