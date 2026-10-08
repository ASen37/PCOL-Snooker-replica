/**
 * 击球裁定（**插件逐行移植**）—— M3 的最终判罚入口。
 *
 * ## 出处（改动实现时不要删）
 *
 * `reference/pcol-snooker-enhancements/extension.js`（PCOL Snooker Rules Patch 0.2.6）
 * 第 328–395 行：
 *
 * | 插件函数 | 插件行号 | 本文件 |
 * |---|---|---|
 * | `adjudicate({...})` | @335–395 | `adjudicate()`（逐行对照） |
 * | ——（宿主拼字段那段） | @1394–1406 | `adjudicateShot()`（便捷封装） |
 *
 * 判据依据：WPBSA 2024-25 规则书 play 3/7/8/11/12；本工程 docs/07 §8.2
 * 「主人 2026-10 决定：犯规判据以该插件的 WPBSA 超集为准」。
 *
 * ## ⚠️ 标识口径：**下标**，不是球号（这一条最容易踩错）
 *
 * 插件自述（第 328–334 行，原文）：
 *
 * > Indices identify firstHits (simultaneous), potted, outOfBounds and nominee.
 * > nominatedColour is a number 2..7. balls contains final positions and all
 * > objects including inactive entries. Removed indices are also excluded when
 * > callers supply pre-stroke active flags. Colours to respot are indices.
 * > This pure function does not decide discretionary Foul and a Miss, restore
 * > positions, choose colour spot geometry, or decide a tied-frame re-spot.
 *
 * 所以本函数的 `firstHits` / `potted` / `outOfBounds` / `freeBallNominee` /
 * `touchingAtStart` / `pushedTouching` **一律是下标**，`respots` 也是下标。
 * 原因是 15 颗红球的球号都是 `1`，**只有下标才是唯一身份**
 * （`physics/ShotLog.ts` 从 M3-1 起就只记球号，M3-2b 补了 `*Indices` 平行通道）。
 *
 * 调用方若手上只有球号（例如从 `ShotLog` 的球号字段来），用
 * `adjudicateShot()` 便捷封装，它会自动完成映射；返回值里另有
 * `respotNumbers`（球号列表，与 `respots` 同序）便于直接摆球。
 *
 * ## 插件把三件事**留给宿主**（本函数一律不做，语义必须保留）
 *
 * 1. `// The host retains responsibility for tied scores and re-spotted black.`
 *    （第 389 行）——**同分与重摆黑球**由 `rules/state.ts` 的局状态机处理；
 * 2. 自由裁量的「Foul and a Miss」（是否请对手复位重打）由服务端裁决；
 * 3. `respots` 只是**球号/下标列表**，实际摆球落点由 `rules/state.ts`
 *    配合 `rules/respot.ts` 算出（本函数不碰几何、不碰物理）。
 */
import { Foul } from './fouls.js';
import type { SnookerResult } from './geometry.js';
import { isSnookered } from './geometry.js';
import { COLOUR_ALL, RED, ballOnNumbers, type BallView } from './ballView.js';

/** 去重（插件 `const unique = a => [...new Set(a)]`） */
function unique(values: readonly number[]): number[] {
  return [...new Set(values)];
}

/** `adjudicate()` 的输入（字段名与插件逐字一致） */
export interface AdjudicateInput {
  /** 本杆的目标球位掩码（`rules/masks.ts` 口径） */
  ballOn: number;
  /** 指定的彩球球号（2..7）；只在 `ballOn === COLOUR_ALL` 时有意义 */
  nominatedColour?: number | null;
  /** 自由球提名球的**下标**（不提名传 `null`） */
  freeBallNominee?: number | null;
  /**
   * 击球**后**的球组。
   *
   * ⚠️ 插件注释（第 329–330 行）：「balls contains final positions and **all objects
   * including inactive entries**. Removed indices are also excluded when callers
   * supply pre-stroke active flags.」——即**必须**把已经落袋/出界的球也放进来
   * （`active: false`），否则下标对不上。
   */
  balls: readonly BallView[];
  /** 白球这一杆**首次**碰到的球下标（同一子步内同时碰到的一起给） */
  firstHits?: readonly number[];
  /** 落袋球的下标（含母球） */
  potted?: readonly number[];
  /** 飞出台面的球下标 */
  outOfBounds?: readonly number[];
  /** 是否判了非法跳球；也可直接传 `evaluateJump()` 的结果对象 */
  jumpFoul?: boolean | { foul: boolean };
  /** 击球开始时与白球相贴的球下标 */
  touchingAtStart?: readonly number[];
  /** 上述贴球里被推走的球下标（推杆） */
  pushedTouching?: readonly number[];
}

