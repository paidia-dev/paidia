/**
 * The model's observable snapshot (docs/plan.md D79, D137): a store that keeps
 * one immutable object until something changes, shares the parts that did not
 * change, and tells its listeners once per microtask.
 *
 * - `get()` returns the same object (`Object.is`) until `commit()` brings a
 *   different value; a commit equal to the current one changes nothing. A commit
 *   names the keys that may have changed, and only those are compared.
 * - `subscribe` is one stable function; a listener is called with no argument,
 *   after a change, at most once per microtask (`touch()` notifies without a
 *   commit, for a change the snapshot does not carry).
 * - `select()` reads one part, identical while that part does not change: it is
 *   picked again after a change, and a part that is the same object is not compared.
 *
 * No DOM, no framework: `useSyncExternalStore`, a Vue ref, a Svelte store or a
 * Solid signal wrap `subscribe` and `get`.
 */

/** A part of a snapshot, kept identical while it does not change. */
export interface Selection<T> {
  get(): T;
  subscribe(listener: () => void): () => void;
}

export interface Store<S extends { readonly version: number }> {
  /** The current snapshot. */
  get(): S;
  /**
   * Makes the keys of `next` current where they differ; returns whether one did. `version`
   * counts the changes. A key `next` does not have stays as it is.
   */
  commit(next: Partial<Omit<S, "version">>): boolean;
  /** Notifies without a commit. */
  touch(): void;
  readonly subscribe: (listener: () => void) => () => void;
  select<T>(pick: (snapshot: S) => T): Selection<T>;
  /** Drops every listener: nothing is notified afterwards. */
  dispose(): void;
}

function plain(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * `next`, with every part equal to the same part of `prev` replaced by it, so
 * an unchanged part keeps its identity. Arrays and plain objects are compared
 * by content; anything else (a class instance, a function) by identity. An array
 * or object that changed is copied, so that its maker may go on changing its own;
 * with `immutable`, one that shares nothing with `prev` is given as it is.
 */
export function share<T>(prev: unknown, next: T, immutable = false): T {
  if (Object.is(prev, next)) return prev as T;
  if (typeof next !== "object" || next === null || typeof prev !== "object" || prev === null)
    return next;
  if (Array.isArray(next)) {
    if (!Array.isArray(prev)) return next;
    const out = (next as unknown[]).map((v, i) => share(prev[i], v, immutable));
    if (out.length === prev.length && out.every((v, i) => v === prev[i])) return prev as T;
    return immutable && out.every((v, i) => v === next[i]) ? next : (out as T);
  }
  if (Array.isArray(prev) || !plain(next) || !plain(prev)) return next;
  const p = prev as Record<string, unknown>;
  const n = next as Record<string, unknown>;
  const keys = Object.keys(n);
  const out: Record<string, unknown> = {};
  let same = keys.length === Object.keys(p).length;
  let own = immutable;
  for (const key of keys) {
    out[key] = share(p[key], n[key], immutable);
    if (!(key in p) || out[key] !== p[key]) same = false;
    if (out[key] !== n[key]) own = false;
  }
  return (same ? prev : own ? next : out) as T;
}

export function createStore<S extends { readonly version: number }>(
  initial: Omit<S, "version">,
): Store<S> {
  const listeners = new Set<() => void>();
  let current = { ...initial, version: 0 } as S;
  let queued = false;
  let disposed = false;

  const schedule = (): void => {
    if (queued || disposed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (disposed) return;
      for (const listener of [...listeners]) listener();
    });
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    get: () => current,
    commit(next) {
      const now = current as Record<string, unknown>;
      const changed: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(next)) {
        const kept = share(now[key], value);
        if (!(key in now) || !Object.is(kept, now[key])) changed[key] = kept;
      }
      if (Object.keys(changed).length === 0) return false;
      current = { ...current, ...changed, version: current.version + 1 };
      schedule();
      return true;
    },
    touch: schedule,
    subscribe,
    select<T>(pick: (snapshot: S) => T): Selection<T> {
      let from = current;
      let picked = pick(from);
      let value = picked;
      const get = (): T => {
        if (from === current) return value;
        from = current;
        const next = pick(from);
        // The same part of the snapshot: nothing to compare.
        if (!Object.is(next, picked)) value = share(value, next, true);
        picked = next;
        return value;
      };
      return {
        get,
        subscribe(listener) {
          let seen = get();
          return subscribe(() => {
            const now = get();
            if (Object.is(now, seen)) return;
            seen = now;
            listener();
          });
        },
      };
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
