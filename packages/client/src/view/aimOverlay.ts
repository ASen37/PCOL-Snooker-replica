/**
 * 瞄准辅助线（M4a 的**简化版**）。
 *
 * ## ⚠️ 明确标注：这是简化版，原版方案见 `docs/10` §23.5
 *
 * 原版把瞄准线、准星（`gunsight`）、力度条、respoot 图标**全部**画在
 * `table2d` 这一层里——它是一个自定义的 `MeshBatch`（`1.chunk.js` @20580 的 `it`），
 * 用 `planebatch` 着色器批处理几十个带 UV 的小平面：
 *
 * ```js
 * new K("MeshBatchMat", e, "planebatch", {
 *   attributes: ["position","uv","alpha","color"],
 *   uniforms: ["world","viewProjection","border","textureSampler","maskSampler"],
 *   needAlphaBlending: !0 });
 * a.setTexture("sourceSampler", i /* table-ui.png *\/);
 * a.setTexture("maskSampler", n);
 * a.setVector4("border", new Vector4(playArea.x, playArea.z, size.w, size.h));
 * ```
 *
 * 而准星（`vt`）是 `table2d` 的子节点，靠 `syncPrediction(ctx, ballOn, maxTime)`
 * 把预测结果拆成 **5 段**平面（`segments[0..4]`，见 @32856）：
 * 母球路径 / 目标球路径 / 母球撞后路径 / 第三次撞击之前 / 第三次撞击之后，
 * 每段用 `setSegmentDistance` + `setSegAlpha` 控制长度与淡出，
 * 并靠 `setColorValid(bit)` 把「目标球是否是当前 ballOn」染成合法/非法两色。
 *
 * 完整移植那套批处理很重（要复刻 `MeshBatch`、`planebatch.fx`、
 * `table-ui.png` 的图集 UV 与 `border` uniform 的桌面裁剪），
 * **本轮先用「两条 `LinesMesh` + 一个幽灵球圆圈」代替**，只保留设计意图：
 *
 * | 原版 | 本实现 |
 * |---|---|
 * | 5 段平面（`segments[0..4]`） | 2 条折线（母球路径 + 目标球路径） |
 * | 图集贴图 `table-ui.png` | 纯色（`LinesMesh` 不吃光照与贴图） |
 * | `setColorValid(ballOn)` 合法/非法双色 | 目标球线按「是不是当前目标球」染黄/红 |
 * | `border` uniform 裁剪到台面内 | 不做裁剪（预测本身只走到首次撞击或 1.6 s） |
 *
 * 后续要接原版方案时，替换点是 `AimOverlay` 这一个类，
 * 上层的 `gview.ts` 只调用 `update(prediction, ballOn) / setVisible(bool)`。
 */
import { PLAY_AREA } from '@pcol/sim-core';
import { BABYLON, color3, type BabylonNS } from '../engine/babylon.js';

/** 预测结果里瞄准线真正要用的字段（`sim-core` 的 `PredictionCtx` 结构兼容） */
export interface AimPrediction {
  readonly p0: { x: number; y: number; z: number };
  readonly p1: { x: number; y: number; z: number };
  readonly p2: { x: number; y: number; z: number };
  readonly cue: { x: number; y: number; z: number };
  readonly target: { x: number; y: number; z: number };
  readonly targetNumber: number;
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
  /** 目标球路径合法 */
  targetOk: [0.95, 0.85, 0.25] as const,
  /** 目标球路径**不是**当前目标球（打进就是犯规） */
  targetBad: [0.85, 0.2, 0.15] as const,
  /** 幽灵球（母球撞上目标球那一瞬间的位置） */
  ghost: [0.92, 0.92, 0.92] as const,
};

export interface AimOverlay {
  setVisible(visible: boolean): void;
  /** 用一次预测结果刷新线条；`prediction` 为 null 时全部隐藏 */
  update(prediction: AimPrediction | null, targetIsLegal: boolean): void;
  dispose(): void;
}

/** 幽灵球圆圈的段数（够圆又够省） */
const GHOST_SEGMENTS = 24;

/**
 * 建瞄准辅助线。
 *
 * @param scene 场景
 * @param ballRadius 球半径（幽灵球用 `2R` 直径，与原版 `gunsight.setRadius(ballRadius)` 同口径）
 */
