// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The toolbar of an output on its own (`<paidia-output controls>`, docs/plan.md D40, D106, D126):
 * its title, the indicator, and Run, Refresh and Stop for this output. While it runs the indicator
 * names the step in its tooltip, and after 5 s the time passed.
 */
import { outputActivity } from "../core/controls/index.ts";
import type { Playground } from "../core/facade.ts";
import type { Translator } from "../core/i18n.ts";
import { type DrawnControl, drawControl } from "./controls.ts";
import { type Entry, h, keyedList, setText } from "./dom.ts";
import { createIndicator } from "./indicator.ts";

export interface PaneToolbar {
  readonly node: HTMLElement;
  update(): void;
  destroy(): void;
}

const NAMES = ["run", "refresh", "stop"] as const;

export function createPaneToolbar(
  pg: Playground,
  output: string,
  translator: () => Translator,
): PaneToolbar {
  const title = h("span", { class: "pg-pane-title", part: "title" });
  const indicator = createIndicator();
  const node = h("div", { class: "pg-pane-toolbar", part: "toolbar" }, title, indicator.node);
  const drawn = new Map<string, DrawnControl>(
    NAMES.map((name) => [
      name,
      drawControl(name, { pg, translator, facts: () => ({ output }) }, { part: name }),
    ]),
  );
  const shown = keyedList<string>(
    node,
    null,
    (name) => name,
    (name): Entry<string> => ({ node: (drawn.get(name) as DrawnControl).node, update() {} }),
  );
  let clock: ReturnType<typeof setInterval> | undefined;
  function update(): void {
    setText(title, pg.outputs.find((o) => o.id === output)?.title ?? "");
    for (const control of drawn.values()) control.update();
    shown.set(NAMES.filter((name) => !(drawn.get(name) as DrawnControl).hidden));
    indicator.set(outputActivity(pg, output, Date.now(), translator()));
    const running = pg.output(output).status === "running";
    if (running && !clock) clock = setInterval(update, 1000);
    else if (!running && clock) {
      clearInterval(clock);
      clock = undefined;
    }
  }
  update();
  return {
    node,
    update,
    destroy() {
      if (clock) clearInterval(clock);
      indicator.destroy();
      shown.destroy();
      for (const control of drawn.values()) control.destroy();
    },
  };
}