/** `adjudicate()` 的返回（字段名与插件逐字一致） */
export interface AdjudicateResult {
  /**
   * 本杆的**得分为正、罚分为负**（插件口径）。
   *
   * ⚠️ 犯规时它是 `-penalty`（例如 -4 / -7）；调用方应当把 `-score` 记给对手
   * ——插件的宿主就是这么做的（`extension.js` 第 1417–1418 行只把负分写进
   * `offender.penalty`，再由宿主的 `_response` 把分给对手）。
   */
  score: number;
  /** 8 位犯规码（`rules/fouls.ts` 的 `Foul`，可为多位组合） */
  foulCode: number;
  /** 下一杆的目标球掩码；`0` 表示**本局结束** */
  nextBallOn: number;
  /** 需要重摆的彩球**下标**，已按球号**从大到小**排序（插件 `sort((a,b)=>…)`） */
  respots: number[];
  /** 与 `respots` **同序**的球号列表（本工程补的便利字段，插件没有） */
  respotNumbers: number[];
  /** 白球是否需要手中球（母球落袋或已不在台面上） */
  requiresInHand: boolean;
  /**
   * 本杆真正当作「目标」的那颗球号（红球阶段 = 1；彩球阶段 = 指定的那颗；
   * 掩码含多颗彩球且无法唯一确定时为 `null`）。
   */
  ballOnUsed: number | null;
  /** 罚分（`foulCode` 为 0 时是 0） */
  penalty: number;
  /** 生效的自由球提名球**下标**（提名无效时为 `null`） */
  freeBallNominee: number | null;
  /** 判罚原因（插件英文原文，按发生顺序；空数组 = 无犯规） */
  reasons: string[];
  /** 判 `Foul.FREE_BALL_SNOOKER` 时给出的斯诺克判定明细；未判时为 `null` */
  freeBallSafety: SnookerResult | null;
  /** 本杆是否打进了**正当目标球**（用于 `nextBallOn` 的推进） */
  canonicalPotted: boolean;
  /** 是否**继续这一杆**（得分即续杆） */
  continueBreak: boolean;
  /** 贴球状态（下标 / 是否视同已碰 / 被推走的球） */
  touching: { indices: number[]; deemedHit: boolean; pushedIndices: number[] };
}

/**
 * 裁定一杆。
 *
 * **逐行移植**自插件 `adjudicate({...})`（`extension.js` 第 335–395 行）。
 * 下面每一段都标了对应的插件行号；插件原文一律用引用块保留。
 *
 * ```js
 * function adjudicate({ballOn,nominatedColour=null,freeBallNominee=null,balls,firstHits=[],
 *                      potted=[],outOfBounds=[],jumpFoul=false,touchingAtStart=[],pushedTouching=[]}) {
 * ```
 */
