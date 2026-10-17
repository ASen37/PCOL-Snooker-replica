/**
 * 手中球摆位（ball in hand）的**纯逻辑**：落点合法性 + 射线求交。
 *
 * ## 🔴 T7 的搬迁说明（**先看这段**）
 *
 * 本模块原来住在 `client/src/view/placeBall.ts`，T7 把它整体搬进 `sim-core`，
 * 原因是**服务端与客户端必须跑同一份校验代码**（`docs/16 §6.6` 的原话：
 * 「服务端一校验就得重写一份 ⇒ 两份判定一定会漂移」）：
 *
 * ```
 * 客户端（预览绿/红）  ──┐
 *                        ├──> sim-core/rules/placeBall.ts  ← 唯一真相
 * 服务端（PLACE_BALL） ──┘
 * ```
 *
 * `client/src/view/placeBall.ts` 现在是**薄 re-export**，导出名与签名一字未改，
 * 所以 `view/placeBallView.ts` 与 `test/placeBall.test.ts` 一行都不用动。
 * 本次搬迁**没有改任何判据**（只把 import 换成包内相对路径）。
 *
 * ## 这个文件解决什么
 *
 * 主人的问题 2：「无法自由摆放母球」——`P` 键早就接到了 `host.onPlaceBall`，
 * 但只弹了一句「未实现」。缺的不是按键，而是**三件纯逻辑**：
 *
 * 1. **屏幕射线 → 台面落点**（原版 `GView.mouseCameraRay()` + `Model.isValidInHandPositionUnderRay`）；
 * 2. **落点合法性校验**（台面内 / 不与其他球重叠 / `inHand === 2` 时必须在 D 区内）；
 * 3. **`inHand` 的三态语义**（0/1/2）。
 *
 * 本模块**刻意不 import 任何渲染库**（也不用 DOM）：这样它既能在 Node 里被逐条单测
 * （`sim-core/test/rules/placeBall.test.ts`、`client/test/placeBall.test.ts`），
 * 又能被**服务端**直接调用做权威校验（T7 的 `Room.handlePlaceBall`）。
 *
 * ## 🔴 原版事实（回包核实，`reverse/bundles/1.chunk.js`）
 *
 * ### 1. `inHand` 三态（**逐字复刻**）
 *
 * ```js
 * // SnookerRules.resetGContext（@279160）—— 开球 / 重开一局
 * resetGContext(t) { t.inHand = 2; t.ballOn = RED; }
 *
 * // Model._onRespotCueballResponse（@75386）—— 放完球就把「限定区域」降掉
 * _onRespotCueballResponse(t,e,i,s) { t.respotIndexXYZ(0,e,i,s); this._gContext.inHand>1 && (this._gContext.inHand=1); … }
 *
 * // Model.isValidInHandPositionUnderRay（@76396）—— 合法性 = 射线∩平面 + 区域 + 不碰球
 * isValidInHandPositionUnderRay(t,e,i,s) {
 *   return !!this._locRef && (!!this._locRef.intersectionRayValidRegionPlane(t,e,s) &&
 *          (!!this._locRef.projectionInSideValidRegion(s.x,s.y,s.z) && (s.y=i.spotY,!i.touchBalls(0,s))))
 * }
 *
 * // Simulator.touchBalls（@274531）—— 重叠判定带 1.02 的余量
 * touchBalls(t,e,i) { void 0===i&&(i=1.02*this.ballRadius); const s=i+this.ballRadius, n=s*s-EPS; … distSq < n … }
 * ```
 *
 * | `inHand` | 含义 | 可放区域（`docs/07` §2.2 的表） |
 * |---|---|---|
 * | `0` | 不在手中 | **不可移动** |
 * | `1` | 在手中（**已摆过一次**） | **仅 D 区内**（原版 snooker 的 `_dArea`，与 2 档同区域） |
 * | `2` | 在手中 + 限定区域 | **仅 D 区内**（原版 `_dArea.projectionInside`） |
 *
 * ### 2. 🔴 **「逐字复刻 vs 等价替代」的分界（必须说清）**
 *
 * | 项 | 原版 | 本实现 | 定性 |
 * |---|---|---|---|
 * | D 区几何 | config `dArea={cx:-1.04,cz:0,sx:-1.33,sz:0}` ⇒ 圆心 `(-1.04,0)`、半径 `0.29`、弧朝 −x 的半圆 | 圆心 = `BALL_SET` 咖啡球球位、半径 = `D_AREA_RADIUS`、朝 −x 半圆 | **等价**（三方交叉验证，见 `view/tableMarkings.ts` 文件头） |
 * | 区域判定的**平面** | 射线与「区域所在平面」求交（`_dArea.intersectionWithRay`，`maxT=10`） | 射线与**台面平面** `y = PLAY_AREA.position.y` 求交 | **等价**（两者是同一个水平面） |
 * | 射线在相机背后 | `t<0` 被**夹到 0**（落点 = 相机位置），于是可能「放在自己脚下」 | `t<0` 直接判**没有交点**（预览隐藏） | **等价替代**（更严；原版那条夹取在抬头看天时会把球放到台面上，是它的边角行为） |
 * | `inHand===1` 的区域 | snooker 类把 `projectionInSideValidRegion` 整段重写成 `_dArea`（@8251）⇒ **任何**手中球都只能放 D 区 | 同左：`1` 与 `2` 都是「仅 D 区」 | **逐字复刻**（2026-11 修正：上一版把 1 档做成整张台面，是照 `docs/07 §2.2` 的表读错了） |
 * | 台面范围 | `Model.pointProjectionOnTable` = 台面**布料多边形**（`ground`，含库边下方与袋口豁口） | `CUSHION_BOUNDS` 推导出的**库边鼻线矩形**，再向内收一个球半径 | **等价替代**（更严且物理自洽：球心离库边鼻线至少一个半径，球才不会嵌进库里） |
 * | 重叠余量 | `1.02 × ballRadius` | 同左（`TOUCH_MARGIN_FACTOR`） | **逐字复刻** |
 * | 预览反馈 | `respotIcon1` 贴在落点、合法 `HOT`/非法 `RED`、`alpha=0.8`；`respotIcon0` 是母球当前位置的旋转白环 | 预览球（绿=合法 / 红=非法）+ HUD 文案 | **等价替代**（本工程没有 `table2d` 批处理的贴花层，改用一颗真球大小的半透明球，更直观） |
 *
 * ### 3. 摆位态的输入语义（**逐字复刻** `je` = inHand 子控制组，@84838 起）
 *
 * ```js
 * "80|27": { down: () => { this._evtBus.emit(Ge.SWITCH,"gaming") }, ss: READY },   // P 或 Esc → 退出摆位
 * "68|39" / "65|37": orbit（按住绕桌）                                            // 摆位中仍可绕桌
 * "87|38": { down: () => { SWITCH "gaming"; t.gotoState1() } }                    // W → 退出摆位并进瞄准
 * press:   { fn: (t,e) => { … !this._isValidSpot || this._needsUpdate || this._model.reqRespotCueball(this._spot, this._simulator) } }
 * move:    { fn: (t,e) => { this._mouseX=t; this._mouseY=e; this._needsUpdate=!0 } }
 * ```
 *
 * 即：**左键放下**、`Esc`/`P` 取消、`W` 回瞄准、摆位时 `_fpc.gotoState0()`（站起 ⇒ 球杆与瞄准线自动隐藏）。
 * 唯一的有意差异：原版要求「先有一次 move 事件算出落点、且落点算完之后鼠标没再动过」
 * （`!this._isValidSpot || this._needsUpdate` 才放），也就是**第一次点击只用来取点**；
 * 本实现允许「点哪放哪」（点击位置直接算落点），对主人更好用。
 *
 * ## 依赖红线
 *
 * 只用**本包自己的公开数据**（`data/ballSet.ts` 的 `BALL_SET`、`data/playArea.ts` 的
 * `CUSHION_BOUNDS` / `D_AREA_RADIUS` / `PLAY_AREA`），**不另抄任何数字**（任务书硬要求）。
 * 仍然零渲染依赖（`tsconfig` 的 `lib` 故意不含 `DOM`）。
 */
