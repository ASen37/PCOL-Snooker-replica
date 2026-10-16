import type { Body } from '../body/Body.js';
import type { Contact } from '../contact/Contact.js';
import { Island } from './Island.js';

/**
 * 接触对键的进位基数。
 *
 * 键 = `idi · PAIR_STRIDE + idj`。两侧 uid 的量级：多面体从 1000 起（见
 * `meshLoader.loadCollisionMesh` 的 `uidBase`），球紧接着排在后面（`World.reset`
 * 里 `uid = maxPolyUid + 1`），22 球 + 66 面 ⇒ 实际全部 < 2000。
 * 取 2²¹ 留了三个数量级的余量。
 */
const PAIR_STRIDE = 0x200000;

/** 把接触的两侧 uid 压成一个确定的数值键（顺序敏感，与 bi/bj 一致） */
function pairKey(contact: Contact): number {
  return contact.idi * PAIR_STRIDE + contact.idj;
}

/**
 * 岛管理器：把接触按**连通性**分组为「岛」。
 *
 * 来源：docs/06 §5.1–5.3
 *
 * ## 为什么用岛式求解（docs/06 §5.1）
 *
 * 传统 Gauss-Seidel 按固定顺序求解所有接触，收敛慢且**顺序敏感**。
 * 岛式求解把相互关联的接触归入一个岛，各岛独立迭代求解，收敛更快。
 * 这也是「不能做确定性帧同步」的原因之一（docs/10 §5.1）——
 * 岛的分割/合并顺序会影响数值结果。
 *
 * ## ⚠️ 与原版实现方式的差异（有意为之，语义一致、手段不同）
 *
 * 原版 `Wi`（IslandManager）维护**增量式**岛结构：双向链表 + `idMap` /
 * `restingGrid` / `__pureMap`，在每次接触增删时做合并与分割。
 * 那套结构容易出现「脏岛未清理」这类隐蔽 bug。
 *
 * 本实现改为**每步从零重建**：
 * - 用 union-find 按**物体**合并（球-球、球-面都能自然连通）
 * - 22 球 × 66 面 的规模下，每步重建开销可忽略
 * - 结果**只依赖接触集合本身**，不依赖历史状态 → 天然可复现
 *
 * ## 🔴 `dirty` 语义（2026-11 修，对齐原版）
 *
 * 原版的 `dirty` 由 `Island.push / setEntry / merge / remove` 置位——也就是
 * **「岛的接触集合发生了变化」**。只有 `dirty` 的岛才会被 `solveList(force=false)`
 * 求解，这是「同一物理步内持续接触只解一次」的实现方式（见 `Solver.solveList`）。
 *
 * 本实现是每步重建，没有增量的 push/merge，所以这里改用**接触对键的差集**来表达
 * 同一件事：
 *
 * > **一个岛是脏的 ⇔ 它包含至少一个「相对上一子步的接触集合是新出现的」接触。**
 *
 * 于是「一直贴着台面的球」在子步之间不再被反复求解，「刚撞上的一对球」所在的岛
 * 立刻被求解。这与原版 `Island.push/merge → dirty = true` 的触发时机一致。
 */
export class IslandManager {
  /** 岛对象池（复用，避免每步分配） */
  private readonly pool: Island[] = [];

  /** 本步构建出的岛 */
  readonly islands: Island[] = [];

  /** 物体序号 → union-find 父节点 */
  private readonly parent: number[] = [];

  /** 物体 → 序号 */
  private readonly bodyKey = new Map<Body, number>();

  /** 上一子步的接触对键集合（用于判定「新出现的接触」） */
  private readonly prevKeys = new Set<number>();
  /** 本子步正在构建的接触对键集合（构建完成后与 `prevKeys` 交换） */
  private readonly curKeys = new Set<number>();
  /** 需要置脏的岛根序号 */
  private readonly dirtyRoots = new Set<number>();

  /** 活跃岛数 */
  nIslands = 0;
  /** 总接触数 */
  totalItems = 0;
  /** 本子步新出现的接触数（诊断用） */
  nNewContacts = 0;

  constructor(maxBodies = 256) {
    void maxBodies; // 容量语义由 Map 动态承担，保留参数是为了与原版接口对齐
  }

  /** union-find 查找根（含路径压缩） */
  private find(x: number): number {
    let root = x;
    for (;;) {
      const p = this.parent[root];
      if (p === undefined || p === root) break;
      root = p;
    }
    let cur = x;
    while (cur !== root) {
      const next = this.parent[cur];
      if (next === undefined) break;
      this.parent[cur] = root;
      cur = next;
    }
    return root;
  }