export function createAimOverlay(
  scene: BabylonNS.Scene,
  ballRadius: number,
): AimOverlay {
  /** 建一条两点的可更新折线（母球路径 / 目标球路径都用它） */
  const makeLine = (
    name: string,
    rgb: readonly [number, number, number],
  ): BabylonNS.LinesMesh => {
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

  const cueLine = makeLine('aim-cue-line', AIM_COLORS.cue);
  const targetLine = makeLine('aim-target-line', AIM_COLORS.targetOk);

  /*
   * 幽灵球圆圈：**形状固定**（半径 2R 的圆），每帧只改 `position`，
   * 所以不需要 `updatable`、也不需要每帧重建几何。
   */
  const circlePoints: BabylonNS.Vector3[] = [];
  for (let i = 0; i <= GHOST_SEGMENTS; i++) {
    const a = (i / GHOST_SEGMENTS) * Math.PI * 2;
    circlePoints.push(
      new BABYLON.Vector3(Math.cos(a) * ballRadius * 2, AIM_LINE_Y, Math.sin(a) * ballRadius * 2),
    );
  }
  const ghostCircle = BABYLON.MeshBuilder.CreateLines(
    'aim-ghost-circle',
    { points: circlePoints },
    scene,
  );
  ghostCircle.color = color3(AIM_COLORS.ghost[0], AIM_COLORS.ghost[1], AIM_COLORS.ghost[2]);
  ghostCircle.isPickable = false;
  ghostCircle.renderingGroupId = 1;
  ghostCircle.setEnabled(false);

  const cuePoints = [new BABYLON.Vector3(0, 0, 0), new BABYLON.Vector3(0, 0, 0)];
  const targetPoints = [new BABYLON.Vector3(0, 0, 0), new BABYLON.Vector3(0, 0, 0)];

  /** 线所在的**世界 y**：台面 + 一点点抬升（见 `AIM_LINE_Y` 的说明） */
  const lineY = PLAY_AREA.position.y + AIM_LINE_Y;

  let visible = false;

  const setAll = (on: boolean): void => {
    cueLine.setEnabled(on);
    targetLine.setEnabled(on);
    ghostCircle.setEnabled(on);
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

      // ---- 母球路径：p0 → p1（没撞到东西时用预测终点 cue）----
      const end = prediction.impactOccured ? prediction.p1 : prediction.cue;
      cuePoints[0].set(prediction.p0.x, lineY, prediction.p0.z);
      cuePoints[1].set(end.x, lineY, end.z);
      BABYLON.MeshBuilder.CreateLines(cueLine.name, { points: cuePoints, instance: cueLine }, scene);
      cueLine.setEnabled(true);

      if (!prediction.impactOccured) {
        targetLine.setEnabled(false);
        ghostCircle.setEnabled(false);
        return;
      }

      // ---- 幽灵球：母球撞上目标球的瞬间位置 ----
      ghostCircle.position.set(prediction.p1.x, lineY, prediction.p1.z);
      ghostCircle.setEnabled(true);

      if (!prediction.hasImpactTarget) {
        targetLine.setEnabled(false);
        return;
      }

      // ---- 目标球路径：被撞那一点 → 目标球被撞后的去向（固定画 0.5 m）----
      const dx = prediction.target.x - prediction.p2.x;
      const dz = prediction.target.z - prediction.p2.z;
      const len = Math.hypot(dx, dz);
      targetPoints[0].set(prediction.p2.x, lineY, prediction.p2.z);
      targetPoints[1].set(
        prediction.p2.x + (len > 1e-6 ? (dx / len) * 0.5 : 0),
        lineY,
        prediction.p2.z + (len > 1e-6 ? (dz / len) * 0.5 : 0),
      );
      BABYLON.MeshBuilder.CreateLines(
        targetLine.name,
        { points: targetPoints, instance: targetLine },
        scene,
      );
      const c = targetIsLegal ? AIM_COLORS.targetOk : AIM_COLORS.targetBad;
      targetLine.color = color3(c[0], c[1], c[2]);
      targetLine.setEnabled(true);
    },

    dispose(): void {
      cueLine.dispose();
      targetLine.dispose();
      ghostCircle.dispose();
    },
  };
}
