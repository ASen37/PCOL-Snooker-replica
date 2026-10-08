import type { Contact } from '../contact/Contact.js';

/**
 * CCD（连续碰撞检测）的 TOI 待处理栈。
 *
 * 来源：docs/06 §7
 *
 * 为什么需要它（docs/09 §3.3）：碰撞面是**平面多边形**而非网格三角形，
 * 若球速过快（单步位移 > 球半径），可能从两个面的缝隙直接穿过。
 * CCD 通过求解 TOI（Time of Impact）把子步切到撞击瞬间来防止穿透。
 */
export class PendingStack {
  /** 当前栈 */
  private readonly stack: Contact[] = [];
  /** 空闲栈（对象池） */
  private readonly idleStack: Contact[] = [];

  /** 栈顺序是否已脏（需要重新排序） */
  private stackOrderDirty = false;

  /**
   * TOI 排序器。
   *
   * 原文（docs/06 §7.1）：
   * ```js
   * static TOISorter(a, b) {
   *     let i = b.toi - a.toi;
   *     if (i !== 0) return i;
   *     return b.penetration - a.penetration;
   * }
   * ```
   * 即：TOI 升序（先撞的先处理），TOI 相同时穿透深的优先。
   */
  static readonly TOISorter = (a: Contact, b: Contact): number => {
    const d = b.toi - a.toi;
    if (d !== 0) return d;
    return b.penetration - a.penetration;
  };

  get size(): number {
    return this.stack.length;
  }

  /**
   * 处理 TOI 不超过 currentTime 的接触。
   *
   * ⚠️ TODO(M2)：完整实现。注意原版 `internalStep` 里对 `step2` 的调用
   *    与当前步长的关系（docs/06 §9.1 第 4 步）。
   */
  step2(currentTime: number, dt: number): void {
    void currentTime;
    void dt;
    throw new Error('PendingStack.step2 尚未实现（M2）');
  }

  /** 重新排序 */
  resort(): void {
    this.idleStack.sort(PendingStack.TOISorter);
    this.stackOrderDirty = false;
  }
}
