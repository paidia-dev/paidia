/**
 * The session's controls (docs/plan.md D98, D130): Reset session, which forgets the environment
 * of the playground's session, and Run all again, shown once the environment ended, which
 * forgets it and runs the playgrounds that had run in it again, in the order they last ran. The
 * chip of a playground with `session` draws them; a toolbar or a `<paidia-control>` may name them,
 * and `command="--reset-session"` presses the first. They load when one is first named; the press
 * loads the `session` feature, which the playground has already.
 */
import type { Control } from "./control.ts";

const hidden = { label: "", hidden: true } as const;

export const resetSession: Control = {
  name: "reset-session",
  messages: ["sessionReset"],
  state: (s, t) => (s.session ? { label: t("sessionReset") } : hidden),
  async press(pg) {
    await (await pg.feature("session")).reset();
  },
};

export const rerunSession: Control = {
  name: "rerun-session",
  messages: ["sessionRerun"],
  // A run: the press is the reader's for this playground (D115); the others run as the site's.
  state: (s, t) => (s.session?.lost ? { label: t("sessionRerun"), act: "run" } : hidden),
  async press(pg, event) {
    await (await pg.feature("session")).reset({ rerun: true, by: event ?? "host" });
  },
};
