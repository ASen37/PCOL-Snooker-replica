/**
 * 22 个球的网格与材质。
 *
 * 来源：`1.chunk.js` 偏移 ≈41560 / ≈7070（2026-10 核对）
 *
 * ## 原版是怎么建球的
 *
 * ```js
 * const diameter = 2 * this._syncList.ballRadius;      // 0.0525
 * mesh = BABYLON.MeshBuilder.CreateSphere(name, { segments: SEGMENTS[lod], diameter }, scene);
 * mesh.radius = ballRadius;
 * mesh.rotationQuaternion ||= new BABYLON.Quaternion(0, 0, 0, 1);
 * // 每个球还挂一个 2.6 × 半径 的假接触阴影平面
 * ```
 *
 * 注意 **球是程序化生成的**，场景文件里没有任何球模型（docs/01 §4）。
 *
 * ## 球色表（`ballColors`，原版线性空间数值，逐字抄录）
 *
 * | 球号 | 线性 RGB | 换算到显示空间后 |
 * |---|---|---|
 * | 0 母球 | `[0.8, 0.6, 0.4]` | 米白（不是纯白——原版母球偏暖） |
 * | 1 红 | `[0.2, 0, 0.001]` | 红 |
 * | 2 黄 | `[0.5, 0.2, 0]` | 琥珀黄 |
 * | 3 绿 | `[0, 0.058546, 0.015527]` | 深绿 |
 * | 4 咖啡 | `[0.1, 0.017188, 0]` | 棕 |
 * | 5 蓝 | `[0.005218, 0.048421, 0.23805]` | 蓝 |
 * | 6 粉 | `[0.535055, 0.077231, 0.102762]` | 粉 |
 * | 7 黑 | `[0, 0, 0]` | 黑 |
 *
 * ⚠️ 这些是**线性空间的反射率**（原版材质是 PBR + IBL）。直接当成 sRGB 用会明显偏暗，
 *    所以这里做一次 `linear → sRGB` 转换再交给 `StandardMaterial.diffuseColor`。
 *
 * ## ⚠️ M1-2 第一步的范围
 *
 * 这一步只做**几何 + 纯色外观**，让「球出现在桌上」这个最直观的反馈先到位。
 * 原版的 `PcolDyIBLMaterial`（IBL + AO + 程序化数字贴图）属于后续步骤，
 * 依赖非标准 HDR 解码（`hdrTools`），见 docs/05 §1.2 / §3.1。
 */
import { BALL_SET, parseBallSet, PLAY_AREA } from '@pcol/sim-core';
import { BABYLON, color3, vec3, type BabylonNS } from '../engine/babylon.js';

/** 球色表：原版 `ballColors`（**线性空间**），逐字抄录 */
export const BALL_COLORS_LINEAR: Readonly<Record<number, readonly [number, number, number]>> = {
  0: [0.8, 0.6, 0.4],
  1: [0.2, 0, 0.001],
  2: [0.5, 0.2, 0],
  3: [0, 0.058546, 0.015527],
  4: [0.1, 0.017188, 0],
  5: [0.005218, 0.048421, 0.23805],
  6: [0.535055, 0.077231, 0.102762],
  7: [0, 0, 0],
};

/** 球号 → 中文名（调试与 HUD 用） */
export const BALL_NAMES: Readonly<Record<number, string>> = {
  0: '母球',
  1: '红',
  2: '黄',
  3: '绿',
  4: '咖啡',
  5: '蓝',
  6: '粉',
  7: '黑',
};

/**
 * 球体球面分段数。
 *
 * ⚠️ 原版按 LOD 取一个分段数表（`SEGMENTS[lod]`）；那张表在压缩代码里
 *    没有可靠地定位到，这里取一个固定值。球半径只有 2.6 cm，
 *    16 段在台面距离下已经看不出棱角；将来接 FPC 贴近观察时再按需要调高。
 */
