/**
 * 局状态机（把 `rules/adjudicate.ts` 的裁定结果接成一局棋）。
 *
 * ## 与两份参考的关系（**冲突时以插件为准**）
 *
 * | 参考 | 位置 | 本模块取它什么 |
 * |---|---|---|
 * | 第三方插件（WPBSA 超集） | `extension.js` @1389–1442（`finishStroke`）、@1314–1335（`updateFreeBall`） | **判据与推进语义**（主人 2026-10 决定：以插件为准） |
 * | 原版游戏状态转换 | docs/07 §7.2（`NO_GAME → PENDING → READY → SIMULATING → JUDGING`） | **只借它「一次判定 → 一次状态更新」的形状**；它的 `ballOn` 推进表（§7.3）已被插件的 `adjudicate.nextBallOn` 取代 |
 *
 * docs/07 §7.3 的原版推进表与插件有**两处实质差异**，本模块一律取插件：
 *
 * 1. 原版 `else ballOn = ballOn << 1`（黄→绿→咖→蓝→粉→黑）与插件的
 *    `1 << (on + 1)` 数值等价，但原版没有「黑球进袋即结束」之外的终止条件；
 * 2. 原版**没有任何「犯规方续杆」的判定**（docs/07 §7.3 末尾的自陈），
 *    而插件虽然也是「犯规一律换手」，但它把「得分续杆」表达为
 *    `continueBreak = score > 0`（@394），并且把「同分重摆黑球」显式留给宿主
 *    （@389）。本模块按插件口径实现，并在下面第四节补上宿主那部分。
 *
 * ## 职责边界（重要）
 *
 * 本模块**只搬数据，不碰物理**：
 * - 「重摆」只产出 `RespotOrder[]`（球号 + 落点坐标 + 依据），
 *   真正的 `World.placeBall()` 由服务端调用；
 * - 落点算法复用 M3-2a 的 `rules/respot.ts`（`pinkRespotX` / `pinkRespotBounds`）；
 * - 认输判定复用 `rules/respot.ts` 的 `concessionStatus()` / `remainingPoints()`。
 *
 * ## 确定性
 *
 * 全部是纯函数 + 数字/数组，不读时间、不用随机数——同一串击球日志跑两次，
 * 最终状态逐位一致（与 M2 同一精神，见 docs/10 §5.3）。
 */
import { PLAY_AREA } from '../data/playArea.js';
import { parseBallSet } from '../data/ballSet.js';
import type { AdjudicateResult } from './adjudicate.js';
import { describeFouls } from './fouls.js';
import { isSnookered, type SnookerResult } from './geometry.js';
import { BLACK, RADIUS, RED, TOUCH_EPS, ballOnNumbers, type BallView } from './ballView.js';
import { ballNameZh } from './masks.js';
import {
  concessionStatus,
  pinkRespotBounds,
  pinkRespotX,
  remainingPoints,
  type ConcessionStatus,
} from './respot.js';

// ---------------------------------------------------------------- 常量

/** 台面高度（球心静止高度 = 它 + 球半径） */
const TABLE_Y = PLAY_AREA.position.y;

/**
 * 黑球的**球号**。
 *
 * ⚠️ 别和 `masks.ts` 的 `BLACK`（那是**位掩码** 128）搞混：
 *    球号是 7。同样的陷阱在 `respot.ts` 里用 `PINK_BALL_NUMBER = 6` 表达过。
 */
const BLACK_BALL_NUMBER = 7;

/**
 * 彩球自己的点位（球号 → `{x, z}`），数据源是 `data/ballSet.ts` 的 `BALL_SET`。
 *
 * ⚠️ 为什么不在这里重抄一遍坐标：docs/07 §1.1 是**唯一**数据源，
 *    抄第二份必然漂移。插件那边用的是宿主的 `b.spot`，语义相同。
 */
const COLOUR_SPOTS: ReadonlyMap<number, { x: number; z: number }> = (() => {
  const map = new Map<number, { x: number; z: number }>();
  for (const p of parseBallSet()) {
    if (p.number >= 2) map.set(p.number, { x: p.x, z: p.z });
  }
  return map;
})();

// ---------------------------------------------------------------- 状态