export function adjudicate(input: AdjudicateInput): AdjudicateResult {
  const {
    ballOn,
    nominatedColour = null,
    freeBallNominee = null,
    balls,
    firstHits = [],
    potted = [],
    outOfBounds = [],
    jumpFoul = false,
    touchingAtStart = [],
    pushedTouching = [],
  } = input;

  // ---- @336–340：按下标建索引；去重后只保留存在的球 ----
  // `const byIndex=new Map(balls.map(b=>[b.i,b]));`
  const byIndex = new Map<number, BallView>();
  for (const b of balls) byIndex.set(b.i, b);

  // `const hits=unique(firstHits).map(i=>byIndex.get(i)).filter(b=>b && b.n>0);`
  const hits = unique(firstHits)
    .map((i) => byIndex.get(i))
    .filter((b): b is BallView => b !== undefined && b.n > 0);
  // `const pots=unique(potted).map(i=>byIndex.get(i)).filter(Boolean);`
  const pots = unique(potted)
    .map((i) => byIndex.get(i))
    .filter((b): b is BallView => b !== undefined);
  // `const outs=unique(outOfBounds).map(i=>byIndex.get(i)).filter(Boolean);`
  const outs = unique(outOfBounds)
    .map((i) => byIndex.get(i))
    .filter((b): b is BallView => b !== undefined);
  // `const removed=new Set([...potted,...outOfBounds]);` ⚠️ 用的是**原始输入**（未去重）
  const removed = new Set<number>([...potted, ...outOfBounds]);

  // ---- @341–344：本杆到底打哪颗 ----
  const onNumbers = ballOnNumbers(ballOn);
  const colourChoice = ballOn === COLOUR_ALL;
  const nominee = freeBallNominee === null ? null : (byIndex.get(freeBallNominee) ?? null);
  let on: number | null = onNumbers.length === 1 ? onNumbers[0] : null;
  // `if(colourChoice) on=nominatedColour>=2 && nominatedColour<=7?nominatedColour:
  //                        (hits.length===1 && hits[0].n>=2?hits[0].n:null);`
  if (colourChoice) {
    on =
      nominatedColour !== null && nominatedColour >= 2 && nominatedColour <= 7
        ? nominatedColour
        : hits.length === 1 && hits[0].n >= 2
          ? hits[0].n
          : null;
  }

  // ---- @345–347：罚分累加器 ----
  // `const penalise=(code,value,reason)=>{foulCode|=code;penalty=Math.max(penalty,4,value||0);
  //                                      reasons.push(reason);};`
  let foulCode = 0;
  let penalty = 0;
  const reasons: string[] = [];
  const penalise = (code: number, value: number, reason: string): void => {
    foulCode |= code;
    penalty = Math.max(penalty, 4, value || 0);
    reasons.push(reason);
  };

  // ---- @348–350：罚分基数与「自由球当目标球计分」的取值函数 ----
  // `const baseValue=on || (colourChoice?7:4);`
  const baseValue = on ?? (colourChoice ? 7 : 4);
  // `const validNominee=nominee && nominee.n>0 && nominee.n!==on;`
  const nomineeIndex = nominee === null ? null : nominee.i;
  const validNominee = nominee !== null && nominee.n > 0 && nominee.n !== on;
  // `const value=b=>validNominee && b.i===nominee.i?baseValue:b.n;`
  const value = (b: BallView): number => (validNominee && b.i === nomineeIndex ? baseValue : b.n);

  // ---- @351–352：贴球 + 「贴着的目标球视同已碰」 ----
  const touching = unique(touchingAtStart)
    .map((i) => byIndex.get(i))
    .filter((b): b is BallView => b !== undefined && b.n > 0);
  const deemedHit = validNominee
    ? touching.some((b) => b.i === nomineeIndex)
    : on !== null && touching.some((b) => b.n === on);

  // ---- @353：自由球提名无效 ----
  if (freeBallNominee !== null && !validNominee) {
    penalise(Foul.FIRST_HIT, baseValue, 'Invalid free-ball nomination.');
  }

  // ---- @354–358：空杆 / 先碰错球 ----
  if (!deemedHit && hits.length === 0) {
    penalise(Foul.MISS, baseValue, 'No object ball contacted.');
  } else if (!deemedHit) {
    // `const firstLegal=validNominee?hits.some(b=>b.i===nominee.i) && hits.every(b=>b.i===nominee.i || b.n===on)
    //                                  :on!=null && hits.every(b=>b.n===on);`
    const firstLegal = validNominee
      ? hits.some((b) => b.i === nomineeIndex) &&
        hits.every((b) => b.i === nomineeIndex || b.n === on)
      : on !== null && hits.every((b) => b.n === on);
    if (!firstLegal) {
      penalise(
        Foul.FIRST_HIT,
        Math.max(baseValue, ...hits.map(value)),
        'First contact was not on.',
      );
    }
  }

  // ---- @359–362：推杆（击球时把贴着的球推走） ----
  for (const i of unique(pushedTouching)) {
    const b = touching.find((t) => t.i === i);
    if (b) {
      penalise(
        Foul.PUSH,
        Math.max(baseValue, value(b)),
        'Striking the cue caused an initially touching ball to move before playing away.',
      );
    }
  }

  // ---- @363–366：落袋（母球落袋 / 非法进球） ----
  for (const b of pots) {
    if (b.n === 0) {
      penalise(Foul.CUE_POTTED, baseValue, 'Cue ball pocketed.');
    } else if (b.n !== on && !(validNominee && b.i === nomineeIndex)) {
      penalise(Foul.POTTING, Math.max(baseValue, value(b)), 'Ball not on pocketed.');
    }
  }

  // ---- @367：球被赶出台面 ----
  for (const b of outs) {
    penalise(Foul.OFF_TABLE, Math.max(baseValue, value(b)), 'Ball forced off the table.');
  }

  // ---- @368：非法跳球（`jumpFoul` 可以是布尔，也可以是 `evaluateJump()` 的结果） ----
  if (jumpFoul === true || (typeof jumpFoul === 'object' && jumpFoul.foul)) {
    penalise(Foul.JUMP, baseValue, 'Illegal jump.');
  }

  // ---- @369：得分 ----
  // 红球阶段：进几颗红球就得几分（自由球当红球计分时也算 1 分）；
  // 彩球阶段：进目标彩球得**它的分值**（`on`），否则 0 分。
  const points =
    on === 1
      ? pots.filter((b) => b.n === 1 || (validNominee && b.i === nomineeIndex)).length
      : pots.some((b) => (on !== null && b.n === on) || (validNominee && b.i === nomineeIndex))
        ? (on ?? 0)
        : 0;

  // ---- @370：把落袋/出界的球标成非活跃（喂给 `isSnookered` 用） ----
  const finalBalls = balls.map((b) => (removed.has(b.i) ? { ...b, active: false } : b));

  // ---- @371–379：自由球安全限制（WPBSA play 12） ----
  let freeBallSafety: SnookerResult | null = null;
  if (validNominee && !foulCode && points === 0) {
    const remaining = finalBalls.filter((b) => b.n > 0 && b.active);
    // `const twoColoursWithBlack=remaining.length===2 && remaining.every(b=>b.n>=2)
    //                             && remaining.some(b=>b.n===7);`
    const twoColoursWithBlack =
      remaining.length === 2 &&
      remaining.every((b) => b.n >= 2) &&
      remaining.some((b) => b.n === 7);
    if (!twoColoursWithBlack) {
      // ⚠️ 插件写的是 `isSnookered(finalBalls,1<<on)`。`on` 可能是 `null`
      //    （掩码 252、没给 `nominatedColour`、也没能从 `firstHits` 反推出来），
      //    JS 下 `1<<null === 1`；这里写成 `on ?? 0` 保留同一语义。
      freeBallSafety = isSnookered(finalBalls, 1 << (on ?? 0));
      if (
        freeBallSafety.snookered &&
        nomineeIndex !== null &&
        freeBallSafety.effectiveSnookeringBalls.includes(nomineeIndex)
      ) {
        penalise(
          Foul.FREE_BALL_SNOOKER,
          baseValue,
          'Nominated free ball left an effective snooker after a non-scoring stroke.',
        );
      }
    }
  }

  // ---- @380–382：结算分与两个推进标志 ----
  // `const score=foulCode?-penalty:points;`
  const score = foulCode ? -penalty : points;
  // `const redsRemain=finalBalls.some(b=>b.n===1 && active(b));`
  const redsRemain = finalBalls.some((b) => b.n === 1 && b.active);
  // `const canonicalPotted=pots.some(b=>b.n===on && !(validNominee && b.i===nominee.i));`
  const canonicalPotted = pots.some(
    (b) => on !== null && b.n === on && !(validNominee && b.i === nomineeIndex),
  );

  // ---- @383–388：下一杆的目标球 ----
  let nextBallOn = ballOn;
  if (score > 0) {
    if (ballOn === RED) nextBallOn = COLOUR_ALL;
    else if (colourChoice)
      nextBallOn = redsRemain ? RED : 4; // 4 = 黄球掩码（1<<2）
    else if (canonicalPotted) nextBallOn = on === 7 ? 0 : 1 << ((on ?? 0) + 1);
  } else if (ballOn === RED || colourChoice) {
    nextBallOn = redsRemain ? RED : 4;
  }

  // ---- @389–390：同分与重摆黑球**不由本函数处理** ----
  // 插件原文（第 389 行，必须保留）：
  //   // The host retains responsibility for tied scores and re-spotted black.
  // 这里照抄的是它**唯一**愿意表态的一条：黑球阶段犯规 → 本局结束（`ballOn = 0`）。
  // 至于「黑球阶段同分怎么办」，见 `rules/state.ts` 的 `respotBlack` 方案。
  if (on === 7 && !colourChoice && score < 0 && !validNominee) nextBallOn = 0;

  // ---- @391：需要重摆的彩球（下标，按球号从大到小） ----
  // `const respots=unique([...pots,...outs].filter(b=>b.n>=2 && (foulCode || ballOn===RED ||
  //   colourChoice || validNominee && b.i===nominee.i)).map(b=>b.i))
  //   .sort((a,b)=>byIndex.get(b).n-byIndex.get(a).n);`
  const respots = unique(
    [...pots, ...outs]
      .filter(
        (b) =>
          b.n >= 2 &&
          (foulCode !== 0 ||
            ballOn === RED ||
            colourChoice ||
            (validNominee && b.i === nomineeIndex)),
      )
      .map((b) => b.i),
  ).sort((a, b) => (byIndex.get(b)?.n ?? 0) - (byIndex.get(a)?.n ?? 0));

  // ---- @392–393：白球是否手中球 ----
  const cueBall = balls.find((b) => b.n === 0);
  const requiresInHand = cueBall !== undefined && (removed.has(cueBall.i) || !cueBall.active);

  // ---- @394：返回 ----
  return {
    score,
    foulCode,
    nextBallOn,
    respots,
    respotNumbers: respots.map((i) => byIndex.get(i)?.n ?? -1),
    requiresInHand,
    ballOnUsed: on,
    penalty: foulCode ? penalty : 0,
    freeBallNominee: validNominee ? nomineeIndex : null,
    reasons,
    freeBallSafety,
    canonicalPotted,
    continueBreak: score > 0,
    touching: {
      indices: touching.map((b) => b.i),
      deemedHit,
      pushedIndices: unique(pushedTouching),
    },
  };
}

