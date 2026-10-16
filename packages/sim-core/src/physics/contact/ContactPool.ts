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
   * **接触代**（TOI 切分用）。
   *
   * 一个物理步里接触池会被「重新打开」若干次（`reopen()`）：
   * 每轮 TOI 扫描新发现的接触追加在池尾。`generation` 就是这些轮次的编号，
   * `generationStart` 是本代第一个接触的下标。
   *
   * 用途：**把「本轮新发现的接触」与「已在 `actings` 里的持续接触」分开**——
   * 只有前者才需要在本轮被 `solveList(force = false)` 解算
   * （原版 `Island.push/merge → dirty = true` 的等价物）。
   */
  generation = 0;
  private generationStart = 0;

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

  /** 每步开始时调用：重置计数与代，**不释放对象** */
  beginStep(): void {
    this.ssUsed = 0;
    this.spUsed = 0;
    this.tipUsed = 0;
    this.generation = 0;
    this.generationStart = 0;
    this._active.length = 0;
  }

  /**
   * 重新打开池（TOI 切分用）：新的接触从当前游标继续分配，
   * 且被标为**下一个代**。
   *
   * 于是 `contactsFrom(generationStart)` 就是「上一代之后新增的接触」。
   * 原有的接触对象既不被回收也不被改写（它们立刻成为 `actings` 的成员）。
   */
  reopen(): void {
    this.generation++;
    this.generationStart = this._active.length;
  }

  /** 从第 `from` 个开始枚举本步已借出的接触（TOI 切分用来取「新接触」） */
  contactsFrom(from: number): readonly Contact[] {
    return this._active.slice(from);
  }

  /**
   * **隔离接触池的游标复位**（TOI 路径专用）。
   *
   * `ContactPool` 的 `ssPool[i]` / `spPool[i]` 是按「第几次借出」分配的稳定槽位。
   * TOI 扫描每轮都从槽位 0 重新开始借（见 `World.rescanToi` 前的 `resetCursors()`），
   * 所以只要**两次借出的遍历顺序一致**，同一个接触对每轮拿到的就是**同一个对象**——
   * 这正是原版「`pendings` 里的接触对象跨轮稳定」的等价物。
   *
   * 与 `beginStep()` 的区别：**不**清空 `_active`，也不动 `generation`。
   */
  resetCursors(): void {
    this.ssUsed = 0;
    this.spUsed = 0;
  }

  /** 代起点（`reopen()` 之后 = 本代第一个接触的下标） */
  get currentGenerationStart(): number {
    return this.generationStart;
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
    c.generation = this.generation;
    c.publishedInToi = false;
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
    c.generation = this.generation;
    c.publishedInToi = false;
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