/** 一位玩家的累计数据（字段对应插件的 `m._players[i]`，`extension.js` @1417–1418） */
export interface PlayerState {
  /** 总分（**只含得分**） */
  score: number;
  /**
   * 被罚掉的分（**负数累加**）。
   *
   * 插件：`m._players[offender].penalty += result.score;`（`result.score` 为负），
   * 而罚分本身是记到**对手**头上的。这里保留同一语义，便于赛后统计。
   */
  penalty: number;
  /** 当前单杆得分 */
  break: number;
  /** 本局最高单杆 */
  maxBreak: number;
}

/**
 * 一局的状态。
 *
 * `ballOn` / `requiresInHand` 的语义与插件宿主 `m._gContext` 一致
 * （docs/07 §7.3 也记着同样的三个字段）：
 * `ballOn` 是**位掩码**，`0` 表示本局结束；`requiresInHand` = 母球手中球。
 */
export interface FrameState {
  /** 两位玩家的累计数据（长度固定为 2） */
  players: PlayerState[];
  /** 当前击球方（0 / 1） */
  playerIndex: number;
  /** 当前目标球位掩码；`0` = 本局结束 */
  ballOn: number;
  /**
   * 当前击球方**是否有自由球权**（`Foul.FREE_BALL_SNOOKER` 的对应权利）。
   *
   * 由 `assessFreeBall()` 在**犯规之后**算出（插件 `updateFreeBall` @1314）。
   */
  freeBall: boolean;
  /** 母球是否手中球（开球 / 白球落袋 / 重摆黑球阶段） */
  requiresInHand: boolean;
  /** 是否处于**清彩阶段**（红球已清完，正按分值从小到大打彩球） */
  clearingPhase: boolean;
  /** 本局是否已结束 */
  finished: boolean;
  /**
   * 是否处于「同分重摆黑球」阶段（见文件末尾第六节的方案说明）。
   *
   * 插件把这个状态**留给宿主**（@389 的注释），本模块给出最小可用实现。
   */
  respotBlack: boolean;
  /** 胜者（`finished === true` 时非 `null`） */
  winner: number | null;
  /** 已完成的杆数（插件的 `ctx.nRounds++`，@1416） */
  nRounds: number;
}

/** 造一局新状态（默认 0:0、玩家 0 先手、目标红球、白球手中球） */
export function createFrameState(
  options: { firstPlayer?: number; ballOn?: number } = {},
): FrameState {
  return {
    players: [
      { score: 0, penalty: 0, break: 0, maxBreak: 0 },
      { score: 0, penalty: 0, break: 0, maxBreak: 0 },
    ],
    playerIndex: options.firstPlayer ?? 0,
    ballOn: options.ballOn ?? RED,
    freeBall: false,
    requiresInHand: true,
    clearingPhase: false,
    finished: false,
    respotBlack: false,
    winner: null,
    nRounds: 0,
  };
}

/** 深拷贝一份状态（`advanceFrame()` 不改入参，返回的都是新对象） */
export function cloneFrameState(state: FrameState): FrameState {
  return {
    ...state,
    players: state.players.map((p) => ({ ...p })),
  };
}

// ---------------------------------------------------------------- 重摆指令

/**
 * 一条**重摆指令**（纯数据；实际摆球由调用方做）。
 *
 * 「重摆」这件事在插件里也分两层：`adjudicate()` 只给**下标列表**
 * （@391），宿主的 `_liveRespot(colours, [], sim)` 才去算落点
 * （`extension.js` @828–829 的 `pinkRespotX` 就在那儿被调用）。本模块把第二层
 * 也做成纯数据，物理侧照单执行即可。
 */
export interface RespotOrder {
  /** 球下标 */
  ballIndex: number;
  /** 球号 */
  ballNumber: number;
  /** 落点（米）；`null` = **算不出**（整条横轴排满 / 数据缺失），需要人工裁决 */
  target: { x: number; y: number; z: number } | null;
  /**
   * 落点依据：
   * - `'spot'`：自己的点位空着，直接放回去；
   * - `'search'`：自己的点位被占，沿 x 找到最近的空位（`pinkRespotX` 算法）。
   */
  mode: 'spot' | 'search';
  /** 中文说明（日志 / UI 用） */
  note: string;
}

