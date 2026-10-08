import type { Contact } from '../contact/Contact.js';
import type { Island } from './Island.js';

/**
 * 岛管理器。
 *
 * 来源：docs/06 §5.3
 *
 * 职责：把接触归入岛、按需重新分割（连通分量算法）、维护物体→岛的映射。
 *
 * ⚠️ TODO(M2)：完整实现。当前只保留结构与类型，
 *    具体算法（`__pureIslands` 的连通分量分割、`merge`、`restingGrid`）
 *    待按 docs/06 §5.3 逐项落地。
 */
export class IslandManager {
  private readonly pool: Island[] = [];
  private entry: Island | null = null;
  private tail: Island | null = null;

  /** 物体 uid → 岛 id 映射 */
  private idMap = new Int8Array(0);

  /** 活跃岛数 */
  nIslands = 0;
  /** 总接触数 */
  totalItems = 0;
  /** 是否需要全局重新分割 */
  needsPure = false;

  /** 按物体数量初始化映射表 */
  constructor(maxBodies = 64) {
    this.idMap = new Int8Array(maxBodies).fill(-1);
  }

  get entryIsland(): Island | null {
    return this.entry;
  }

  /** 添加接触并归入岛 */
  add(contact: Contact): void {
    // TODO(M2)：SS 接触把两球归入同一岛；SP 接触把球归入面的岛
    void contact;
    throw new Error('IslandManager.add 尚未实现（M2）');
  }

  /** 移除接触 */
  remove(contact: Contact): void {
    void contact;
    throw new Error('IslandManager.remove 尚未实现（M2）');
  }

  /** 重新分割所有脏岛（连通分量算法） */
  pureIslands(): void {
    throw new Error('IslandManager.pureIslands 尚未实现（M2）');
  }

  /** 合并两个岛 */
  merge(a: Island, b: Island): void {
    void a;
    void b;
    throw new Error('IslandManager.merge 尚未实现（M2）');
  }
}