import { BALL_SET, parseBallSet } from '../data/ballSet.js';
import { CUSHION_BOUNDS, D_AREA_RADIUS, PLAY_AREA } from '../data/playArea.js';

// ---------------------------------------------------------------- 台面几何

/** 三维点（避免依赖任何渲染库的 `Vector3`） */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** 台面上的一颗球（重叠判定只需要这些） */
export interface BallLike {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** 不在台面上的球（落袋 / 未上场）不参与重叠判定；缺省视为在台面上 */
  readonly active?: boolean;
}

/**
 * 判定「袋口外角」的 |z| 门槛。
 *
 * `CUSHION_BOUNDS` 里 |z| ≥ 0.925 的顶点是袋口外角（`0.925` / `0.978` / `1.005`），
 * 它们不属于库边**鼻线**。0.92 这个门槛与 `view/tableMarkings.ts` 的
 * `BAULK_LINE_HALF_LENGTH` 推导用的是同一个判据（那边叫 `POCKET_CORNER_MIN_ABS_Z`）。
 */
const POCKET_CORNER_MIN_ABS_Z = 0.92;

/**
 * 由 `CUSHION_BOUNDS` 推导「库边鼻线矩形」的半尺寸（**不手抄数字**）。
 *
 * 1. **长库鼻线的 |z|**：取所有 |z| < 0.92 的顶点，最大 |z| = `0.897`；
 * 2. **端库鼻线的 |x|**：取 **|z| 恰好等于上一步那条鼻线**的顶点（也就是四条
 *    鼻线的端点），最大 |x| = `1.713` —— 袋口外角那些顶点的 |z| 不是 0.897，
 *    自然被排除在外。
 *
 * 这个矩形就是「球心允许活动的合法范围」再加上一个球半径的退让之前的样子：
 * 球贴着库边停下时球心正好落在 `half - radius` 上，所以下面判据取 `<=`。
 */
