/**
 * 接触池。
 *
 * 来源：docs/06 §4（ContactPool）
 *
 * ## 为什么必须用对象池（而不是每步 new）
 *
 * 两个理由，第二个更致命：
 * 1. **性能**：物理以固定步长 1/60 s 运行，每步都可能新建/丢弃接触对象，
 *     垃圾回收的抖动会直接体现为掉帧。
 * 2. **确定性**：见 docs/10 §3.3——对象分配与回收顺序会影响
 *     **接触的求解顺序**，而岛式求解器对顺序敏感（docs/06 §5.1）。
 *     为了「同一初始状态 + 同一击球参数 → 逐位一致」，必须复用固定数量的对象。
 *
 * 池内的接触对象在整局生命周期内**不释放**，只做 reset 复用。
 */
import type { Contact } from './Contact.js';
import { SPContact } from './SPContact.js';
import { SSContact } from './SSContact.js';
import { TipContact } from './TipContact.js';

export class ContactPool {
  private readonly ssPool: SSContact[] = [];
  private readonly spPool: SPContact[] = [];
  private readonly tipPool: TipContact[] = [];

  /** 本步已借出的数量（每步开始时归零） */
  private ssUsed = 0;
  private spUsed = 0;
  private tipUsed = 0;

  /**
   * 本步枚举到的接触，**按加入顺序**。
   *
   * ⚠️ 顺序必须确定：碰撞检测按「球 uid 升序 × 多面体 uid 升序」枚举，
   *    所以这里的顺序是可复现的，不依赖 Map 迭代或对象地址。
   */
  private readonly _active: Contact[] = [];

  /** 历史峰值（调参面板用，见 docs/08 §2.4） */
  peakSS = 0;
  peakSP = 0;

  /** 每步开始时调用：只重置计数，不释放对象 */
  beginStep(): void {
    this.ssUsed = 0;
    this.spUsed = 0;
    this.tipUsed = 0;
    this._active.length = 0;
  }

  /** 借一个球-球接触 */
  acquireSS(): SSContact {
    let c = this.ssPool[this.ssUsed];
    if (!c) {
      c = new SSContact();
      this.ssPool.push(c);
    }
    this.ssUsed++;
    if (this.ssUsed > this.peakSS) this.peakSS = this.ssUsed;
    c.id = this.ssUsed;
    c.toi = 0;
    c.life = 0;
    this._active.push(c);
    return c;
  }

  /** 借一个球-面接触 */
  acquireSP(): SPContact {
    let c = this.spPool[this.spUsed];
    if (!c) {
      c = new SPContact();
      this.spPool.push(c);
    }
    this.spUsed++;
    if (this.spUsed > this.peakSP) this.peakSP = this.spUsed;
    c.id = this.ssUsed + this.spUsed; // 全局唯一 id
    c.toi = 0;
    c.life = 0;
    this._active.push(c);
    return c;
  }

  /**
   * 借一个球杆尖头接触。
   *
   * ⚠️ 尖头接触**不进 `_active`**：它不是碰撞检测的产物，
   *    而是击球瞬间单独施加的一次冲量，不参与岛式求解。
   */
  acquireTip(): TipContact {
    let c = this.tipPool[this.tipUsed];
    if (!c) {
      c = new TipContact();
      this.tipPool.push(c);
    }
    this.tipUsed++;
    return c;
  }

  /** 本步枚举到的接触（按确定顺序） */
  get active(): readonly Contact[] {
    return this._active;
  }

  get counts(): { ss: number; sp: number; tip: number } {
    return { ss: this.ssUsed, sp: this.spUsed, tip: this.tipUsed };
  }

  /** 池容量（调试用） */
  get capacity(): { ss: number; sp: number; tip: number } {
    return { ss: this.ssPool.length, sp: this.spPool.length, tip: this.tipPool.length };
  }
}