/**
 * 把 `adjudicate().respots`（下标列表）翻成**重摆指令**。
 *
 * ## 落点算法
 *
 * 1. 彩球有自己的点位（黄/绿/棕/蓝/粉/黑，取自 `data/ballSet.ts`）；
 * 2. 点位**空着**就放回去（`mode: 'spot'`）；
 * 3. 点位被占 → **沿 x 轴找最近的空位**，直接复用 M3-2a 移植的
 *    `pinkRespotX()`：它本来就是「从给定起点出发先往 +x、再往 −x 找空位」
 *    的通用算法（插件拿它摆粉球，本模块把它用在任意彩球上，
 *    只要把「起点」换成那颗球**自己的点位**即可）；
 * 4. 整条横轴都排满 → `target: null`，由调用方（服务端 / 裁判）处理。
 *
 * ⚠️ WPBSA 对「点位被占」的正式规则是「放到**最高分值**的空白点，若全满则
 *    尽量靠近自己的点位、沿中线朝黑球端方向」——本实现是它的**最小可用近似**：
 *    只沿 x 轴搜索，不尝试别的点位。理由与插件一致（插件对粉球也只做沿 x 搜索，
 *    见 `reference/.../extension.js` @33–34 的注释）；
 *    真正要按分值换点位属于 M4b 服务端的精修范围，届时改这一个函数即可。
 *
 * @param balls 击球**后**的球组（含已停用的球；只会参考 `active` 的）
 * @param respotIndices 要重摆的球**下标**（`adjudicate().respots`）
 * @param options 台面高度与球半径（默认取自 `data/playArea.ts` / `masks.ts`）
 */
export function respotOrdersFor(
  balls: readonly BallView[],
  respotIndices: readonly number[],
  options: { tableY?: number; radius?: number } = {},
): RespotOrder[] {
  const tableY = options.tableY ?? TABLE_Y;
  const radius = options.radius ?? RADIUS;
  const targetY = tableY + radius;
  const out: RespotOrder[] = [];

  for (const index of respotIndices) {
    const ball = balls.find((b) => b.i === index);
    if (ball === undefined) {
      out.push({
        ballIndex: index,
        ballNumber: -1,
        target: null,
        mode: 'spot',
        note: `找不到下标 ${index} 的球（球组与裁定结果不同源？）`,
      });
      continue;
    }

    const spot = COLOUR_SPOTS.get(ball.n);
    if (spot === undefined) {
      out.push({
        ballIndex: index,
        ballNumber: ball.n,
        target: null,
        mode: 'spot',
        note: `${ballNameZh(ball.n)}没有自己的点位（不该出现在重摆列表里）`,
      });
      continue;
    }

    // ---- 点位是否空着？用与「贴球」同一套判据（三维球心距 ≤ 2R + TOUCH_EPS）----
    const occupied = balls.some(
      (o) =>
        o.i !== ball.i &&
        o.active &&
        Math.hypot(o.x - spot.x, o.y - targetY, o.z - spot.z) <= 2 * radius + TOUCH_EPS,
    );
    if (!occupied) {
      out.push({
        ballIndex: index,
        ballNumber: ball.n,
        target: { x: spot.x, y: targetY, z: spot.z },
        mode: 'spot',
        note: `${ballNameZh(ball.n)}放回自己的点位`,
      });
      continue;
    }

    // ---- 点位被占：把它自己「挪到点位」当探针，复用粉球重摆的沿 x 搜索 ----
    const probe: BallView = {
      i: ball.i,
      n: ball.n,
      x: spot.x,
      y: targetY,
      z: spot.z,
      r: radius,
      active: true,
    };
    const bounds = pinkRespotBounds(radius);
    const x = pinkRespotX(balls, probe, bounds.minX, bounds.maxX);
    if (x === null) {
      out.push({
        ballIndex: index,
        ballNumber: ball.n,
        target: null,
        mode: 'search',
        note: `${ballNameZh(ball.n)}的点位被占，且整条横轴都排满——需要人工裁决`,
      });
      continue;
    }
    out.push({
      ballIndex: index,
      ballNumber: ball.n,
      target: { x, y: targetY, z: spot.z },
      mode: 'search',
      note: `${ballNameZh(ball.n)}的点位被占，沿 x 找到最近的空位`,
    });
  }

  return out;
}