export function deriveCushionRect(bounds: readonly number[] = CUSHION_BOUNDS): {
  halfX: number;
  halfZ: number;
} {
  let halfZ = 0;
  for (let i = 1; i < bounds.length; i += 2) {
    const z = Math.abs(bounds[i] ?? 0);
    if (z < POCKET_CORNER_MIN_ABS_Z && z > halfZ) halfZ = z;
  }
  let halfX = 0;
  for (let i = 0; i + 1 < bounds.length; i += 2) {
    if (Math.abs(bounds[i + 1] ?? 0) !== halfZ) continue;
    const x = Math.abs(bounds[i] ?? 0);
    if (x > halfX) halfX = x;
  }
  return { halfX, halfZ };
}

/** 库边鼻线矩形的半尺寸（`view/tableMarkings.ts` 用的是同一份 `CUSHION_BOUNDS`） */
export const CUSHION_RECT: Readonly<{ halfX: number; halfZ: number }> =
  deriveCushionRect(CUSHION_BOUNDS);

/** 台面（布料）高度 —— 球心高度 = 它 + 球半径（与 `sim-core` 的 `createWorld` 同源） */
export const TABLE_PLANE_Y: number = PLAY_AREA.position.y;

/**
 * D 区圆心（世界 x/z）= **咖啡球球位** = 开球线中点。
 *
 * 与原版 config `dArea.cx/cz = (-1.04, 0)` 一致；
 * `view/tableMarkings.ts` 的 `D_AREA_CENTRE` 是同一个推导（那边从 `BALL_SET` 取 4 号球）。
 */
export const D_AREA_CENTRE: Readonly<{ x: number; z: number }> = (() => {
  const brown = parseBallSet(BALL_SET).find((b) => b.number === 4);
  if (!brown) throw new Error('BALL_SET 里没有 4 号球（咖啡球）——D 区圆心就是它的球位');
  return { x: brown.x, z: brown.z };
})();

/**
 * D 区半径 —— **直接用本包的规则常数**（0.29），不另写一个数。
 *
 * 该常数在原版里由 config `dArea.sx - dArea.cx = -1.33 - (-1.04)` 得到，
 * 也等于黄/绿球的 |z|（它们正好在 D 的直径两端）——三方交叉验证见
 * `view/tableMarkings.ts` 的 `D_RADIUS` 注释与 `test/tableMarkings.test.ts`。
 */
