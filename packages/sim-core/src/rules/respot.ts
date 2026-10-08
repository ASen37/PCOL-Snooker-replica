/**
 * 彩球重摆落点 / 台面剩余分 / 认输判定（**插件逐字移植**）。
 *
 * ## 出处（改动实现时不要删）
 *
 * `reference/pcol-snooker-enhancements/extension.js`（PCOL Snooker Rules Patch 0.2.6）：
 *
 * | 插件函数 | 插件行号 | 本文件 |
 * |---|---|---|
 * | `pinkRespotX(balls, pink, minX, maxX)` | @35 | `pinkRespotX()` |
 * | `touchingStatus({...})` | @67 | `touchingStatus()` —— 在 `rules/ballView.ts`（贴球是球视图的属性） |
 * | `remainingPoints(balls, ballOn, {freeBall})` | @75 | `remainingPoints()` |
 * | `concessionStatus({...})` | @85 | `concessionStatus()` |
 *
 * ## ⚠️ 坐标系语义（插件第 33–34 行的注释，必须保留这层含义）
 *
 * > PCOL's x axis runs from Baulk to the black end. Leave a small gap beyond
 * > the touching tolerance, and only consider Baulk after the top side is full.
 *
 * ——「**PCOL 的 x 轴从开球区（Baulk）指向黑球端**。留出略大于贴球容差的间隙；
 *    只有在（黑球端的）顶库方向排满之后，才回头考虑开球区一侧。」
 *
 * 本工程的坐标系与之一致：`BALL_SET` 里黄/绿/棕在 `x = −1.04`（开球区），
 * 黑球在 `x = 1.42`（黑球端），粉球在 `x = 0.86`。所以 `pinkRespotX()`
 * 的「先往 +x 找空位、不行再往 −x 退」在本工程里就是
 * 「先往黑球端让、顶库排满了才往开球区让」——这正是插件的语义。
 *
 * ## 常量核对（本工程 vs 插件假设）
 *
 * | 量 | 插件 | 本工程 | 数据源 |
 * |---|---|---|---|
 * | 球半径 | `RADIUS = 0.02625` | `getParams().ball.radius` / `masks.RADIUS` | docs/07 §1.3、`params.ts` |
 * | 贴球容差 | `TOUCH_EPS = 1e-5` | 同值（`masks.TOUCH_EPS`） | 插件第 26 行 |
 * | 粉球点 x | 宿主 `b.spot.x` | `data/ballSet.ts` 的 `6, 0.86, 0` | docs/07 §1.1 |
 * | 台面 x 范围 | 宿主 `ground.size.x` | `PLAY_AREA.width = 3.66`（实测网格 ±1.7969） | docs/07 §1.4、`meshLoader` 实测 |
 *
 * ⚠️ 插件里乘 8 / 27 / 7 的常量（`remainingPoints`）是**斯诺克分值**，与台面尺寸无关，
 *    原样保留。
 */
import { COLOUR_ALL, RED, TOUCH_EPS, ballOnNumbers, type BallView, radiusOf } from './ballView.js';
import { PLAY_AREA } from '../data/playArea.js';

// ---------------------------------------------------------------- 粉球重摆

/** 粉球球号（球号约定 0 白、1 红、2 黄、3 绿、4 棕、5 蓝、**6 粉**、7 黑） */
export const PINK_BALL_NUMBER = 6;

/**
 * 台面在 x 方向的可用范围（粉球重摆的 `minX` / `maxX`）。
 *
 * 来源：`data/playArea.ts` 的 `PLAY_AREA.width = 3.66`（台面中心 x = 0）。
 * 插件取的是宿主 `ground.centerPosition.x ± ground.size.x / 2 - margin`，
 * 其中 `margin = 球半径 + 2·TOUCH_EPS`（插件第 825 行）。
 * 本工程台面高度方向的实际网格是 ±1.7969（比 `width / 2 = 1.83` 略窄，
 * 因为台面轮廓在角部有凹口），但重摆只沿 x 找空位、y/z 固定在粉球点，
 * 用 `PLAY_AREA` 的官方尺寸即可（与插件「取整张台面尺寸」的口径一致）。
 *
 * @param radius 球半径（默认从 `params` 取，测试可显式传）
 */
export function pinkRespotBounds(radius: number): { minX: number; maxX: number } {
  const margin = radius + 2 * TOUCH_EPS;
  const half = PLAY_AREA.width / 2;
  return { minX: -half + margin, maxX: half - margin };
}