  /** union-find 合并：固定以较小序号为根，保证合并顺序确定 */
  private union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (ra < rb) this.parent[rb] = ra;
    else this.parent[ra] = rb;
  }

  /**
   * 由接触集合重建岛。
   *
   * ⚠️ 调用方需保证 `contacts` 顺序确定（`ContactPool.active` 已保证）。
   */
  buildIslands(contacts: readonly Contact[]): void {
    this.parent.length = 0;
    this.bodyKey.clear();
    this.islands.length = 0;
    this.nIslands = 0;
    this.totalItems = 0;

    // ---- 0. 记录本子步的接触对键，并挑出「相对上一子步新出现」的那些 ----
    //
    // ⚠️ 这一步必须在 union 之前**独立**完成：`dirtyRoots` 要按最终根来收集，
    //    所以先把新接触的物体记下来，等 union 完了再取根（见第 3 步）。
    this.curKeys.clear();
    this.dirtyRoots.clear();
    this.nNewContacts = 0;
    if (contacts.length === 0) {
      // 没有接触 ⇒ 下一步的「上一子步集合」也是空
      this.commitKeySet();
      return;
    }
    for (const c of contacts) {
      const k = pairKey(c);
      this.curKeys.add(k);
      if (!this.prevKeys.has(k)) this.nNewContacts++;
    }

    // ---- 1. 收集物体，按首次出现顺序分配确定序号 ----
    const keyOf = (b: Body): number => {
      let k = this.bodyKey.get(b);
      if (k === undefined) {
        k = this.parent.length;
        this.parent.push(k);
        this.bodyKey.set(b, k);
      }
      return k;
    };
    for (const c of contacts) {
      keyOf(c.bi);
      keyOf(c.bj);
    }

    // ---- 2. 按接触合并（球-球与球-面都在此连通）----
    for (const c of contacts) {
      this.union(keyOf(c.bi), keyOf(c.bj));
    }

    // ---- 3. 标出「含新接触」的岛（此时 union-find 的根已经定格）----
    for (const c of contacts) {
      if (this.prevKeys.has(pairKey(c))) continue;
      this.dirtyRoots.add(this.find(keyOf(c.bi)));
    }

    // ---- 4. 按根聚合出岛 ----
    const byRoot = new Map<number, Island>();
    const islandOfBody = new Map<number, Island>();

    for (let k = 0; k < this.parent.length; k++) {
      const root = this.find(k);
      let island = byRoot.get(root);
      if (!island) {
        island = this.pool[this.islands.length] ?? new Island();
        this.pool[this.islands.length] = island;
        island.reset(root);
        // `dirty` 就是原版 `Island.push/merge → dirty = true` 的等价物：
        // 只有「接触集合发生了变化」的岛才需要在本子步重新求解。
        island.dirty = this.dirtyRoots.has(root);
        this.islands.push(island);
        byRoot.set(root, island);
      } else if (!island.dirty && this.dirtyRoots.has(root)) {
        island.dirty = true;
      }
      islandOfBody.set(k, island);
    }

    // ---- 5. 接触挂到对应岛（保持传入顺序）----
    for (const c of contacts) {
      const island = islandOfBody.get(this.find(keyOf(c.bi)));
      if (!island) continue;
      island.attach(c);
      this.totalItems++;
    }

    // ---- 6. 岛编号按根序号升序，保证确定 ----
    this.islands.sort((a, b) => a.id - b.id);
    for (let i = 0; i < this.islands.length; i++) {
      this.islands[i].id = i;
    }
    this.nIslands = this.islands.length;

    // ---- 7. 本子步的接触集合成为「上一子步」的基准 ----
    this.commitKeySet();
  }

  /**
   * 把 `curKeys` 提升为「上一子步的接触集合」。
   *
   * ⚠️ 用「搬内容」而不是交换引用：两个 Set 的容量会被复用，
   *    每子步零分配（接触数只有几十项）。
   */
  private commitKeySet(): void {
    this.prevKeys.clear();
    for (const k of this.curKeys) this.prevKeys.add(k);
  }

  /** 语义别名（docs/06 §5.3 用 rebuild 的说法） */
  rebuild(contacts: readonly Contact[]): void {
    this.buildIslands(contacts);
  }

  /** 取某物体所在的岛（调试用） */
  islandOf(body: Body): Island | undefined {
    const k = this.bodyKey.get(body);
    if (k === undefined) return undefined;
    const root = this.find(k);
    return this.islands.find((i) => i.id === root);
  }

  /** 清空 */
  clear(): void {
    this.parent.length = 0;
    this.bodyKey.clear();
    this.islands.length = 0;
    this.nIslands = 0;
    this.totalItems = 0;
    this.nNewContacts = 0;
    // ⚠️ 接触集合的基准也要清掉：`World.restore()` 会把状态退回去，
    //    旧接触不再成立，重建后的第一次 `buildIslands` 必须把全部接触当作「新的」
    //    （否则回退后已经解过的持续接触会被误判为「无需再解」而漏解）。
    this.prevKeys.clear();
    this.curKeys.clear();
    this.dirtyRoots.clear();
  }

  /** 第一个岛（兼容旧接口命名） */
  get entryIsland(): Island | null {
    return this.islands[0] ?? null;
  }
}
