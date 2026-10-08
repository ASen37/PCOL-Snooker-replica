import type { Body } from '../body/Body.js';
import type { Contact } from '../contact/Contact.js';
import { Island } from './Island.js';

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

  /** 活跃岛数 */
  nIslands = 0;
  /** 总接触数 */
  totalItems = 0;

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

    if (contacts.length === 0) return;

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

    // ---- 3. 按根聚合出岛 ----
    const byRoot = new Map<number, Island>();
    const islandOfBody = new Map<number, Island>();

    for (let k = 0; k < this.parent.length; k++) {
      const root = this.find(k);
      let island = byRoot.get(root);
      if (!island) {
        island = this.pool[this.islands.length] ?? new Island();
        this.pool[this.islands.length] = island;
        island.reset(root);
        this.islands.push(island);
        byRoot.set(root, island);
      }
      islandOfBody.set(k, island);
    }

    // ---- 4. 接触挂到对应岛（保持传入顺序）----
    for (const c of contacts) {
      const island = islandOfBody.get(this.find(keyOf(c.bi)));
      if (!island) continue;
      island.attach(c);
      this.totalItems++;
    }

    // ---- 5. 岛编号按根序号升序，保证确定 ----
    this.islands.sort((a, b) => a.id - b.id);
    for (let i = 0; i < this.islands.length; i++) {
      this.islands[i]!.id = i;
      this.islands[i]!.dirty = true;
    }
    this.nIslands = this.islands.length;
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
  }

  /** 第一个岛（兼容旧接口命名） */
  get entryIsland(): Island | null {
    return this.islands[0] ?? null;
  }
}
