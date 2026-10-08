/**
 * 袋口 / 出界分类几何（M3-2a 任务 0 的正式方案）。
 *
 * ## 要解决的问题
 *
 * `World.checkOutOfBounds()` 只有一个信号：**球心低于台面（0.88 m）**。
 * 这个信号同时覆盖两种完全不同的情形：
 *
 * | 情形 | 规则含义 | 判定结果 |
 * |---|---|---|
 * | 球从**袋口**掉下去 | 落袋（`potted`） | 正常进球 / 白球落袋 |
 * | 球被**抬头打飞**越过库边落到台外 | 出界（`outOfBounds`） | `Foul.OFF_TABLE` 犯规 |
 *
 * 在 M3-2a 之前，物理把同一个事件**同时**写进两个列表（见 `ShotLog.ts` 的历史注释），
 * 规则层因此无法区分「正常进球」与「把球打飞」。本模块提供判据。
 *
 * ## 判据与依据（实测，2026-10，见 `test/physics/offTable.test.ts`）
 *
 * **判据**：取球心**越过台面那一刻**的 `(x, z)`，与 `data/playArea.ts` 的
 * `POCKETS` 六个袋口中心比对，距离 ≤ `POCKET_CAPTURE_RADIUS` 判**落袋**，
 * 否则判**出界**。
 *
 * **为什么是「越台面那一刻」而不是停用后的位置**：
 * 两者在本引擎里实测**完全一致** —— 越界检测（`checkOutOfBounds`）先分类再停用，
 * 而球一旦被停用就不再被积分，位置不再变化（`internalStep` 会跳过 `!active` 的球）。
 * 所以直接用当步位置即可，不需要额外记录历史。
 * ⚠️ 因此**分类必须发生在 `inactivateBall()` 之前**（见 `World.checkOutOfBounds()`）。
 *
 * **半径为什么取 0.22 m**（实测数据的量级，不是拍脑袋）：
 *
 * | 情形 | 越台面点到最近袋口中心的距离 | 样本数 |
 * |---|---|---|
 * | 中袋直推落袋 | 0.0268 ~ **0.0815** | 124 |
 * | 角袋各种角度落袋（含擦袋口弹进） | 0.0259 ~ **0.2114** | 83 |
 * | 抬头满力飞出台面 | **1.3361** ~ 4.2818 | 7 |
 *
 * 取 `0.22`：比「落袋实测最大值」高约 4%，比「飞出实测最小值」低约 6 倍，
 * 两侧都有充足余量。角袋的落袋点能离袋口中心 0.21 之远，是因为
 * 球心越过台面平面时已经沿袋道方向前进了最多一个球径
 * （球离开台面边缘后先水平前进、再垂直下落），不是判据取宽了。
 *
 * ## ⚠️ 已知的取舍（如实记录）
 *
 * **贴着库边高速滚过中袋/角袋的球**，在本引擎里会在台面轮廓的转角缺口处
 * 掉下去（实测落点距袋口 0.09 ~ 0.13 m），按本判据会被判成**落袋**。
 * 这在几何上与「真的擦袋口进袋」无法区分（两者落点区间重叠），
 * 属于物理侧的库边/袋口几何在转角处的固有模糊，**不是本判据可以解决的**。
 * 取舍方向是安全的：把这种球判成落袋，比把正常进球判成 `Foul.OFF_TABLE` 代价小得多。
 *
 * ## 与插件的对应
 *
 * 插件**没有**这个判据——它直接拿宿主（原版）的 `pottedIndices` /
 * `outOfBoundsIndices` 两个列表（`extension.js` 第 1406 行）。
 * 原版的两个列表怎么来的，逆向资料里没有；本模块是本工程自己的补全，
 * 判据与阈值全部有实测支撑。
 */
import { POCKETS } from '../data/playArea.js';

/**
 * 袋口捕获半径（米）：球心越过台面时距最近袋口中心不超过它就判**落袋**。
 *
 * 依据见文件头的实测表（落袋最大 0.2114、飞出最小 1.3361）。
 */
export const POCKET_CAPTURE_RADIUS = 0.22;

/** 球心越过台面后的分类 */
export type BallOffTableKind = 'potted' | 'outOfBounds';

/** 分类结果（`potted` 时带命中的袋口号） */
export interface OffTableClassification {
  kind: BallOffTableKind;
  /** 命中的袋口号（`POCKETS` 下标；未落袋时 `-1`） */
  pocketIndex: number;
  /** 越台面点到最近袋口中心的距离（米）——日志/调试用 */
  distanceToPocket: number;
  /** 越台面点本身（`(x, z)` 平面；`y` 为台面高度） */
  position: { x: number; z: number };
}

/**
 * 找最近的袋口。
 *
 * @returns 最近袋口的下标与球心到它的距离（米）
 */
export function nearestPocket(x: number, z: number): { index: number; distance: number } {
  let bestIndex = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < POCKETS.length; i++) {
    const d = Math.hypot(POCKETS[i].x - x, POCKETS[i].z - z);
    if (d < bestDistance) {
      bestDistance = d;
      bestIndex = i;
    }
  }
  return { index: bestIndex, distance: bestDistance };
}

/** 到最近袋口中心的距离（米） */
export function distanceToNearestPocket(x: number, z: number): number {
  return nearestPocket(x, z).distance;
}

/**
 * 把「球心越过台面」这一刻分类成落袋或出界。
 *
 * @param x 球心 x（米，桌布坐标）
 * @param z 球心 z（米，桌布坐标）
 */
export function classifyOffTable(x: number, z: number): OffTableClassification {
  const { index, distance } = nearestPocket(x, z);

  if (distance <= POCKET_CAPTURE_RADIUS) {
    return {
      kind: 'potted',
      pocketIndex: index,
      distanceToPocket: distance,
      position: { x, z },
    };
  }
  return {
    kind: 'outOfBounds',
    pocketIndex: -1,
    distanceToPocket: distance,
    position: { x, z },
  };
}
