/**
 * TOI 待定接触栈（`PendingStack`）。
 *
 * ## 来源：逐字对照原版
 *
 * 原版 `1.pretty.js:9087-9158`（模块 16 = constants，`tPrecision = 3e-4`）：
 *
 * ```js
 * constructor() { this.__stack1 = []; this.__stack2 = [];
 *                this.stack = this.__stack1; this.idleStack = this.__stack2;
 *                this.__stackOrderDirty = false }
 * freeAll() { for (...) stack[i].free(); stack.length = 0; orderDirty = false }
 * add(t) { t.markedAsKilled = false; this.__stackOrderDirty = true; this.stack.push(t) }
 * removeAllSS() { ... 非球-球的搬进 idleStack（球-球全部丢弃）... }
 * outdateAllSSWithId(id) { ... isSS 且 idi/idj 命中 ⇒ markedAsKilled = true ... }
 * resort() { 丢掉 isOutdated 的；idleStack.sort(TOISorter); 交换两栈 }
 * step2(totalTime, processList) {
 *   let o = tPrecision, l = false, h = totalTime;
 *   if (this.__stackOrderDirty)
 *     for (this.resort(), a = n = stack.length; a > 0 && (r = stack[--a]).toi <= h; )
 *       processList.push(r), n--, l || (l = true, h = Math.min(totalTime, r.toi + o));
 *   else
 *     for (a = n = stack.length; a > 0;)
 *       if ((r = stack[--a]).isOutdated()) r.free(), n--;
 *       else { if (!(r.toi <= h)) break;
 *              processList.push(r), n--, l || (l = true, h = Math.min(totalTime, r.toi + o)) }
 *   stack.length = n;
 *   if (processList.length !== 0) totalTime = processList[processList.length - 1].toi;
 *   if (totalTime > 0)
 *     for (...) { stack[i].toi -= totalTime; stack[i].life += totalTime }
 *   return totalTime
 * }
 * TOISorter = (t, e) => { let i = e.toi - t.toi; return i !== 0 ? i : e.penetration - t.penetration }
 * ```
 *
 * ## 它在做什么（我自己的复述）
 *
 * 这是一条**按 TOI 升序排好的待定接触队列**，`step2` 是「把时间推进到下一个
 * （或下一批几乎同时的）撞击」这一个动作：
 *
 * 1. **只有当栈被新加过东西（`orderDirty`）才重排**：
 *    排序是「TOI 小 → 大」（`TOISorter` 返回 `b.toi - a.toi`，配合
 *    **从尾部 `--a` 弹栈**，所以先弹出来的是 TOI 最小的那个）。
 *    重排时顺手丢掉 `isOutdated()` 的（球被别人动过、或已被 kill）。
 *
 * 2. **一次切分只消费「同一时刻」的接触**：弹出第一个后把视野 `h` 收窄成
 *    `min(totalTime, toi + tPrecision)`。`tPrecision = 3e-4 s` ——
 *    在这一窗口内的接触被视为「同时发生」，一起交给求解器。
 *    这是原版处理「两个球同时撞上同一颗球」的方式。
 *
 * 3. **消费掉的时间会从剩余接触的 TOI 里扣掉，并累加进 `life`**：
 *    `life` 因此等于「这个接触已经待定了多久」。`World` 用它区分
 *    「本轮首次发现」（`life === 0` ⇒ 入 `actings` 解算）与
 *    「上一轮就发现了」（`life > 0` ⇒ 只 `markRecheck`，不重复入岛）。
 *
 * 4. **返回值 = 本轮真正走过的时间**：
 *    - 有接触被弹出 ⇒ 返回**最后一个被弹出接触的 TOI**（= 推进到撞击时刻）；
 *    - 一个都没弹出 ⇒ 返回传入的 `totalTime`（= 平推整段剩余时间）。
 *    调用方（`World`）据此决定 `ball.step(consumed)` 的步长。
 *
 * ## 本实现的差异（有意为之，逐条记录）
 *
 * | 项 | 原版 | 本实现 | 原因 |
 * |---|---|---|---|
 * | 两栈交换 | `stack`/`idleStack` 引用互换 + 对象池 `free()` | 直接交换引用，接触对象由**生成计数器**做「活跃」标记 | 本工程的接触对象自带 `active` 语义，借用 `free()` 会把「池回收」和「逻辑活跃」耦合起来 |
 * | `removeAllSS` / `outdateAllSSWithId` | 原版有 | 保留同名方法，语义一致 | 供 `strict` 模式与球停用时调用 |
 *
 * ⚠️ `strict` 模式（原版 `useStrictMode`）在本工程恒为 `true`
 * （预测器会把它置 `false`，本工程的预测期不需要这条优化，见 `World.predict`）。
 */
import { getParams } from '../../params.js';
import type { Contact } from '../contact/Contact.js';

/** TOI 升序；同 TOI 时**穿透更深**的排前面（原版 `TOISorter`，`1.pretty.js:9155`） */
function toiSorter(a: Contact, b: Contact): number {
  const byToi = b.toi - a.toi;
  return byToi !== 0 ? byToi : b.penetration - a.penetration;
}

