// SPDX-License-Identifier: MIT OR Apache-2.0
// Type check only (`tsc`, in `lint`): each framework's model hook takes any model, a bare one from
// `createModel()`, any `PlaygroundCore`, `createPlayground()`'s and an element's, and types the
// slice by that model's snapshot (docs/plan.md D154): a bare model's has each feature's keys as
// optional, the same type before and after `use()` (D117). Here, not beside each hook: a framework
// package may not import `@paidia/core`, which a site's bare model comes from.
import type { createModel, createPlayground, PlaygroundCore } from "../../core/index.ts";
import type { PaidiaPlaygroundElement } from "../../element/index.ts";
import { expectTypeOf } from "vitest";
import type { playgroundSignal as angularSignal } from "../angular/index.ts";
import type { usePlaygroundState as preactState } from "../preact/hooks.ts";
import type { playgroundSignal as preactSignal } from "../preact/signals.ts";
import type { usePlaygroundState as reactState } from "../react/hooks.ts";
import type { createPlaygroundState as solidState } from "../solid/state.ts";
import type { playgroundState as svelteState } from "../svelte/state.ts";
import type { usePlaygroundState as vueState } from "../vue/hooks.ts";

type Bare = ReturnType<typeof createModel>;
type Scripted = ReturnType<typeof createPlayground>;
type Element = NonNullable<PaidiaPlaygroundElement["playground"]>;
type SnapshotOf<M extends { getSnapshot(): unknown }> = ReturnType<M["getSnapshot"]>;

declare const bare: Bare;
declare const core: PlaygroundCore;
declare const scripted: Scripted;
declare const element: Element;

declare const react: typeof reactState;
declare const preact: typeof preactState;
declare const signal: typeof preactSignal;
declare const vue: typeof vueState;
declare const svelte: typeof svelteState;
declare const solid: typeof solidState;
declare const angular: typeof angularSignal;

/** The slice of each, read through every framework's hook. */
export function slices(): void {
  // A bare model: its own snapshot, the core's keys, and each feature's as optional.
  expectTypeOf(react(bare, (s) => s.phase)).toEqualTypeOf<SnapshotOf<Bare>["phase"] | undefined>();
  expectTypeOf(react(bare)).toEqualTypeOf<SnapshotOf<Bare> | undefined>();
  expectTypeOf(react(bare, (s) => s.diagnostics)).toEqualTypeOf<
    SnapshotOf<PlaygroundCore>["diagnostics"] | undefined
  >();
  // @ts-expect-error: no feature has this key
  react(bare, (s) => s.nothing);
  expectTypeOf(preact(bare, (s) => s.code)).toEqualTypeOf<string | undefined>();
  expectTypeOf(signal(bare, (s) => s.code).value).toEqualTypeOf<string | undefined>();
  expectTypeOf(vue(bare, (s) => s.code).value).toEqualTypeOf<string | undefined>();
  expectTypeOf(
    vue(
      () => bare,
      (s) => s.code,
    ).value,
  ).toEqualTypeOf<string | undefined>();
  expectTypeOf(
    svelte(
      () => bare,
      (s) => s.code,
    ).current,
  ).toEqualTypeOf<string | undefined>();
  expectTypeOf(solid(bare, (s) => s.code)()).toEqualTypeOf<string | undefined>();
  expectTypeOf(
    solid(
      () => bare,
      (s) => s.code,
    )(),
  ).toEqualTypeOf<string | undefined>();
  expectTypeOf(angular(bare, (s) => s.code)()).toEqualTypeOf<string | undefined>();
  expectTypeOf(angular(bare, (s) => s.checked)()).toEqualTypeOf<
    SnapshotOf<PlaygroundCore>["checked"] | undefined
  >();
  // @ts-expect-error: no feature has this key
  angular(bare, (s) => s.nothing);

  // Any `PlaygroundCore`: a feature's key is there once that feature is in, so it may be absent.
  expectTypeOf(react(core, (s) => s.diagnostics)).toEqualTypeOf<
    SnapshotOf<PlaygroundCore>["diagnostics"] | undefined
  >();
  expectTypeOf(svelte(() => core).current).toEqualTypeOf<SnapshotOf<PlaygroundCore> | undefined>();

  // `createPlayground()`'s and an element's: every feature's key from the start.
  for (const model of [scripted, element]) {
    expectTypeOf(react(model, (s) => s.diagnostics)).toEqualTypeOf<
      SnapshotOf<Scripted>["diagnostics"] | undefined
    >();
    expectTypeOf(preact(model)).toEqualTypeOf<SnapshotOf<Scripted> | undefined>();
    expectTypeOf(signal(model).value).toEqualTypeOf<SnapshotOf<Scripted> | undefined>();
    expectTypeOf(vue(model).value).toEqualTypeOf<SnapshotOf<Scripted> | undefined>();
    expectTypeOf(svelte(() => model).current).toEqualTypeOf<SnapshotOf<Scripted> | undefined>();
    expectTypeOf(solid(() => model)()).toEqualTypeOf<SnapshotOf<Scripted> | undefined>();
    expectTypeOf(angular(() => model)()).toEqualTypeOf<SnapshotOf<Scripted> | undefined>();
  }

  // No model yet: the slice is typed as an element's would be, and a type argument still names it.
  expectTypeOf(react(undefined, (s) => s.diagnostics)).toEqualTypeOf<
    SnapshotOf<Scripted>["diagnostics"] | undefined
  >();
  expectTypeOf(react<string>(element, (s) => s.code)).toEqualTypeOf<string | undefined>();
}
