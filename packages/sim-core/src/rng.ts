/**
 * 带种子的伪随机数生成器。
 *
 * ⚠️ 这是本复刻工程相对原版的**新增件**（原版直接用 `Math.random`）。
 *
 * 背景（docs/10 §5.3）：
 * 原版 `1.chunk.js` 里有 **15 处** `Math.random`，集中在 AI 决策：
 * - `_randomRoute` —— AI 卡住时的随机找球方向
 * - 瞄准扰动 —— `1 - Math.pow(Math.random(), chaoticSeed)`
 * - AI「思考」延迟 —— `1 + Math.random()`
 *
 * 在**服务端权威**模型下这些随机性本身无害（客户端不跑 AI、不跑权威物理），
 * 但为了「同一杆可重放」「录像可复现」，服务端应把该杆使用的**种子**随结果下发。
 * 因此内核一律通过本模块取随机数，而不是直接调 `Math.random`。
 *
 * 算法：mulberry32 —— 32 位状态、周期 2^32，质量足够 AI 扰动使用，且实现极简。
 */
export class Rng {
  private state: number;

  constructor(seed: number) {
    // 强制为 32 位无符号整数
    this.state = seed >>> 0;
  }

  /** 从字符串派生种子（便于把 `shotSeq` 或 `roomId` 直接当种子） */
  static fromString(s: string): Rng {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return new Rng(h);
  }

  /** 下一个 32 位无符号整数 */
  nextUint32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** [0, 1) 区间浮点数——替代 `Math.random()` 的直接替换 */
  next(): number {
    return this.nextUint32() / 4294967296;
  }

  /** [min, max) 区间浮点数 */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** [0, n) 区间整数 */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  /** 以概率 p 返回 true */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** 当前种子（用于把「本杆用了什么种子」写进关键帧，供回放复现） */
  get currentSeed(): number {
    return this.state;
  }
}

/**
 * 全局默认 RNG。
 *
 * ⚠️ 纪律要求：内核代码**不得**直接调用 `Math.random()`。
 * 所有随机性必须走 Rng 实例，以便种子化与回放。
 * （CI 的 lint 规则应把 `Math.random` 在内核目录下标为错误，见 docs/10 §12 的风险缓解。）
 */
let defaultRng: Rng | null = null;

/** 初始化/重置全局 RNG（服务端每局或每杆调用） */
export function seedGlobalRng(seed: number | string): Rng {
  defaultRng = typeof seed === 'string' ? Rng.fromString(seed) : new Rng(seed);
  return defaultRng;
}

/** 取全局 RNG；未初始化时抛错，避免静默产生不可复现的随机数 */
export function globalRng(): Rng {
  if (!defaultRng) {
    throw new Error('全局 RNG 尚未初始化：请先调用 seedGlobalRng()（docs/10 §5.3）');
  }
  return defaultRng;
}