// ---------------------------------------------------------------- 推进

/** `advanceFrame()` 的可选项 */
export interface FrameAdvanceOptions {
  /** 击球**后**的球组（用来判红球是否清完、算清彩阶段、生成重摆落点） */
  balls?: readonly BallView[];
  /** 台面高度（默认 `data/playArea.ts`） */
  tableY?: number;
  /** 球半径（默认 `masks.ts` 的插件常量） */
  radius?: number;
  /**
   * 重摆黑球阶段由谁先打。
   *
   * WPBSA 规定「掷币决定」；**掷币在本工程是禁止的**（破坏确定性，docs/10 §5.3），
   * 所以默认由**上一杆对手**先打（`1 - playerIndex`），调用方也可以显式指定
   * （例如服务端用 `rng.ts` 的种子化随机数模拟掷币）。
   */
  respotBlackFirst?: number;
  /**
   * 犯规后是否自动评估「下一杆是否有自由球权」（默认 `true`）。
   *
   * 对应插件 `resolveFoul(s,'continue')` 里的 `updateFreeBall(s, pending.result)`
   * （`extension.js` @1366）——注意插件**只在对手选择「现位置继续」时**才评估
   * （复位重打时球形回到犯规前，权利重新算）。本模块把这一步做成默认动作，
   * 需要精确复刻插件时机的调用方传 `false` 自行调用 `assessFreeBall()`。
   */
  assessFreeBall?: boolean;
}

/** `advanceFrame()` 的产出：新状态 + 给物理侧的指令 */
export interface FrameAdvance {
  /** 裁决后的新状态（**新对象**，入参不被修改） */
  state: FrameState;
  /** 重摆指令（可能为空数组） */
  respots: RespotOrder[];
  /** 母球是否手中球（= `result.requiresInHand`，重摆黑球阶段恒为 `true`） */
  inHand: boolean;
  /** 本杆罚分（0 = 没犯规）；罚分记给**对手** */
  penaltyPoints: number;
  /** 本杆是否进入「同分重摆黑球」阶段 */
  respotBlack: boolean;
  /** 重摆黑球阶段的裁决结果（非该阶段为 `null`） */
  respotBlackWinner: number | null;
  /** 犯规之后下一杆的击球方**是否获得自由球权**（非犯规杆恒为 `false`） */
  freeBall: boolean;
  /** 自由球权**无法自动判定**（母球手中球等），需要裁判 / 服务端裁决 */
  freeBallReview: boolean;
  /** 中文说明（日志 / UI 用，按发生顺序） */
  notes: string[];
}

/**
 * 吃一次 `adjudicate()` 的结果 → 更新一局状态。
 *
 * 对应插件的 `finishStroke()` 里那段状态更新（`extension.js` @1406–1418）：
 * ```js
 * const ctx = m._gContext, offender = ctx.playerIndex;
 * ctx.ballOn = result.nextBallOn;
 * ctx.inHand = result.requiresInHand ? 2 : 0;
 * ctx.nRounds++;
 * if (result.score > 0) { m._players[offender].pts += result.score;
 *                         m._players[offender].brk += result.score;
 *                         m._players[offender].scoreCount++; }
 * else { m._players[offender].penalty += result.score;
 *        m._players[offender].brk = 0;
 *        ctx.playerIndex = (offender + 1) % m._players.length; }
 * ```
 * ⚠️ 插件把**得分记到击球方、负分记进 `penalty` 统计**，真正把罚分给对手
 *    是宿主的 `_response`（`syncResponse`）做的。本模块直接做完整：
 *    罚分记给对手的 `score`，同时按插件口径把负分累进犯规方的 `penalty`。
 *
 * 局终与「同分重摆黑球」见文件末尾第六节。
 */
