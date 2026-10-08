/**
 * 球号位掩码（**插件口径**）。
 *
 * ## 出处（逐字抄录，不要删）
 *
 * `reference/pcol-snooker-enhancements/extension.js`（PCOL Snooker Rules Patch 0.2.6）
 * 第 21–31 行：
 *
 * ```js
 * const RADIUS = 0.02625;
 * const RED = 2, COLOUR_ALL = 252;
 * const FOUL = Object.freeze({MISS:1, FIRST_HIT:2, POTTING:4, CUE_POTTED:8,
 *                             OFF_TABLE:16, JUMP:32, FREE_BALL_SNOOKER:64, PUSH:128});
 * // This engine admits resting sphere contacts within ~0.01 mm of tangency.
 * // Do not classify visibly near balls as touching merely to ease a shot.
 * const TOUCH_EPS = 1e-5;
 * const unique = a => [...new Set(a)];
 * const radius = (b, fallback = RADIUS) => b.r > 0 ? b.r : fallback;
 * const hypot2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
 * const active = b => b.active !== false;
 * const ballOnNumbers = mask => [1,2,3,4,5,6,7].filter(n => (mask & (1 << n)) !== 0);
 * ```
 *
 * 球号约定（docs/07 §1.2）：**0 白、1 红、2 黄、3 绿、4 棕、5 蓝、6 粉、7 黑**。
 *
 * ## 为什么另起一个模块（与 `rules/ballMask.ts` 的分工）
 *
 * | 模块 | 口径 | 谁在用 |
 * |---|---|---|
 * | `rules/ballMask.ts` | **原版基底**（docs/07 §5 的抄录） | `SnookerRules`（原版行为基线） |
 * | `rules/masks.ts`（本文件） | **第三方插件的 WPBSA 超集** | M3-2 的 `adjudicate` 及之后 |
 *
 * 依据 docs/07 §8.2：**「主人 2026-10 决定：犯规判据以该插件的 WPBSA 超集为准」**，
 * 两者冲突时以本文件为准。两个模块的数值必须一致，
 * `test/rules/masks.test.ts` 有一条交叉断言把它们锁在一起（防止悄悄漂移）。
 *
 * ⚠️ 本模块**不导出** `COLOR_ALL`（美式拼写）：那个名字已经被 `rules/ballMask.ts`
 *    占用，而 `src/index.ts` 用 `export *` 同时导出两者，同名不同绑定会让
 *    TypeScript 报「重复导出」。这里统一用插件的英式拼写 `COLOUR_ALL`。
 */

// ---------------------------------------------------------------- 球号位掩码

/** 母球（球号 0） */
export const CUE = 1 << 0; // 1
/** 红球（球号 1）——插件原文 `const RED = 2` */
export const RED = 1 << 1; // 2
/** 黄球（球号 2） */
export const YELLOW = 1 << 2; // 4
/** 绿球（球号 3） */
export const GREEN = 1 << 3; // 8
/** 棕球（球号 4） */
export const BROWN = 1 << 4; // 16
/** 蓝球（球号 5） */
export const BLUE = 1 << 5; // 32
/** 粉球（球号 6） */
export const PINK = 1 << 6; // 64
/** 黑球（球号 7）——插件原文里 mask 10000000 即它 */
export const BLACK = 1 << 7; // 128

/**
 * 所有彩球的掩码（球号 2..7）= `0b111111100` = **252**。
 *
 * 插件原文写死为 `const COLOUR_ALL = 252`；这里用位或推导，值相等（有测试断言）。
 */
export const COLOUR_ALL = YELLOW | GREEN | BROWN | BLUE | PINK | BLACK; // 252

/** 球号 → 掩码（下标即球号；越界返回 0） */
export const MASK_BY_BALL_NUMBER: readonly number[] = [
  CUE,
  RED,
  YELLOW,
  GREEN,
  BROWN,
  BLUE,
  PINK,
  BLACK,
];

/** 彩球球号列表（2..7）——插件里散落在 `[1,2,3,4,5,6,7]` 之类的字面量中，这里集中一份 */
export const COLOUR_BALL_NUMBERS: readonly number[] = [2, 3, 4, 5, 6, 7];

/**
 * 位掩码 → 目标球号列表。
 *
 * 插件原文逐字移植：
 * ```js
 * const ballOnNumbers = mask => [1,2,3,4,5,6,7].filter(n => (mask & (1 << n)) !== 0);
 * ```
 * 注意它**只枚举 1..7**：母球（球号 0）永远不会成为「目标球」，
 * 即使掩码里带了 `1 << 0` 也被忽略——这是有意的，不要「修正」成 0..7。
 */
