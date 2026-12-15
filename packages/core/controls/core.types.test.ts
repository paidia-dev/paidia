/**
 * What a control's press gets (docs/plan.md D116, D138): `PlaygroundCore`, which a model from
 * `createModel()` and a `Playground` both are. `tsc` checks this file (`lint`); the functions
 * below are never run.
 */
import { describe, expectTypeOf, it } from "vitest";
import type { Playground, PlaygroundCore, PlaygroundCoreSnapshot } from "../facade.ts";
import type { Model } from "../model/model.ts";
import type { DiffKeys, LspKeys } from "../model/types.ts";
import { type Control, control, pressControl } from "./control.ts";

describe("PlaygroundCore", () => {
  it("is what a model and a playground both are, and what a press gets", () => {
    expectTypeOf<Model>().toMatchTypeOf<PlaygroundCore>();
    expectTypeOf<Playground>().toMatchTypeOf<PlaygroundCore>();
    expectTypeOf<Parameters<NonNullable<Control["press"]>>[0]>().toEqualTypeOf<PlaygroundCore>();
    const bare = (model: Model, event: Event) => {
      control(model, "run");
      return pressControl(model, "run", event);
    };
    expectTypeOf(bare).returns.resolves.toBeVoid();
  });

  it("reaches a feature's methods through feature(), and its snapshot keys may be missing", () => {
    const press = async (pg: PlaygroundCore) => {
      // @ts-expect-error a feature's method is the playground's, not the core's.
      await pg.format();
      await (await pg.feature("lsp")).format();
    };
    expectTypeOf(press).returns.resolves.toBeVoid();
    expectTypeOf<PlaygroundCoreSnapshot["pinned"]>().toEqualTypeOf<
      DiffKeys["pinned"] | undefined
    >();
    expectTypeOf<PlaygroundCoreSnapshot["capabilities"]>().toEqualTypeOf<
      LspKeys["capabilities"] | undefined
    >();
  });
});