// ---------------------------------------------------------------- 便捷封装

/**
 * `adjudicateShot()` 认的「击球事件日志」形状（结构类型，`ShotLogData` 天然满足）。
 *
 * ⚠️ 优先用 `*Indices`（下标）通道；没有时才退回球号通道做映射
 * （见 `ballNumbersToIndices()` 的局限说明）。
 */
export interface ShotLogLike {
  firstHitsIndices?: readonly number[];
  pottedIndices?: readonly number[];
  outOfBoundsIndices?: readonly number[];
  touchingAtStartIndices?: readonly number[];
  pushedTouchingIndices?: readonly number[];
  firstHits?: readonly number[];
  potted?: readonly number[];
  outOfBounds?: readonly number[];
  touchingAtStart?: readonly number[];
  pushedTouching?: readonly number[];
}

/**
 * 把**球号**列表映射成**下标**列表（按下标顺序取第一个还没用过的同号球）。
 *
 * ⚠️ 这是**近似**（原本就只是为了兼容 M3-1 的球号口径）：15 颗红球的球号都是 1，
 *    球号本身无法还原「到底是哪一颗」。凡是需要精确身份的地方
 *    （自由球提名、贴球、要重摆的彩球）都应当直接用下标版 `adjudicate()`。
 */
export function ballNumbersToIndices(
  numbers: readonly number[],
  balls: readonly BallView[],
): number[] {
  const used = new Set<number>();
  const out: number[] = [];
  for (const n of numbers) {
    const hit = balls.find((b) => b.n === n && !used.has(b.i));
    if (hit) {
      used.add(hit.i);
      out.push(hit.i);
    }
  }
  return out;
}

