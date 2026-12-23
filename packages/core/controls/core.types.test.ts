/**
 * What a control's press gets (docs/plan.md D116, D138): `Model`, which a model from
 * `createModel()` and a `PlaygroundModel` both are; what a press may say back (D143). `tsc` checks
 * this file (`lint`); the functions below are never run.
 */
import { describe, expectTypeOf, it } from "vitest";
import type { PlaygroundModel, Model, ModelSnapshot } from "../facade.ts";
import { type MessageKey, type RegisteredKey, registerMessages } from "../i18n.ts";
import type { DiffKeys, LspKeys } from "../model/types.ts";
import type { createModel } from "../model/model.ts";
import {
  type ACKNOWLEDGED_MS,
  type Acknowledgement,
  acknowledgement,
  type Control,
  type ControlSnapshot,
  control,
  onAcknowledgement,
  pressControl,
} from "./index.ts";

describe("Model", () => {
  it("is what a model and a playground both are, and what a press gets", () => {
    expectTypeOf<ReturnType<typeof createModel>>().toEqualTypeOf<Model>();
    expectTypeOf<PlaygroundModel>().toMatchTypeOf<Model>();
    expectTypeOf<Parameters<NonNullable<Control["press"]>>[0]>().toEqualTypeOf<Model>();
    const bare = (model: Model, event: Event) => {
      control(model, "run");
      return pressControl(model, "run", event);
    };
    expectTypeOf(bare).returns.resolves.toBeVoid();
  });

  it("reaches a feature's methods through feature(), and its snapshot keys may be missing", () => {
    const press = async (pg: Model) => {
      // @ts-expect-error a feature's method is the playground's, not the core's.
      await pg.format();
      await (await pg.feature("lsp")).format();
    };
    expectTypeOf(press).returns.resolves.toBeVoid();
    expectTypeOf<ModelSnapshot["pinned"]>().toEqualTypeOf<DiffKeys["pinned"] | undefined>();
    expectTypeOf<ModelSnapshot["capabilities"]>().toEqualTypeOf<
      LspKeys["capabilities"] | undefined
    >();
  });
});

describe("a press's acknowledgement", () => {
  it("is a key the press says, which state reads from its snapshot and a view from the playground", () => {
    const words = registerMessages("acme", { saved: "Saved" });
    const presses: Control["press"][] = [
      () => ({ said: "copy" }),
      async (_pg, event) => {
        if (!event) return;
        return { said: "copy" };
      },
      async () => ({ said: words.key("saved") }),
      () => {},
      async () => {},
    ];
    expectTypeOf(presses).items.toEqualTypeOf<Control["press"]>();
    // Each on its own: in one array with `() => {}`, a wrong press would reduce to it.
    // @ts-expect-error a press says a key of the catalogue or of the site's words, never a text.
    const text: Control["press"] = () => ({ said: "Saved!" });
    // @ts-expect-error a key of the site's words is what `words.key()` gives, not a string of its shape.
    const shaped: Control["press"] = () => ({ said: "acme.saved" });
    expectTypeOf([text, shaped]).items.toEqualTypeOf<Control["press"]>();
    const shows: Control = {
      name: "acme.save",
      says: ["copied", words.key("saved")],
      state: (s, t) => ({ label: t(s.acknowledged ?? "copy") }),
    };
    expectTypeOf(shows).toEqualTypeOf<Control>();
    expectTypeOf<Control["says"]>().toEqualTypeOf<
      readonly (MessageKey | RegisteredKey)[] | undefined
    >();
    // @ts-expect-error `says` lists keys, never texts.
    const saysText: Control["says"] = ["Saved!"];
    expectTypeOf(saysText).toEqualTypeOf<Control["says"]>();
    expectTypeOf<ControlSnapshot["acknowledged"]>().toEqualTypeOf<
      MessageKey | RegisteredKey | undefined
    >();
    expectTypeOf<Acknowledgement["said"]>().toEqualTypeOf<MessageKey | RegisteredKey>();
    expectTypeOf(acknowledgement).parameter(0).toEqualTypeOf<Model>();
    expectTypeOf(acknowledgement).returns.toEqualTypeOf<Acknowledgement | undefined>();
    expectTypeOf(onAcknowledgement).parameter(1).toEqualTypeOf<() => void>();
    expectTypeOf(onAcknowledgement).returns.toEqualTypeOf<() => void>();
    expectTypeOf<typeof ACKNOWLEDGED_MS>().toEqualTypeOf<number>();
  });
});
