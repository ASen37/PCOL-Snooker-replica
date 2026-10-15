import { EPSILON } from "../math/Vec3.js";
import { Island } from "./Island.js";
import { ObjectPool, type PooledItem } from "./ObjectPool.js";
import type { Contact } from "./Contact.js";

const PURGE_SCRATCH: Island[] = [];

/**
 * Island manager: groups contacts by shared body ids over an idi/idj grid.
 * Port of the bundle's island manager, including the incremental
 * `__pureIsland` split that regroups an island when contacts are removed.
 */
export class Islands {
  pool: ObjectPool<Island>;
  private __entry: Island | null = null;
  private __tail: Island | null = null;
  idMap: Int8Array | null = null;
  private __pureMap: Int8Array | null = null;
  ssIdCounter: Uint8Array | null = null;
  restingGrid: Uint8Array[] = [];
  width = 0;
  height = 0;
  dataWidth = 0;
  dataHeight = 0;
  ssIdStart = 0;
  nIslands = 0;
  totalItems = 0;
  needsPure = false;
  needsUpdate = false;

  constructor(initialIslands: number) {
    this.pool = new ObjectPool<Island>("island", Island, initialIslands);
  }

  get entry(): Island | null {
    if (this.needsPure) this.__pureIslands();
    return this.__entry;
  }

  get tail(): Island | null {
    if (this.needsPure) this.__pureIslands();
    return this.__tail;
  }

  resize(totalIds: number, ssIdStart: number): void {
    this.ssIdStart = ssIdStart;
    const width = totalIds;
    const height = totalIds - ssIdStart;
    let reallocated = false;
    if (height > this.dataHeight) {
      reallocated = true;
      this.dataHeight = height;
      this.idMap = new Int8Array(height);
      this.__pureMap = new Int8Array(height);
      this.ssIdCounter = new Uint8Array(height);
    }
    if (width > this.dataWidth) {
      reallocated = true;
      this.dataWidth = width;
    }
    if (reallocated) {
      const grid = this.restingGrid;
      grid.length = 0;
      for (let i = 0; i !== height; ++i) grid[i] = new Uint8Array(width);
    }
    this.width = width;
    this.height = height;
    this.freeAll();
  }

  freeAll(): void {
    this.pool.freeAll();
    this.__entry = null;
    this.__tail = null;
    const width = this.width;
    const height = this.height;
    const idMap = this.idMap!;
    for (let i = 0; i !== height; ++i) idMap[i] = -1;
    const counter = this.ssIdCounter!;
    for (let i = 0; i !== height; ++i) counter[i] = 0;
    const grid = this.restingGrid;
    for (let i = 0; i !== height; ++i) {
      const row = grid[i];
      for (let j = 0; j !== width; ++j) row[j] = 0;
    }
    this.nIslands = 0;
    this.totalItems = 0;
    this.needsUpdate = false;
  }

  isResting(idi: number, idj: number): boolean {
    const cell = this.restingGrid[idi - this.ssIdStart][idj];
    if (cell !== 0 && cell !== 1) {
      throw new Error(`resting grid error: ${cell} idi,idj: ${idi}->${idj}`);
    }
    return cell !== 0;
  }

  markReupdate(idi: number): void {
    if (this.needsPure) this.__pureIslands();
    const island = this.pool.indexAt(this.idMap![idi - this.ssIdStart]);
    if (island) island.needsUpdate = true;
  }

  getNContacts(idi: number): number {
    return this.ssIdCounter![idi - this.ssIdStart];
  }

  getIslandByIdi(idi: number): Island | null {
    const id = this.idMap![idi - this.ssIdStart];
    return id !== -1 ? this.pool.indexAt(id) : null;
  }

  add(contact: Contact): void {
    contact.markedAsKilled = false;
    if (contact.isSS) this.__addSS(contact);
    else this.__addSP(contact);
    this.totalItems++;
  }