export function advanceFrame(
  state: FrameState,
  result: AdjudicateResult,
  options: FrameAdvanceOptions = {},
): FrameAdvance {
  const offender = state.playerIndex;
  const players = state.players.map((p) => ({ ...p }));
  const notes: string[] = [];
  const balls = options.balls ?? [];

  // ---- 0a. 本局已结束：不再推进（幂等守卫） ----
  //
  // 插件把「已结束」交给宿主（`_gContext.ballOn = 65535` 之类的哨兵），
  // 本模块用 `finished` 显式表达。多一层守卫是**有意加的**：服务端一局结束后
  // 还可能收到迟到的日志/回放请求，直接原样返回比悄悄把比分改掉安全。
  if (state.finished) {
    return {
      state: cloneFrameState(state),
      respots: [],
      inHand: state.requiresInHand,
      penaltyPoints: 0,
      respotBlack: false,
      respotBlackWinner: null,
      freeBall: false,
      freeBallReview: false,
      notes: ['本局已结束，忽略本杆'],
    };
  }

  // ---- 0b. 已在「重摆黑球」阶段：这一杆直接定胜负 ----
  if (state.respotBlack) {
    let winner: number | null = null;
    if (result.foulCode !== 0) {
      winner = 1 - offender;
      notes.push(`重摆黑球：犯规（${describeFouls(result.foulCode)}）→ 玩家 ${winner + 1} 胜`);
    } else if (result.score > 0) {
      winner = offender;
      players[offender].score += result.score;
      players[offender].break += result.score;
      players[offender].maxBreak = Math.max(players[offender].maxBreak, players[offender].break);
      notes.push(`重摆黑球：打进黑球 → 玩家 ${winner + 1} 胜`);
    } else {
      notes.push('重摆黑球：本杆既未得分也未犯规（异常数据）');
    }
    return {
      state: {
        ...state,
        players,
        ballOn: 0,
        freeBall: false,
        requiresInHand: false,
        clearingPhase: false,
        finished: winner !== null,
        respotBlack: false,
        winner,
        nRounds: state.nRounds + 1,
      },
      respots: [],
      inHand: false,
      penaltyPoints: 0,
      respotBlack: false,
      respotBlackWinner: winner,
      freeBall: false,
      freeBallReview: false,
      notes,
    };
  }

  // ---- 1. 分数与换手（插件 @1417–1418） ----
  let penaltyPoints = 0;
  let nextPlayerIndex = offender;
  if (result.score > 0) {
    players[offender].score += result.score;
    players[offender].break += result.score;
    players[offender].maxBreak = Math.max(players[offender].maxBreak, players[offender].break);
    notes.push(`玩家 ${offender + 1} 得 ${result.score} 分，继续这一杆`);
  } else if (result.score < 0) {
    penaltyPoints = -result.score;
    players[1 - offender].score += penaltyPoints;
    players[offender].penalty += result.score; // 负数累加（插件口径）
    players[offender].break = 0;
    nextPlayerIndex = 1 - offender;
    notes.push(
      `玩家 ${offender + 1} 犯规（${describeFouls(result.foulCode)}），罚 ${penaltyPoints} 分给玩家 ${
        2 - offender
      }`,
    );
  } else {
    players[offender].break = 0;
    nextPlayerIndex = 1 - offender;
    notes.push(`玩家 ${offender + 1} 未得分，换手`);
  }

  // ---- 2. 目标球与阶段 ----
  let ballOn = result.nextBallOn;
  const redsRemain = balls.some((b) => b.active && b.n === 1);
  let clearingPhase = false;
  let finished = false;
  let winner: number | null = null;
  let respotBlack = false;
  let respotIndices: number[] = result.respots;
  let inHand = result.requiresInHand;

  if (ballOn === 0) {
    // ---- 3. 本局结束？还是同分重摆黑球？ ----
    // 插件 @389：`// The host retains responsibility for tied scores and re-spotted black.`
    // ——本模块就是那个宿主，方案见文件末尾第六节。
    if (players[0].score === players[1].score) {
      respotBlack = true;
      ballOn = BLACK;
      inHand = true;
      const black = balls.find((b) => b.n === BLACK_BALL_NUMBER);
      respotIndices = black === undefined ? [] : [black.i];
      notes.push('双方同分 → 进入重摆黑球（白球手中球，黑球重摆回黑球点）');
    } else {
      finished = true;
      winner = players[0].score > players[1].score ? 0 : 1;
      notes.push(`本局结束，玩家 ${winner + 1} 胜（${players[0].score} : ${players[1].score}）`);
    }
  } else {
    clearingPhase = !redsRemain && ballOnNumbers(ballOn).every((n) => n >= 2);
  }

  // ---- 4. 重摆指令（纯数据，不碰物理） ----
  const respots = respotOrdersFor(balls, respotIndices, {
    tableY: options.tableY,
    radius: options.radius,
  });

  // ---- 5. 换手时清掉自由球权；重摆黑球阶段由指定的一方先打 ----
  const finalPlayerIndex = respotBlack
    ? (options.respotBlackFirst ?? 1 - offender)
    : nextPlayerIndex;

  // ---- 6. 犯规之后自动评估自由球权（插件 @1366 的 `updateFreeBall`） ----
  let freeBall = false;
  let freeBallReview = false;
  if (
    result.score < 0 &&
    !finished &&
    !respotBlack &&
    options.assessFreeBall !== false &&
    balls.length > 0
  ) {
    const assessment = assessFreeBall(balls, ballOn, { inHand });
    freeBall = assessment.freeBall;
    freeBallReview = assessment.review;
    notes.push(
      freeBall
        ? '下一杆击球方被斯诺克 → 获得自由球权'
        : freeBallReview
          ? '自由球权无法自动判定（母球手中球等），需裁判裁决'
          : '下一杆击球方没有被斯诺克 → 无自由球权',
    );
  }

  return {
    state: {
      ...state,
      players,
      playerIndex: finalPlayerIndex,
      ballOn,
      freeBall,
      requiresInHand: inHand,
      clearingPhase,
      finished,
      respotBlack,
      winner,
      nRounds: state.nRounds + 1,
    },
    respots,
    inHand,
    penaltyPoints,
    respotBlack,
    respotBlackWinner: null,
    freeBall,
    freeBallReview,
    notes,
  };
}

