/**
 * The rich view of one output, in Solid, until the rich views are plain DOM too (docs/plan.md
 * D118: the base view of a playground draws text and ANSI items; an output with any other kind
 * of item, or the remote's consent question, hands its pane to this module, which loads only
 * then). It makes `PlaygroundOutput` in a container of its own and gives the container back,
 * which takes the base pane's place; the translator is the playground view's.
 */
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import type { RichOptions, RichPane } from "../view/pane.ts";
import { trackPlayground } from "./create-playground.ts";
import { delegate, MessagesContext } from "./messages.ts";
import { PlaygroundOutput } from "./PlaygroundOutput.tsx";

export function richPane(options: RichOptions): Promise<RichPane> {
  // Solid delegates events at the container it renders into, so the container stays in the page
  // around the pane (`display: contents`) and is the node that takes the base pane's place.
  const container = document.createElement("div");
  container.className = "pg-rich";
  const [translator, setTranslator] = createSignal({ t: options.translator });
  const dispose = render(
    () => (
      <MessagesContext value={delegate(() => translator().t)}>
        <PlaygroundOutput
          playground={trackPlayground(options.pg)}
          output={options.output}
          chrome={options.chrome}
          notice={options.notice}
          {...(options.role ? { role: options.role as "tabpanel" } : {})}
          {...(options.id ? { id: options.id } : {})}
          {...(options.labelledBy ? { labelledBy: options.labelledBy } : {})}
        />
      </MessagesContext>
    ),
    container,
  );
  if (!(container.firstElementChild instanceof HTMLElement)) {
    dispose();
    return Promise.reject(new Error("the rich pane drew nothing"));
  }
  return Promise.resolve({
    node: container,
    // The consent question focuses its button as it appears; the pane was not in the page yet.
    attached: () => container.querySelector<HTMLElement>(".pg-remote-send")?.focus(),
    setTranslator: (t) => setTranslator({ t }),
    destroy: dispose,
  });
}