export const D_RADIUS: number = D_AREA_RADIUS;

/** D 弧朝 −x（朝开球端）——原版 `_dArea.arcDir`（config `sx < cx`）。 */
export const D_ARC_DIRECTION_X = -1;

/**
 * 球心是否落在台面（可击球区）内。
 *
 * 判据：球心到四条库边**鼻线**的距离 ≥ 球半径，即 `|x| ≤ halfX - r` 且 `|z| ≤ halfZ - r`。
 * 球贴着库边停下时取等号，所以是 `<=`。
 */
export function isBallCentreOnTable(
  x: number,
  z: number,
  radius: number,
  rect: Readonly<{ halfX: number; halfZ: number }> = CUSHION_RECT,
): boolean {
  if (!(radius >= 0)) return false;
  return Math.abs(x) <= rect.halfX - radius && Math.abs(z) <= rect.halfZ - radius;
}

/**
 * 球心是否落在 D 区内（**半圆**）。
 *
 * 逐字对应原版 `_dArea.projectionInside(x,y,z)`（@275946）：
 * ```js
 * projectionInside(t,e,i) {
 *   if (TmpV.set(t,e,i).sub(this._center).dot(this._arcDir) < 0) return false;  // 必须在弧的方向那一侧
 *   … s.addScaled(normal, -r).distanceToSq(center) <= radius*radius                   // 且在圆内
 * }
 * ```
 * `arcDir = (−1,0,0)` ⇒ 半平面判据是 `x ≤ cx`（取等号 = 落在开球线上，算 D 区内）。
 */
export function isInDArea(x: number, z: number): boolean {
  const dx = x - D_AREA_CENTRE.x;
  const dz = z - D_AREA_CENTRE.z;
  if (dx * D_ARC_DIRECTION_X < 0) return false; // dx > 0 ⇒ 在开球线另一侧
  return dx * dx + dz * dz <= D_RADIUS * D_RADIUS;
}

// ---------------------------------------------------------------- 重叠判定

/**
 * 重叠判定的余量系数（**逐字复刻**原版 `Simulator.touchBalls` 的 `1.02 * ballRadius`）。
 *
 * 于是两颗球的**球心距**门槛 = `r + 1.02r = 2.02r`（比几何相切的 `2r` 多 2% 余量）。
 */
export const TOUCH_MARGIN_FACTOR = 1.02;

/** 浮点余量：球心距恰好等于门槛时不算重叠（原版 `touchBalls` 里的 `- EPS`） */
const TOUCH_EPS = 1e-9;

/**
 * 落点是否与任何一颗**在台面上的**球重叠。
 *
 * @returns 重叠球的**下标**（调用方用它取球号写提示）；不重叠返回 `-1`
 */
export function overlapsAnyBall(
  x: number,
  z: number,
  radius: number,
  balls: readonly BallLike[],
  ignoreIndex = -1,
): number {
  const limit = (radius * TOUCH_MARGIN_FACTOR + radius) ** 2;
  for (let i = 0; i < balls.length; i++) {
    if (i === ignoreIndex) continue;
    const b = balls[i];
    if (!b || b.active === false) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    if (dx * dx + dz * dz < limit - TOUCH_EPS) return i;
  }
  return -1;
}

// ---------------------------------------------------------------- 合法性校验

/** 落点被拒的原因码 */
export const PlaceReject = {
  OK: 'ok',
  NOT_IN_HAND: 'not-in-hand',
  OUTSIDE_TABLE: 'outside-table',
  OUTSIDE_D_AREA: 'outside-d-area',
  OVERLAP: 'overlap',
  NO_TABLE_HIT: 'no-table-hit',
} as const;

export type PlaceRejectValue = (typeof PlaceReject)[keyof typeof PlaceReject];

