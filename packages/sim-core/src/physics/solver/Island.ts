import type { Contact } from '../contact/Contact.js';

/**
 * 岛（Island）：一组相互关联的接触，独立迭代求解。
 *
 * 来源：docs/06 §5.2
 *
 * 为什么用岛式求解（docs/06 §5.1）：
 * 传统 Gauss-Seidel 按固定顺序求解所有接触，收敛慢且**顺序敏感**；
 * 岛式求解把相互关联的接触归入一个岛，各岛独立迭代，收敛更快。
 *
 * ⚠️ 对 CS 架构的意义：岛的分割/合并顺序会影响数值结果，
 *    这正是「不能做确定性帧同步」的原因之一（docs/10 §5.1）。
 */
export class Island {
  id = 0;
  inUse = false;

  /** 接触双向链表头 */
  itemEntry: Contact | null = null;
  /** 接触双向链表尾 */
  itemTail: Contact | null = null;

  /** 岛的链表指针 */
  next: Island | null = null;
  prev: Island | null = null;

  /** 岛中的接触数 */
  totalItems = 0;

  /** 是否需要重新求解 */
  dirty = false;
  /** 是否需要重新计算拓扑 */
  needsUpdate = false;
  /** 是否需要重新分割 */
  needsPure = false;

  reset(id: number): void {
    this.id = id;
    this.inUse = true;
    this.itemEntry = null;
    this.itemTail = null;
    this.next = null;
    this.prev = null;
    this.totalItems = 0;
    this.dirty = false;
    this.needsUpdate = false;
    this.needsPure = false;
  }
}