// ---------------------------------------------------------------- 自由球

/** `assessFreeBall()` 的结果 */
export interface FreeBallAssessment {
  /** 是否获得自由球权（`snookered === true`） */
  freeBall: boolean;
  /** 是否**无法自动判定**（`snookered === null`，需要裁判 / 服务端裁决） */
  review: boolean;
  /** `isSnookered()` 的完整判定明细 */
  assessment: SnookerResult;
}

/**
 * 犯规之后评估下一杆是否给**自由球**。
 *
 * 对应插件 `updateFreeBall(s, result)`（`extension.js` @1314–1335）：
 * ```js
 * if (!(result.score < 0) || !s.g._model._gContext.ballOn) return;
 * const options = m._gContext.inHand > 0 ? { inHand: true } : {};
 * let test = PCOLCore.isSnookered(bs, m._gContext.ballOn, undefined, options);
 * …
 * s.freeBallAvailable = test.snookered === true;
 * s.freeBallReview = test.snookered == null;
 * ```
 *
 * ⚠️ **本实现不做**插件里那段「D 区采样搜索」（@1324–1330：在 D 区内撒
 * `9 × 33` 个位置，只要**找到一个**能直接打到目标球的位置就否定斯诺克）。
 * 理由：
 * 1. 那段搜索需要宿主 D 区几何（`_dArea._center` / `_arcDir` / `_diameterDir`），
 *    本工程对应数据在 `data/playArea.ts`，但「手中球」的完整判定属于
 *    M4b 服务端的职责（要在所有合法摆球位置上证明）；
 * 2. 插件的注释也承认它只是**否证**：「A single legal clear position disproves
 *    a snooker in hand. Failure to find one is NOT proof; that case remains an
 *    explicit referee decision.」
 *
 * 所以母球在手中时本函数返回 `review: true`（`isSnookered` 的 `inHand` 分支
 * 永远返回 `null`），把决定权交给服务端。
 *
 * @param balls 当前球组（犯规后的球形）
 * @param ballOn 下一杆的目标球掩码
 * @param options `inHand` = 母球是否手中球
 */
export function assessFreeBall(
  balls: readonly BallView[],
  ballOn: number,
  options: { inHand?: boolean } = {},
): FreeBallAssessment {
  const assessment = isSnookered(balls, ballOn, undefined, { inHand: options.inHand === true });
  return {
    freeBall: assessment.snookered === true,
    review: assessment.snookered === null,
    assessment,
  };
}

