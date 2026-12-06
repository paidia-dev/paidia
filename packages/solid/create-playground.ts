/**
 * The playground model, tracked by Solid (docs/plan.md D10, D69): the same
 * `Playground` as `paidia/core`, whose getters read a signal that the
 * model's `subscribe()` bumps, so `pg.state.engine` or `pg.output("run").items`
 * in a Solid scope re-run when they change. Disposed with its owner.
 *
 * The signal is written a microtask after the model changes: a model may
 * change while a component body runs, where Solid 2 allows no write.
 */
import { createSignal, getOwner, onCleanup } from "solid-js";
import { isServer } from "@solidjs/web";
import {
  createPlayground as createModel,
  type Playground,
  type PlaygroundOptions,
} from "../core/facade.ts";

/** A `Playground` whose reads are tracked. The model underneath is `untracked(pg)`. */
export function trackPlayground(model: Playground): Playground {
  const [version, bump] = createSignal(0, { equals: false });
  let queued = false;
  const off = model.subscribe(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      bump(version() + 1);
    });
  });
  if (getOwner()) onCleanup(off);
  const proxy: Playground = new Proxy(model, {
    get(target, key) {
      version();
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
    set(target, key, value) {
      return Reflect.set(target, key, value, target);
    },
  });
  models.set(proxy, model);
  return proxy;
}

const models = new WeakMap<Playground, Playground>();

/** The model under a tracked playground (or the playground itself). */
export function untracked(pg: Playground): Playground {
  return models.get(pg) ?? pg;
}

/**
 * Makes a playground, tracked and disposed with the owner. On a server it is
 * made as well (its calls wait for a package that is never fetched there).
 */
export function createPlayground(options: PlaygroundOptions): Playground {
  const model = createModel(options);
  if (!isServer && getOwner()) onCleanup(() => model.dispose());
  return trackPlayground(model);
}
