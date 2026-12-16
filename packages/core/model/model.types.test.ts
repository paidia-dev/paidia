/**
 * The model's own members as a site writes them (docs/plan.md D92, D117): `tsc` checks this file
 * (`lint`); nothing in it reaches a model at run time.
 */
import { describe, expectTypeOf, it } from "vitest";
import type { Playground } from "../facade.ts";
import type { createModel, Model } from "./model.ts";
import type { PlaygroundOptions } from "./types.ts";

describe("dependsOn", () => {
  it("takes a bare model from createModel() as well as a playground and an id", () => {
    type Earlier = NonNullable<PlaygroundOptions["dependsOn"]>[number];
    expectTypeOf<ReturnType<typeof createModel>>().toMatchTypeOf<Earlier>();
    expectTypeOf<Playground>().toMatchTypeOf<Earlier>();
    expectTypeOf<string>().toMatchTypeOf<Earlier>();
    // The option, the model's property and the playground's agree.
    expectTypeOf<Model["dependsOn"][number]>().toEqualTypeOf<Earlier>();
    expectTypeOf<Playground["dependsOn"][number]>().toEqualTypeOf<Earlier>();
  });
});
