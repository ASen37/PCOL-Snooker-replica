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
 *
 * ⚠️ 实现差异：原版用**双向链表**串接接触；本实现用**数组**。
 *    在每步重建的模型下数组更简单，且顺序天然确定（保持传入顺序）。
 */
export class Island {
  id = 0;
  inUse = false;

  /** 岛内的接触（保持加入顺序，即接触池的枚举顺序） */
  readonly contacts: Contact[] = [];

  /** 是否需要重新求解 */
  dirty = false;
  /** 是否需要重新计算拓扑 */
  needsUpdate = false;
  /** 是否需要重新分割 */
  needsPure = false;

  /** 岛中的接触数（与 docs/06 §5.2 的 totalItems 对应） */
  get totalItems(): number {
    return this.contacts.length;
  }

  reset(id: number): void {
    this.id = id;
    this.inUse = true;
    this.contacts.length = 0;
    this.dirty = false;
    this.needsUpdate = false;
    this.needsPure = false;
  }

  /** 挂入一个接触 */
  attach(contact: Contact): void {
    this.contacts.push(contact);
  }

  /** 遍历岛内接触（供求解器使用） */
  forEachContact(fn: (c: Contact) => void): void {
    for (let i = 0; i < this.contacts.length; i++) fn(this.contacts[i]!);
  }
}