/** 落点校验结果 */
export interface PlacementVerdict {
  readonly ok: boolean;
  readonly code: PlaceRejectValue;
  /** 中文原因（直接可以丢给 HUD，也可以直接当服务端 `ERROR` 的 message） */
  readonly reason: string;
  /** 重叠球的下标（`code === OVERLAP` 时有效，否则 −1） */
  readonly overlapIndex: number;
}

const REASON_TEXT: Readonly<Record<PlaceRejectValue, string>> = {
  [PlaceReject.OK]: '可以放在这里',
  [PlaceReject.NOT_IN_HAND]: '母球不在手中（手中球才能摆位）',
  [PlaceReject.OUTSIDE_TABLE]: '台面之外：球必须完整落在库边内沿以内',
  // 手中球（开球或犯规后都一样）只能放 D 区 —— 原版 snooker 的投影无条件走 `_dArea`
  [PlaceReject.OUTSIDE_D_AREA]: '手中球：母球只能放在 D 区内',
  [PlaceReject.OVERLAP]: '与另一颗球重叠，请稍微移开',
  [PlaceReject.NO_TABLE_HIT]: '鼠标没指向台面',
};

export interface PlacementRequest {
  /** 落点（球心在世界 x/z 上的投影） */
  readonly x: number;
  readonly z: number;
  /** 球半径（母球用 `cue.radius`，正常是 `getParams().ball.radius`） */
  readonly radius: number;
  /** 手中球等级：0 = 不在手中；1 = 台面任意位置；2 = 仅 D 区 */
  readonly inHand: number;
  /** 是否要求「必须在手中」（母球摆位 ✅；摆球编辑器 ❌，它只受台面/重叠约束） */
  readonly requireInHand?: boolean;
  /** 参与重叠判定的球（含被判定的那一颗，用 `ignoreIndex` 排除自己） */
  readonly balls?: readonly BallLike[];
  /** 被判定的球在 `balls` 里的下标（排除自己，否则永远与自己重叠） */
  readonly ignoreIndex?: number;
}

/**
 * 落点合法性（**纯函数**，全部判定逻辑都在这里，因此可以逐条单测）。
 *
 * 顺序与原版一致：手中球 → 区域 → 不碰球（原版 `reqRespotCueball` 先区域后 `touchBalls`）。
 *
 * ⚠️ 服务端（`Room.handlePlaceBall` → `TableAuthority.placeCueBall`）调的就是**这一个函数**：
 *    「客户端显示合法、服务端判定非法」这类分歧在结构上就不存在了。
 */
export function validatePlacement(req: PlacementRequest): PlacementVerdict {
  const { x, z, radius, inHand } = req;
  const fail = (code: PlaceRejectValue, overlapIndex = -1): PlacementVerdict => ({
    ok: false,
    code,
    reason: REASON_TEXT[code],
    overlapIndex,
  });

  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || radius <= 0) {
    return fail(PlaceReject.NO_TABLE_HIT);
  }
  if (req.requireInHand !== false && !(inHand > 0)) return fail(PlaceReject.NOT_IN_HAND);
  if (!isBallCentreOnTable(x, z, radius)) return fail(PlaceReject.OUTSIDE_TABLE);
  /*
   * 🔴 原版 `projectionInSideValidRegion` **不看 `inHand`**：snooker 类把它整段重写成
   *
   * ```js
   * projectionInSideValidRegion(t, e, i) { return this._dArea.projectionInside(t, e, i) }   // @8251
   * ```
   *
   * ⇒ **任何**手中球（等级 1 与 2）都只能放 D 区。等级只影响「要不要自动进摆位」
   * （原版 @5430 的 `inHand === 2`）与「再按 P 才能再摆」，**不影响可放区域**。
   *
   * 2026-11 主人实测：「为什么我都能放到 D 形区外面了」——上一版把等级 1 实现成
   * 「整张台面」（照 `docs/07 §2.2` 的表），那比原版宽松一档，是错的。
   */
  if (inHand > 0 && !isInDArea(x, z)) return fail(PlaceReject.OUTSIDE_D_AREA);

  const overlap = overlapsAnyBall(x, z, radius, req.balls ?? [], req.ignoreIndex ?? -1);
  if (overlap >= 0) return fail(PlaceReject.OVERLAP, overlap);

  return { ok: true, code: PlaceReject.OK, reason: REASON_TEXT[PlaceReject.OK], overlapIndex: -1 };
}