export class PendingStack {
  /** 当前栈（从尾部弹 = 弹 TOI 最小的） */
  stack: Contact[] = [];
  /** 备用栈（排序/搬运时用，避免每次分配） */
  idleStack: Contact[] = [];

  /** 栈被 `add` 过之后置脏 ⇒ 下一次 `step2` 需要重排 */
  private orderDirty = false;

  get length(): number {
    return this.stack.length;
  }

  /** 清空（并把栈内接触归还给调用方的回收通道） */
  freeAll(onFree?: (c: Contact) => void): void {
    const stack = this.stack;
    if (onFree) for (let i = 0; i < stack.length; i++) onFree(stack[i]);
    stack.length = 0;
    this.orderDirty = false;
  }

  /** 入栈（原版 `add`）：新入栈的接触一定不是「已 kill」状态 */
  add(contact: Contact): void {
    contact.markedAsKilled = false;
    this.orderDirty = true;
    this.stack.push(contact);
  }

  /**
   * 丢弃全部球-球接触（原版 `removeAllSS`）——`strict` 模式下每步开头调用。
   *
   * 理由：球-球的 TOI 对**两侧速度**都敏感，而球-面只对球自己敏感；
   * 严格模式每步重新扫全部球-球，避免上一物理步的残留。
   */
  removeAllSS(onFree?: (c: Contact) => void): void {
    const src = this.stack;
    const dst = this.idleStack;
    let k = -1;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c.isSS) {
        if (onFree) onFree(c);
      } else {
        dst[++k] = c;
      }
    }
    src.length = 0;
    this.stack = dst;
    this.idleStack = src;
  }

  /** 让「涉及这颗球」的全部球-球待定接触作废（原版 `outdateAllSSWithId`） */
  outdateAllSSWithId(id: number): void {
    const stack = this.stack;
    for (let i = 0; i < stack.length; i++) {
      const c = stack[i];
      if (c.isSS && (c.idi === id || c.idj === id)) c.markedAsKilled = true;
    }
  }

  /**
   * 重排：丢掉作废的，剩下的按 TOI 升序（原版 `resort`）。
   *
   * ⚠️ 排序后 `stack[length-1]` 是 **TOI 最小**的接触（`step2` 从尾部弹）。
   */
  resort(onFree?: (c: Contact) => void): void {
    this.orderDirty = false;
    const src = this.stack;
    const dst = this.idleStack;
    let k = -1;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c.isOutdated()) {
        if (onFree) onFree(c);
      } else {
        dst[++k] = c;
      }
    }
    src.length = 0;
    dst.sort(toiSorter);
    this.stack = dst;
    this.idleStack = src;
  }

  /**
   * 把时间推进到下一个（或下一批同时的）撞击，并把它们搬进 `processList`。
   *
   * @param totalTime 本轮可用的时间（秒）
   * @param processList 输出：本轮要解算的接触（**保持 TOI 升序**）
   * @returns 本轮真正消费掉的时间（秒）——见文件头的第 4 条
   */
  step2(totalTime: number, processList: Contact[]): number {
    const tp = getParams().tPrecision;
    let horizon = totalTime;
    let first = true;
    let kept: number;

    if (this.orderDirty) {
      // 重排（并丢掉作废的）——`resort` 会**交换** stack / idleStack 引用，
      // 所以排序后必须重新取一次 `this.stack`（原版 `i = this.stack` 也在这个位置）。
      this.resort();
      const stack = this.stack;
      kept = stack.length;
      for (let i = stack.length; i > 0; ) {
        const c = stack[--i];
        if (!(c.toi <= horizon)) break;
        processList.push(c);
        kept--;
        if (first) {
          first = false;
          horizon = Math.min(totalTime, c.toi + tp);
        }
      }
    } else {
      /*
       * 未重排：栈已经是 TOI 升序，只需要从尾部弹出「到点」的那些。
       *
       * ⚠️ 因为顺序已定，这里可以**提前 break**（第一个不到点的后面都不到点）；
       *    但作废的接触仍然要逐个丢掉（原版同）。
       */
      const stack = this.stack;
      kept = stack.length;
      for (let i = stack.length; i > 0; ) {
        const c = stack[--i];
        if (c.isOutdated()) {
          kept--;
          continue;
        }
        if (!(c.toi <= horizon)) break;
        processList.push(c);
        kept--;
        if (first) {
          first = false;
          horizon = Math.min(totalTime, c.toi + tp);
        }
      }
    }
    this.stack.length = kept;

    // ---- 消费掉的时间：有弹出就用最后一个的 TOI，否则平推整段 ----
    let consumed = totalTime;
    if (processList.length !== 0) consumed = processList[processList.length - 1].toi;
    if (consumed > 0) {
      const stack = this.stack;
      for (let i = 0; i < stack.length; i++) {
        const c = stack[i];
        c.toi -= consumed;
        c.life += consumed;
      }
    }
    return consumed;
  }
}