/**
 * 粉球重摆的 x 落点（在六分点附近沿 x 轴找第一个空位）。
 *
 * **逐字移植**自插件 `pinkRespotX(balls, pink, minX, maxX)`
 * （`extension.js` 第 33–65 行）：
 *
 * ```js
 * // PCOL's x axis runs from Baulk to the black end. Leave a small gap beyond
 * // the touching tolerance, and only consider Baulk after the top side is full.
 * function pinkRespotX(balls, pink, minX, maxX) {
 *   const intervals=[];
 *   for(const b of balls){
 *     if(!active(b)||b.i===pink.i)continue;
 *     const rr=radius(pink)+radius(b)+2*TOUCH_EPS;
 *     const across=(b.y-pink.y)**2+(b.z-pink.z)**2;
 *     if(across>=rr*rr)continue;
 *     const half=Math.sqrt(rr*rr-across);
 *     intervals.push([b.x-half,b.x+half]);
 *   }
 *   intervals.sort((a,b)=>a[0]-b[0]);
 *   const blocked=[];
 *   for(const range of intervals){
 *     const last=blocked[blocked.length-1];
 *     if(last&&range[0]<last[1])last[1]=Math.max(last[1],range[1]);
 *     else blocked.push(range);
 *   }
 *   let x=pink.x;
 *   for(const [left,right] of blocked){
 *     if(x<=left)break;
 *     if(x<right)x=right;
 *   }
 *   if(x<=maxX)return x;
 *   x=pink.x;
 *   for(let i=blocked.length-1;i>=0;i--){
 *     const [left,right]=blocked[i];
 *     if(x>=right)break;
 *     if(x>left)x=left;
 *   }
 *   return x>=minX?x:null;
 * }
 * ```
 *
 * 算法含义：
 * 1. 把每颗「与粉球在**垂直于 x 的平面**上投影相交」的球，投影成 x 轴上一段**禁区**；
 * 2. 合并重叠的禁区；
 * 3. 从粉球点出发**沿 +x**（黑球端方向）找第一个空位；
 * 4. +x 方向排满（超出 `maxX`）则回头**沿 −x**（开球区方向）找；
 * 5. 两侧都没有 → 返回 `null`（调用方应当报错或换摆法）。
 *
 * @param balls 全部球（含粉球自己；非活跃球会被跳过）
 * @param pink 粉球（用 `i` 排除自己，用 `x/y/z` 作为起算点与横向基准）
 * @param minX 允许的最小 x（默认由 `pinkRespotBounds()` 给出）
 * @param maxX 允许的最大 x
 */
export function pinkRespotX(
  balls: readonly BallView[],
  pink: BallView,
  minX: number,
  maxX: number,
): number | null {
  // ---- 1. 投影成 x 轴禁区 ----
  const intervals: [number, number][] = [];
  for (const b of balls) {
    if (!b.active || b.i === pink.i) continue;
    const rr = radiusOf(pink) + radiusOf(b) + 2 * TOUCH_EPS;
    const across = (b.y - pink.y) ** 2 + (b.z - pink.z) ** 2;
    if (across >= rr * rr) continue;
    const half = Math.sqrt(rr * rr - across);
    intervals.push([b.x - half, b.x + half]);
  }

  // ---- 2. 合并 ----
  intervals.sort((a, b) => a[0] - b[0]);
  const blocked: [number, number][] = [];
  for (const range of intervals) {
    const last = blocked[blocked.length - 1];
    if (last && range[0] < last[1]) last[1] = Math.max(last[1], range[1]);
    else blocked.push([range[0], range[1]]);
  }

  // ---- 3. 先往 +x（黑球端）找 ----
  let x = pink.x;
  for (const [left, right] of blocked) {
    if (x <= left) break;
    if (x < right) x = right;
  }
  if (x <= maxX) return x;

  // ---- 4. 再往 −x（开球区）找 ----
  x = pink.x;
  for (let i = blocked.length - 1; i >= 0; i--) {
    const [left, right] = blocked[i];
    if (x >= right) break;
    if (x > left) x = left;
  }
  return x >= minX ? x : null;
}

// ---------------------------------------------------------------- 剩余分

