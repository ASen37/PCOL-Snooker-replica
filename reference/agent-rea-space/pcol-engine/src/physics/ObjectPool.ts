export interface PooledItem {
  inUse: boolean;
  activate(): unknown;
  free(): void;
  dispose?(): void;
}

export type PooledItemClass<T extends PooledItem> = new (pool: ObjectPool<T>, id: number) => T;

/** Fixed-capacity object pool with a freed-index stack, ported from the bundle. */
export class ObjectPool<T extends PooledItem> {
  pool: T[] = [];
  freedIndices: Uint16Array;
  maxFreedIndex: number;
  freedIndex = -1;
  poolIndex = -1;
  itemClass: PooledItemClass<T>;
  maxExpCount: number;
  name: string;

  constructor(name: string, itemClass: PooledItemClass<T>, initialSize: number) {
    for (let i = 0; i !== initialSize; ++i) {
      this.pool[i] = new itemClass(this, i) as T;
    }
    this.freedIndices = new Uint16Array(initialSize);
    this.maxFreedIndex = initialSize - 1;
    this.itemClass = itemClass;
    this.maxExpCount = Math.max(1, initialSize);
    this.name = name;
  }

  get size(): number {
    return this.pool.length;
  }

  get nInUse(): number {
    let count = 0;
    for (let i = 0, n = this.pool.length; i !== n; ++i) {
      if (this.pool[i].inUse) count++;
    }
    return count;
  }

  freeIndex(id: number): void {
    if (this.freedIndex < this.maxFreedIndex) {
      this.freedIndices[++this.freedIndex] = id;
    }
  }

  dispose(): void {
    for (let i = 0, n = this.pool.length; i < n; ++i) {
      const item = this.pool[i] as PooledItem;
      item.dispose?.();
    }
  }

  indexAt(id: number): T {
    return this.pool[id];
  }

  freeAll(): void {
    for (let i = 0, n = this.pool.length; i !== n; ++i) this.pool[i].free();
    this.freedIndex = -1;
    this.poolIndex = -1;
  }

  acquire(): T {
    let item: T;
    const pool = this.pool;
    if (this.freedIndex !== -1) {
      item = pool[this.freedIndices[this.freedIndex]];
      this.freedIndex--;
      return item.activate() as T;
    }
    for (let i = 0, n = pool.length; i !== n; ++i) {
      item = pool[++this.poolIndex % n];
      if (!item.inUse) return item.activate() as T;
    }
    const len = pool.length;
    this.poolIndex = len;
    const grow = Math.min(this.maxExpCount, Math.floor(Math.floor(len / 3) + 1));
    for (let i = 0; i < grow; ++i) {
      pool.push(new this.itemClass(this, pool.length) as T);
    }
    return pool[this.poolIndex].activate() as T;
  }
}
