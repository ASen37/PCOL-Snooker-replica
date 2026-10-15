type Listener = (payload?: unknown) => void;

/** Minimal node-style emitter (bundle module 14 surface used by the game). */
export class Emitter {
  private _events: Record<string, Listener[]> = Object.create(null);

  on(event: string, listener: Listener): this {
    (this._events[event] || (this._events[event] = [])).push(listener);
    return this;
  }

  off(event: string, listener: Listener): this {
    const list = this._events[event];
    if (!list) return this;
    const i = list.indexOf(listener);
    if (i !== -1) list.splice(i, 1);
    return this;
  }

  emit(event: string, payload?: unknown): boolean {
    const list = this._events[event];
    if (!list || list.length === 0) return false;
    for (let i = 0; i < list.length; i++) list[i](payload);
    return true;
  }

  removeAllListeners(event?: string): this {
    if (event === undefined) this._events = Object.create(null);
    else delete this._events[event];
    return this;
  }
}
