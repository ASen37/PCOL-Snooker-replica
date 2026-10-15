import type { Contact, PolyBody } from "./Contact.js";

export interface PoolItem {
  id: number;
  inUse: boolean;
  activate(): PoolItem;
  free(): void;
  dispose?(): void;
}

export interface IslandPool {
  freeIndex(id: number): void;
}

/** Linked-list group of contacts sharing at least one body. */
export class Island {
  weakParent: IslandPool;
  id: number;
  inUse = false;
  itemEntry: Contact | null = null;
  itemTail: Contact | null = null;
  next: Island | null = null;
  prev: Island | null = null;
  totalItems = 0;
  dirty = false;
  needsUpdate = false;
  needsPure = false;

  constructor(weakParent: IslandPool, id: number) {
    this.weakParent = weakParent;
    this.id = id;
  }

  activate(): Island {
    this.inUse = true;
    return this;
  }

  getGroundContact(idi: number): Contact | null {
    let c = this.itemEntry;
    while (c) {
      if (!c.isSS && c.idi === idi && (c.bj as PolyBody).ground) return c;
      c = c.next;
    }
    return null;
  }

  free(): void {
    this.next = null;
    this.prev = null;
    this.itemEntry = null;
    this.itemTail = null;
    this.totalItems = 0;
    this.inUse = false;
    this.dirty = false;
    this.needsUpdate = false;
    this.needsPure = false;
    this.weakParent.freeIndex(this.id);
  }

  setEntry(item: Contact): void {
    item.next = null;
    item.prev = null;
    this.itemEntry = this.itemTail = item;
    this.totalItems = 1;
    this.dirty = true;
  }

  remove(item: Contact): void {
    const prev = item.prev;
    const next = item.next;
    if (prev) prev.next = next;
    else this.itemEntry = next;
    if (next) next.prev = prev;
    else this.itemTail = prev;
    this.dirty = true;
    this.totalItems--;
    item.prev = null;
    item.next = null;
  }

  push(item: Contact): void {
    this.itemTail!.next = item;
    item.prev = this.itemTail;
    item.next = null;
    this.itemTail = item;
    this.totalItems++;
    this.dirty = true;
  }

  merge(other: Island): void {
    this.itemTail!.next = other.itemEntry;
    other.itemEntry!.prev = this.itemTail;
    this.itemTail = other.itemTail;
    this.totalItems += other.totalItems;
    this.dirty = true;
  }

  toString(): string {
    let c = this.itemEntry;
    if (c) {
      let s = `Island ${this.id}: {count:${this.totalItems}, items:[${c.label}`;
      for (c = c.next; c; c = c.next) s += `,${c.label}`;
      return s + `], tail: ${this.itemTail!.label}}`;
    }
    return `Island ${this.id}: {count:0, items:[]}`;
  }
}