// ---------------------------------------------------------------- 射线求交

/**
 * 射线 ∩ 水平台面。
 *
 * 对应原版 `_dArea.intersectionWithRay(origin, direction, out, 10)`（@189820）——
 * 那个函数求的就是「射线与区域所在平面」的交点，而区域平面与台面是同一个水平面：
 * ```js
 * intersectionWithRay(t,e,i,s=9999) { const o=this.signedDistance(t), h=o/-this.normal.dot(e);
 *   return !(h<-l||h>s) && (h<0&&(h=0), i.copy(t).addScaled(e,h), !0) }
 * ```
 *
 * ⚠️ 唯一的差异：`t < 0`（平面在相机背后，例如抬头看天花板）时原版会把它**夹到 0**
 *    ⇒ 落点 = 相机在地面上的投影；本实现直接返回 `null`（预览隐藏）。理由见文件头对照表。
 *
 * @param origin 射线起点（相机位置）
 * @param dir 射线方向（**不必是单位向量**；Babylon 的拾取射线是单位向量）
 * @param planeY 台面高度
 */
export function rayTablePoint(origin: Point3, dir: Point3, planeY: number): Point3 | null {
  const denom = dir.y;
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-9) return null; // 与台面平行
  const t = (planeY - origin.y) / denom;
  if (!Number.isFinite(t) || t < 0) return null;
  return { x: origin.x + dir.x * t, y: planeY, z: origin.z + dir.z * t };
}

/**
 * 射线 ∩ 球（用于摆球编辑器的「点一颗球选中」）。
 *
 * @returns 沿射线的参数 `t`（> 0）；没打中返回 `null`
 */
export function raySphereHit(
  origin: Point3,
  dir: Point3,
  centre: Point3,
  radius: number,
): number | null {
  const ox = origin.x - centre.x;
  const oy = origin.y - centre.y;
  const oz = origin.z - centre.z;
  const a = dir.x * dir.x + dir.y * dir.y + dir.z * dir.z;
  if (!(a > 1e-18)) return null;
  const b = 2 * (ox * dir.x + oy * dir.y + oz * dir.z);
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t0 = (-b - sq) / (2 * a);
  const t1 = (-b + sq) / (2 * a);
  if (t0 > 1e-6) return t0;
  if (t1 > 1e-6) return t1;
  return null; // 球在相机背后
}

/** 射线打中的**最近**一颗球（`balls` 里的下标）；没打中任何球返回 `-1` */
export function pickNearestBall(
  origin: Point3,
  dir: Point3,
  balls: readonly (BallLike & { readonly y?: number })[],
): number {
  let best = -1;
  let bestT = Number.POSITIVE_INFINITY;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (!b || b.active === false) continue;
    const t = raySphereHit(
      origin,
      dir,
      { x: b.x, y: b.y ?? TABLE_PLANE_Y + b.radius, z: b.z },
      b.radius,
    );
    if (t === null || t >= bestT) continue;
    bestT = t;
    best = i;
  }
  return best;
}

// ---------------------------------------------------------------- 小工具

/** 球心高度 = 台面 + 半径（与 `sim-core` 的 `setup.ts` 同源） */
export function ballCentreY(radius: number, tableY: number = TABLE_PLANE_Y): number {
  return tableY + radius;
}

/**
 * 把「屏幕射线 → 台面落点 → 合法性」串成一步（`view/placeBallView.ts` 的每帧预览用它）。
 *
 * @returns 命中台面时给出 `{ spot, verdict }`；射线与台面无交点时返回 `null`
 */
export function resolvePlacement(
  origin: Point3,
  dir: Point3,
  request: Omit<PlacementRequest, 'x' | 'z'>,
  planeY: number = TABLE_PLANE_Y,
): { spot: Point3; verdict: PlacementVerdict } | null {
  const spot = rayTablePoint(origin, dir, planeY);
  if (!spot) return null;
  return { spot, verdict: validatePlacement({ ...request, x: spot.x, z: spot.z }) };
}