  private __addSP(contact: Contact): void {
    if (this.needsPure) this.__pureIslands();
    const idMap = this.idMap!;
    const row = contact.idi - this.ssIdStart;
    const islandId = idMap[row];
    this.ssIdCounter![row]++;
    this.restingGrid[row][contact.idj]++;
    if (islandId !== -1) {
      this.pool.indexAt(islandId).push(contact);
    } else {
      const island = this.pool.acquire();
      island.setEntry(contact);
      idMap[row] = island.id;
      this.__appendIsland(island);
      this.nIslands++;
    }
  }

  private __addSS(contact: Contact): void {
    if (this.needsPure) this.__pureIslands();
    const idMap = this.idMap!;
    const pool = this.pool;
    const rowI = contact.idi - this.ssIdStart;
    const rowJ = contact.idj - this.ssIdStart;
    const idI = idMap[rowI];
    const idJ = idMap[rowJ];
    this.ssIdCounter![rowI]++;
    this.ssIdCounter![rowJ]++;
    this.restingGrid[rowI][contact.idj]++;
    this.restingGrid[rowJ][contact.idi]++;
    if (idI !== -1) {
      const island = pool.indexAt(idI);
      if (idJ !== -1 && idI !== idJ) {
        const other = pool.indexAt(idJ);
        island.merge(other);
        this.__removeIsland(other);
        for (let i = 0, n = this.height; i !== n; ++i) {
          if (idMap[i] === idJ) idMap[i] = idI;
        }
      } else {
        idMap[rowJ] = idI;
      }
      island.push(contact);
    } else if (idJ !== -1) {
      pool.indexAt(idJ).push(contact);
      idMap[rowI] = idJ;
    } else {
      const island = pool.acquire();
      island.setEntry(contact);
      idMap[rowI] = island.id;
      idMap[rowJ] = island.id;
      this.__appendIsland(island);
      this.nIslands++;
    }
  }

  private __appendIsland(island: Island): void {
    if (this.__tail) {
      this.__tail.next = island;
      island.prev = this.__tail;
      this.__tail = island;
    } else {
      this.__entry = island;
      this.__tail = island;
    }
  }

  private __removeIsland(island: Island): void {
    const prev = island.prev;
    const next = island.next;
    if (prev) prev.next = next;
    else this.__entry = next;
    if (next) next.prev = prev;
    else this.__tail = prev;
    this.nIslands--;
    island.free();
  }

  private __pureIslands(): void {
    this.needsPure = false;
    let island = this.__entry;
    while (island) {
      if (island.needsPure) this.__pureIsland(island);
      island = island.next;
    }
  }

  removeAllContactsWithId(id: number): void {
    const idMap = this.idMap!;
    const start = this.ssIdStart;
    const row = id - start;
    const counter = this.ssIdCounter!;
    if (idMap[row] === -1) {
      if (counter[row] !== 0) throw new Error("HERER>>>>");
      return;
    }
    const island = this.pool.indexAt(idMap[row]);
    const grid = this.restingGrid;
    let contact = island.itemEntry;
    while (contact) {
      const next = contact.next;
      if (contact.idi === id) {
        this.totalItems--;
        grid[row][contact.idj]--;
        island.remove(contact);
        contact.free();
        if (contact.isSS) {
          const otherRow = contact.idj - start;
          grid[otherRow][id]--;
          if (--counter[otherRow] === 0) idMap[otherRow] = -1;
        }
      } else if (contact.idj === id) {
        this.totalItems--;
        grid[row][contact.idi]--;
        island.remove(contact);
        contact.free();
        const otherRow = contact.idi - start;
        grid[otherRow][id]--;
        if (--counter[otherRow] === 0) idMap[otherRow] = -1;
      }
      contact = next;
    }
    counter[row] = 0;
    idMap[row] = -1;
    if (island.totalItems === 0) {
      this.__removeIsland(island);
    } else if (island.totalItems > 1) {
      island.needsPure = true;
      this.needsPure = true;
    }
  }