/** `adjudicateShot()` 的输入 */
export interface AdjudicateShotInput {
  /** 本杆的目标球位掩码 */
  ballOn: number;
  /** 指定的彩球球号（2..7） */
  nominatedColour?: number | null;
  /**
   * 自由球提名的**球号**。
   *
   * ⚠️ 只给球号是因为 `ShotLog` 是球号口径；若要多颗同号红球之间的精确提名，
   *    请直接用 `adjudicate()` 传下标。
   */
  freeBallNominee?: number | null;
  /** 击球**前**的球组（贴球判据要用这一刻的位置） */
  ballsBefore: readonly BallView[];
  /** 击球**后**的球组（**含已停用的球**，下标与 `ballsBefore` 对齐） */
  ballsAfter: readonly BallView[];
  /** 本杆的击球事件日志（`World.shotLog` / `ShotLogData`） */
  log: ShotLogLike;
  /** 非法跳球判定结果（`rules/jump.ts` 的 `evaluateJump()`，或布尔） */
  jumpFoul?: boolean | { foul: boolean };
}

/** `adjudicateShot()` 的返回：就是 `AdjudicateResult`（字段完全一致，便于替换） */
export type AdjudicateShotResult = AdjudicateResult;

/**
 * **便捷封装**：把「`ShotLog` + 击球前后的球位」直接喂进 `adjudicate()`。
 *
 * 插件的宿主在调用 `adjudicate()` 前手工拼了一堆字段
 * （`extension.js` 第 1394–1406 行）：
 * ```js
 * const firstContact = shot.contacts.find(c => c.ballIndex != null);
 * const firstHits = firstContact ? [...] : [];       // 同一 evolution + 接触点相距 < 1e-5
 * const result = PCOLCore.adjudicate({ ballOn: oldMask, nominatedColour: …,
 *   freeBallNominee: …, balls: balls(g), firstHits,
 *   potted: [...sim.result.pottedIndices], outOfBounds: [...sim.result.outOfBoundsIndices],
 *   jumpFoul: jump.foul || jumpDecision === true,
 *   touchingAtStart: shot.before.touching.indices, pushedTouching: shot.pushedTouching });
 * ```
 * 本封装把这段映射收敛到一处：
 *
 * - `firstHits` / `potted` / `outOfBounds`：优先取日志的 `*Indices`（下标）；
 *   没有该通道时按球号在 `ballsAfter` 里映射。
 * - `touchingAtStart` / `pushedTouching`：同上，但在 `ballsBefore` 里映射
 *   （贴球是**击球前**的事实）。
 * - `freeBallNominee`：球号 → `ballsAfter` 的下标。
 *
 * ⚠️ **本函数不做任何规则判断**，只是字段搬运；判罚语义完全由 `adjudicate()` 决定。
 */
export function adjudicateShot(input: AdjudicateShotInput): AdjudicateShotResult {
  const { ballOn, nominatedColour = null, freeBallNominee = null } = input;
  const { ballsBefore, ballsAfter, log } = input;

  const before = (indices: readonly number[] | undefined, numbers: readonly number[] | undefined) =>
    indices ?? ballNumbersToIndices(numbers ?? [], ballsBefore);
  const after = (indices: readonly number[] | undefined, numbers: readonly number[] | undefined) =>
    indices ?? ballNumbersToIndices(numbers ?? [], ballsAfter);

  return adjudicate({
    ballOn,
    nominatedColour,
    freeBallNominee:
      freeBallNominee === null
        ? null
        : (ballNumbersToIndices([freeBallNominee], ballsAfter)[0] ?? null),
    balls: ballsAfter,
    firstHits: after(log.firstHitsIndices, log.firstHits),
    potted: after(log.pottedIndices, log.potted),
    outOfBounds: after(log.outOfBoundsIndices, log.outOfBounds),
    touchingAtStart: before(log.touchingAtStartIndices, log.touchingAtStart),
    pushedTouching: before(log.pushedTouchingIndices, log.pushedTouching),
    jumpFoul: input.jumpFoul ?? false,
  });
}