const BALL_SEGMENTS = 16;

/** 线性 RGB → sRGB（显示空间） */
export function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** 取某个球号的显示空间颜色 */
export function ballDisplayColor(number: number): [number, number, number] {
  const lin = BALL_COLORS_LINEAR[number] ?? [0.5, 0.5, 0.5];
  return [linearToSrgb(lin[0]), linearToSrgb(lin[1]), linearToSrgb(lin[2])];
}

export interface BallMeshSet {
  /** 按球位数据的顺序，下标与物理世界的 `World.balls` 一一对应 */
  readonly meshes: BabylonNS.Mesh[];
  /** 球号 → 网格（同号的球只保留第一个，调试用） */
  readonly byNumber: ReadonlyMap<number, BabylonNS.Mesh>;
  dispose(): void;
}

export interface CreateBallsOptions {
  /** 球半径，默认取物理内核的参数（`params.ball.radius`） */
  radius?: number;
  /** 台面高度，默认真实台面高度 */
  tableY?: number;
  /** 调试：打印每个球的落位 */
  onBallCreated?: (index: number, number_: number, mesh: BabylonNS.Mesh) => void;
}

/**
 * 依物理内核的初始球位创建 22 个球。
 *
 * ⚠️ 位置数据来自 `@pcol/sim-core` 的 `BALL_SET`——**与实际物理世界共用同一份数据**，
 *    所以画面上看到的球位就是服务端权威模拟的初始球位，不存在两套坐标。
 *    这也意味着 M4a 之后「客户端播放关键帧」只需按同样的顺序更新这些网格的位置。
 */
export function createBalls(
  scene: BabylonNS.Scene,
  options: CreateBallsOptions = {},
): BallMeshSet {
  const radius = options.radius ?? 0.02625;
  const tableY = options.tableY ?? PLAY_AREA.position.y;
  const diameter = 2 * radius;

  const meshes: BabylonNS.Mesh[] = [];
  const byNumber = new Map<number, BabylonNS.Mesh>();
  const materials = new Map<number, BabylonNS.StandardMaterial>();

  const placements = parseBallSet(BALL_SET);

  for (let i = 0; i < placements.length; i++) {
    const pl = placements[i];

    // 同号的球共用同一个材质（15 个红球只建一份材质）
    let material = materials.get(pl.number);
    if (!material) {
      const [r, g, b] = ballDisplayColor(pl.number);
      material = new BABYLON.StandardMaterial(`ball-mat-${pl.number}`, scene);
      material.diffuseColor = color3(r, g, b);
      // 球是抛光树脂：高光紧、颜色偏白
      material.specularColor = color3(0.9, 0.9, 0.9);
      material.specularPower = 64;
      material.ambientColor = color3(0, 0, 0);
      materials.set(pl.number, material);
    }

    const mesh = BABYLON.MeshBuilder.CreateSphere(
      `ball-${i}-${BALL_NAMES[pl.number] ?? pl.number}`,
      { segments: BALL_SEGMENTS, diameter },
      scene,
    );
    mesh.position = vec3(pl.x, tableY + radius, pl.z);
    // 原版显式给了 rotationQuaternion，后续用四元数驱动旋转（关键帧里就是四元数）
    mesh.rotationQuaternion = new BABYLON.Quaternion(0, 0, 0, 1);
    mesh.material = material;
    // 球很小，用包围球做视锥剔除足够（默认即如此），但要允许它被灯光照到
    mesh.receiveShadows = false;

    meshes.push(mesh);
    if (!byNumber.has(pl.number)) byNumber.set(pl.number, mesh);
    options.onBallCreated?.(i, pl.number, mesh);
  }

  return {
    meshes,
    byNumber,
    dispose(): void {
      for (const m of meshes) m.dispose();
      for (const m of materials.values()) m.dispose();
      meshes.length = 0;
      materials.clear();
      byNumber.clear();
    },
  };
}