  remove(contact: Contact, freeContact: boolean): void {
    this.totalItems--;
    const idMap = this.idMap!;
    const row = contact.idi - this.ssIdStart;
    const island = this.pool.indexAt(idMap[row]);
    const counter = this.ssIdCounter!;
    const grid = this.restingGrid;
    island.remove(contact);
    if (contact.isSS) {
      const otherRow = contact.idj - this.ssIdStart;
      let anyLeft = true;
      grid[row][contact.idj]--;
      grid[otherRow][contact.idi]--;
      if (--counter[row] === 0) {
        idMap[row] = -1;
        anyLeft = false;
      }
      if (--counter[otherRow] === 0) {
        idMap[otherRow] = -1;
        anyLeft = false;
      }
      if (island.totalItems === 0) {
        this.__removeIsland(island);
      } else if (anyLeft) {
        island.needsPure = true;
        this.needsPure = true;
      }
    } else {
      grid[row][contact.idj]--;
      if (--counter[row] === 0) idMap[row] = -1;
      if (island.totalItems === 0) this.__removeIsland(island);
    }
    if (freeContact) contact.free();
  }

  /**
   * Regroup an island whose contacts no longer form one connected cluster.
   * Walks the contact list assigning connected contacts back to the island
   * and moving stragglers into freshly acquired islands appended at the tail.
   */
  private __pureIsland(target: Island): void {
    const pureMap = this.__pureMap!;
    const idMap = this.idMap!;
    const scratch = PURGE_SCRATCH;
    const start = this.ssIdStart;

    let island: Island = target;
    let pass = 0;
    let contact = island.itemEntry;

    for (let i = 0, n = this.height; i !== n; ++i) pureMap[i] = -1;
    scratch[pass] = island;

    while (contact) {
      const islandId = island.id;
      let keptTail: Contact;
      let count = 1;

      const firstRow = contact.idi - start;
      pureMap[firstRow] = pass;
      idMap[firstRow] = islandId;
      if (contact.isSS) {
        const other = contact.idj - start;
        pureMap[other] = pass;
        idMap[other] = islandId;
      }

      let current: Contact | null = contact.next;
      keptTail = contact;
      // first sweep: keep the leading run of connected contacts
      while (current) {
        const rowI = current.idi - start;
        const rowJ = current.idj - start;
        if (pureMap[rowI] === pass) {
          idMap[rowI] = islandId;
          if (current.isSS) {
            pureMap[rowJ] = pass;
            idMap[rowJ] = islandId;
          }
          keptTail = current;
          count++;
        } else {
          if (pureMap[rowJ] !== pass) break;
          pureMap[rowI] = pass;
          idMap[rowI] = islandId;
          idMap[rowJ] = islandId;
          keptTail = current;
          count++;
        }
        current = current.next;
      }

      // second sweep: pull in any later contacts touching this cluster
      current = keptTail.next;
      while (current) {
        const rowI = current.idi - start;
        const rowJ = current.idj - start;
        if (pureMap[rowI] === pass || pureMap[rowJ] === pass) {
          const prev = current.prev!;
          const next = current.next;
          pureMap[rowI] = pass;
          idMap[rowI] = islandId;
          if (current.isSS) {
            pureMap[rowJ] = pass;
            idMap[rowJ] = islandId;
          }
          prev.next = next;
          if (next) next.prev = prev;
          if (keptTail.next) keptTail.next.prev = current;
          current.next = keptTail.next;
          keptTail.next = current;
          current.prev = keptTail;
          keptTail = current;
          count++;
        }
        current = current.next;
      }

      const rest = keptTail.next;
      contact.prev = null;
      keptTail.next = null;
      island.itemEntry = contact;
      island.itemTail = keptTail;
      island.totalItems = count;
      island.needsPure = false;

      contact = rest;
      if (contact) {
        scratch[++pass] = island = this.pool.acquire();
      }
    }

    for (let i = 1, n = scratch.length; i < n; ++i) {
      const extra = scratch[i];
      this.__tail!.next = extra;
      extra.prev = this.__tail;
      this.__tail = extra;
      extra.dirty = true;
      this.nIslands++;
    }
    scratch.length = 0;
  }
}
