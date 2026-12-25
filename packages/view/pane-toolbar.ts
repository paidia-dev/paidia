// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The toolbar of an output on its own (`<paidia-output controls>`, docs/plan.md D40, D106, D126), and
 * of one in a playground's tabs that its Run does not produce (D157): its title, the indicator, and
 * Run (Refresh, where it is computed on demand) and Stop for this output. While it runs the indicator
 * names the step in its tooltip, and after 5 s the time passed. A pane of an output's parts or of
 * several outputs has the same one toolbar for all it shows (D174).
 */
import { NO_ACTIVITY, onAcknowledgement, outputActivity } from "../core/controls/index.ts";
import type { PlaygroundModel } from "../core/facade.ts";
import type { Translator } from "../core/i18n.ts";
import { type DrawnControl, drawControl } from "./controls.ts";
import { type Entry, h, keyedList, setText } from "./dom.ts";
import { keepFocus } from "./focus.ts";
import { createIndicator } from "./indicator.ts";

export interface PaneToolbar {
  readonly node: HTMLElement;
  update(): void;
  destroy(): void;
}

const NAMES = ["run", "stop"] as const;

/** What a pane shows, as its toolbar needs it. */
export interface PaneSubject {
  /** As its `output` attribute says it: what the controls stand for. */
  readonly names: string;
  /** The outputs those names stand for. */
  readonly outputs: readonly string[];
  /** Its title; none where a tab says it. */
  title?(): string;
  /** The toolbar's part, where it is not the element's only one. */
  readonly part?: string;
}

export function createPaneToolbar(
  pg: PlaygroundModel,
  subject: PaneSubject,
  translator: () => Translator,
): PaneToolbar {
  const { names, outputs } = subject;
  const title = subject.title && h("span", { class: "pg-pane-title", part: "title" });
  const indicator = createIndicator();
  const node = h(
    "div",
    { class: "pg-pane-toolbar", part: subject.part ?? "toolbar" },
    title,
    indicator.node,
  );
  const drawn = new Map<string, DrawnControl>(
    NAMES.map((name) => [
      name,
      drawControl(name, { pg, translator, facts: () => ({ output: names }) }, { part: name }),
    ]),
  );
  const shown = keyedList<string>(
    node,
    null,
    (name) => name,
    (name): Entry<string> => ({ node: (drawn.get(name) as DrawnControl).node, update() {} }),
  );
  let clock: ReturnType<typeof setInterval> | undefined;
  const update = (): void => keepFocus(node, pg, redraw);
  function redraw(): void {
    if (title) setText(title, subject.title?.() ?? "");
    for (const control of drawn.values()) control.update();
    shown.set(NAMES.filter((name) => !(drawn.get(name) as DrawnControl).hidden));
    const does = outputs.map((id) => outputActivity(pg, id, Date.now(), translator()));
    indicator.set(
      does.find((a) => a.kind === "busy") ?? does.find((a) => a.kind === "failed") ?? NO_ACTIVITY,
    );
    const running = outputs.some((id) => pg.output(id).status === "running");
    if (running && !clock) clock = setInterval(update, 1000);
    else if (!running && clock) {
      clearInterval(clock);
      clock = undefined;
    }
  }
  // Which controls apply changes with the model, whose changes the pane tells, and once the names of
  // parts and groups can be read.
  const offSaid = onAcknowledgement(pg, update);
  update();
  return {
    node,
    update,
    destroy() {
      offSaid();
      if (clock) clearInterval(clock);
      indicator.destroy();
      shown.destroy();
      for (const control of drawn.values()) control.destroy();
    },
  };
}