/**
 * 台面剩余分数（用于认输判定）。
 *
 * **逐字移植**自插件 `remainingPoints(balls, ballOn, {freeBall})`
 * （`extension.js` 第 75–82 行）：
 *
 * ```js
 * function remainingPoints(balls, ballOn, {freeBall = false} = {}) {
 *   if (!ballOn || ballOn === 65535) return 0;
 *   const live = balls.filter(b => active(b) && b.n > 0);
 *   const reds = live.filter(b => b.n === 1).length;
 *   let maximum = reds || ballOn === COLOUR_ALL ? reds * 8 + 27 + (ballOn === COLOUR_ALL ? 7 : 0)
 *                                               : live.filter(b => b.n >= 2).reduce((sum,b) => sum+b.n,0);
 *   if (freeBall) maximum += ballOn === RED ? 8 : ballOn === COLOUR_ALL ? 7 : ballOnNumbers(ballOn)[0] || 0;
 *   return maximum;
 * }
 * ```
 *
 * 算法的分段：
 * - 掩码为 0 或 65535（`0xFFFF` = 「本局结束」）→ **0 分**；
 * - **还有红球**，或已进入彩球阶段（`ballOn === COLOUR_ALL`）→
 *   `红球数 × 8 + 27`（27 = 2+3+4+5+6+7，收官彩球满分），
 *   彩球阶段再加 7（打进彩球后要打的那颗黑球）；
 * - **红球清完且正打某颗彩球** → 台面彩球分值之和（`Σ 球号`）。
 * - `freeBall` 时按「自由球当目标球计分」补一份分值（红球 8 分、彩球阶段 7 分、
 *   否则取该掩码里第一颗目标球的分值）。
 *
 * @param balls 全部球
 * @param ballOn 目标球位掩码
 * @param options `freeBall` = 本杆有自由球可用
 */
export function remainingPoints(
  balls: readonly BallView[],
  ballOn: number,
  options: { freeBall?: boolean } = {},
): number {
  const { freeBall = false } = options;
  if (!ballOn || ballOn === 65535) return 0;

  const live = balls.filter((b) => b.active && b.n > 0);
  const reds = live.filter((b) => b.n === 1).length;

  let maximum =
    reds || ballOn === COLOUR_ALL
      ? reds * 8 + 27 + (ballOn === COLOUR_ALL ? 7 : 0)
      : live.filter((b) => b.n >= 2).reduce((sum, b) => sum + b.n, 0);

  if (freeBall) {
    maximum +=
      ballOn === RED ? 8 : ballOn === COLOUR_ALL ? 7 : (ballOnNumbers(ballOn)[0] ?? 0);
  }
  return maximum;
}

// ---------------------------------------------------------------- 认输

/** `concessionStatus()` 的返回类型（字段名与插件一致） */
export interface ConcessionStatus {
  /** 是否达到认输提醒阈值 */
  eligible: boolean;
  /** 落后方的玩家下标 */
  playerIndex: number;
  /** 台面剩余分（`remainingPoints()` 的结果） */
  remaining: number;
  /** 落后方落后的分数（分差，正数表示落后） */
  deficit: number;
  /** 超出剩余分的部分（`deficit − remaining`） */
  excess: number;
  /** 使用的阈值 */
  threshold: number;
}

/**
 * 是否需要**认输提醒**。
 *
 * **逐字移植**自插件 `concessionStatus({...})`
 * （`extension.js` 第 84–91 行），含那段说明：
 *
 * ```js
 * // User-requested optional concession threshold, not a mandatory match rule.
 * ```
 * ——「这是**用户要求的可选认输阈值**，不是强制比赛规则」。
 *
 * ⚠️ 插件默认阈值 `threshold = 20`；本项目暂时沿用，
 * 若日后要按正式规则调（例如「落后分 > 剩余分 + 罚分潜力」）再改。
 *
 * @param options `scores` 是**两位玩家**的当前分数（长度必须为 2）
 */
export function concessionStatus(options: {
  balls: readonly BallView[];
  ballOn: number;
  scores: readonly number[];
  playerIndex: number;
  freeBall?: boolean;
  threshold?: number;
}): ConcessionStatus {
  const { balls, ballOn, scores, playerIndex, freeBall = false, threshold = 20 } = options;

  const maximum = remainingPoints(balls, ballOn, { freeBall });
  const valid =
    scores.length === 2 && (playerIndex === 0 || playerIndex === 1) && ballOn > 0 && ballOn !== 65535;
  const deficit = valid ? (scores[1 - playerIndex] ?? 0) - (scores[playerIndex] ?? 0) : 0;
  const excess = deficit - maximum;

  return {
    eligible: valid && excess >= threshold,
    playerIndex,
    remaining: maximum,
    deficit,
    excess,
    threshold,
  };
}