export function ballOnNumbers(mask: number): number[] {
  const out: number[] = [];
  for (let n = 1; n <= 7; n++) {
    if ((mask & (1 << n)) !== 0) out.push(n);
  }
  return out;
}

/** 球号 → 掩码（越界/非整数返回 0，便于 `ballOn` 判定直接按位与） */
export function ballMaskOf(ballNumber: number): number {
  return MASK_BY_BALL_NUMBER[ballNumber] ?? 0;
}

/**
 * 球号是否属于目标球集合（`ballOn` 位掩码）。
 *
 * ⚠️ 这是**纯位判定**，与 docs/07 §5.3 的 `isTargetBall` 同语义：
 *    掩码里带 `1 << 0` 时 `isBallOn(0, mask)` 也返回 `true`（母球在数学上「命中」了那一位）。
 *    规则层判「这一杆该打哪颗球」请用 `ballOnNumbers(mask).includes(n)`
 *    ——那才是插件口径，母球永远不会成为目标球。
 */
export function isBallOn(ballNumber: number, ballOn: number): boolean {
  return (ballMaskOf(ballNumber) & ballOn) !== 0;
}

// ---------------------------------------------------------------- 名称与颜色

/**
 * 球号 → 中文名。
 *
 * 逐字取自插件第 786 行：
 * ```js
 * const COLOURS = ['白球', '红球', '黄球', '绿球', '棕球', '蓝球', '粉球', '黑球'];
 * ```
 *
 * ⚠️ 与 docs/07 §1.2 的差异：docs 把球号 4 写作「咖啡」，
 *    插件写作「**棕球**」。按 §8.2（冲突以插件为准）这里取「棕球」。
 */
export const BALL_NAME_ZH_BY_NUMBER: readonly string[] = [
  '白球',
  '红球',
  '黄球',
  '绿球',
  '棕球',
  '蓝球',
  '粉球',
  '黑球',
];

/** 球号 → 颜色标识（英文小写，供日志/协议用，与 `BALL_NAME_ZH_BY_NUMBER` 同序） */
export const BALL_COLOR_NAME_BY_NUMBER: readonly string[] = [
  'white',
  'red',
  'yellow',
  'green',
  'brown',
  'blue',
  'pink',
  'black',
];

/** 取球号的中文名；未知球号返回「未知球(n)」而不是抛错（日志/UI 容错） */
export function ballNameZh(ballNumber: number): string {
  return BALL_NAME_ZH_BY_NUMBER[ballNumber] ?? `未知球(${ballNumber})`;
}

/** 取球号的颜色标识；未知球号返回 `unknown` */
export function ballColorName(ballNumber: number): string {
  return BALL_COLOR_NAME_BY_NUMBER[ballNumber] ?? 'unknown';
}

// ---------------------------------------------------------------- 几何容差

/**
 * 贴球容差（米）。
 *
 * 插件原文（第 24–26 行，注释一并抄录并译出）：
 * ```js
 * // This engine admits resting sphere contacts within ~0.01 mm of tangency.
 * // Do not classify visibly near balls as touching merely to ease a shot.
 * const TOUCH_EPS = 1e-5;
 * ```
 * ——「本引擎允许静止球体接触存在约 0.01 mm 的相切误差。
 *    不要为了让某一杆好打，就把肉眼可见还没贴上的球判成相贴。」
 *
 * ⚠️ 物理侧的 `physics/ShotLog.ts` 也用它判定 `touchingAtStart`。
 *    那是本工程唯一的「物理 → 规则」**值**依赖（规则层不反向依赖物理的值，
 *    因此不构成循环引用）。两边必须同源，所以只在**这里**定义一次。
 */
export const TOUCH_EPS = 1e-5;

/**
 * 球半径（米）——插件原文 `const RADIUS = 0.02625`（第 21 行）。
 *
 * ⚠️ 与 `params.ts` 的 `ball.radius` 是**同一个物理量**，但用途不同：
 * - 物理内核用 `getParams().ball.radius`（可在调参页面改）
 * - 规则层（本模块、`rules/ballView.ts` 的兜底值、`rules/geometry.ts`）用这个**插件口径常量**
 *
 * 两者默认值相同（0.02625，见 docs/07 §1.3）。规则层不读物理参数，
 * 是为了「规则判罚只吃日志与球位，不吃活参数」（M3 的可复现性要求）。
 */
export const RADIUS = 0.02625;