// ---------------------------------------------------------------- 认输

/**
 * 两位玩家各自的**认输提醒**判定（转出 `rules/respot.ts` 的 `concessionStatus`）。
 *
 * 对应插件 `offerConcession(s, offender)` 调用的那一处
 * （`extension.js` @1010）：
 * ```js
 * const info = PCOLCore.concessionStatus({ balls: balls(s.g), ballOn: ctx.ballOn,
 *   scores: scores(m), playerIndex: ctx.playerIndex,
 *   freeBall: (s.freeBallAvailable || s.freeBallReview) && !s.freeBallDeclined });
 * ```
 * 插件只对**当前击球方**算；本函数把两位都算出来（UI 要同时显示「我落后多少、
 * 还剩多少分」），语义不变。
 *
 * ⚠️ 阈值沿用插件的 `threshold = 20`（插件自述「User-requested optional
 *    concession threshold, not a mandatory match rule.」）。
 */
export function concessionOptions(
  state: FrameState,
  balls: readonly BallView[],
  threshold = 20,
): ConcessionStatus[] {
  const scores = state.players.map((p) => p.score);
  return [0, 1].map((playerIndex) =>
    concessionStatus({
      balls,
      ballOn: state.ballOn,
      scores,
      playerIndex,
      freeBall: state.freeBall,
      threshold,
    }),
  );
}

/** 台面剩余分（转出 `rules/respot.ts` 的 `remainingPoints`，供 UI / 服务端直接用） */
export function frameRemainingPoints(
  state: FrameState,
  balls: readonly BallView[],
  options: { freeBall?: boolean } = {},
): number {
  return remainingPoints(balls, state.ballOn, { freeBall: options.freeBall ?? state.freeBall });
}

// ---------------------------------------------------------------- 结束

/*
 * ---------------------------------------------------------------------------
 * 六、同分重摆黑球（tied frame re-spot）—— 本模块给出的方案
 * ---------------------------------------------------------------------------
 *
 * 插件把它**明确留给宿主**（`extension.js` 第 389 行，原文）：
 *
 *   // The host retains responsibility for tied scores and re-spotted black.
 *
 * 本模块作为那个宿主，采用**最小可用**的方案（对应 WPBSA Section 3 Rule 4）：
 *
 * 1. **进入条件**：`adjudicate()` 给出 `nextBallOn === 0`（黑球阶段的最后一击），
 *    且**双方比分相同**。这与「黑球进袋」和「黑球阶段犯规后被罚成同分」两种
 *    成因都相容（后者见 `adjudicate` 第 390 行 `on===7 && score<0 → ballOn=0`）。
 * 2. **进入动作**（`advanceFrame` 里一次做完）：
 *    - `respotBlack = true`、`ballOn = BLACK`；
 *    - `requiresInHand = true`（WPBSA：重摆黑球时白球手中球）；
 *    - 产出**黑球重摆指令**：黑球放回自己的点位（被占则沿 x 找空位，
 *      与其它彩球同一套 `respotOrdersFor()`）；
 *    - 分数**不变**，`finished = false`。
 * 3. **谁先打**：WPBSA 规定掷币决定。**掷币被本工程的确定性要求禁止**
 *    （docs/10 §5.3），所以默认由「上一杆的对手」先打
 *    （`options.respotBlackFirst` 可覆盖；服务端要模拟掷币就用 `rng.ts` 的
 *    种子化随机数算好再传进来）。
 * 4. **结束条件**：该阶段的第一杆即定胜负——
 *    - 犯规（`foulCode !== 0`）→ **犯规方输**（对手胜）；
 *    - 打进黑球（`score > 0`）→ **击球方胜**；
 *    - 两者都不是（异常数据）→ 保持 `finished = false`，等下一杆。
 *    ——这条在 `advanceFrame()` 开头的 `state.respotBlack` 分支里实现。
 * 5. **不做的事**：不判「黑球点位被占时要不要放到别的点位」
 *    （见 `respotOrdersFor()` 的近似说明），也不判「连续多次重摆黑球」
 *    （WPBSA 里重摆黑球只有一轮，本实现同样不做循环保护：`respotBlack` 阶段
 *    结束即 `finished = true`）。
 */
