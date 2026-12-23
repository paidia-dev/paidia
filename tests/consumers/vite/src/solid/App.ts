// A Solid page that uses `@paidia/solid` as a site would: the server renders it, the client
// hydrates it. Plain `createComponent` and `Dynamic`, so the page needs no Solid compiler plugin.
import {
  createElementPlayground,
  createPlaygroundState,
  Playground,
  PlaygroundOutput,
} from "@paidia/solid";
import { Dynamic } from "@solidjs/web";
import { createComponent, createEffect, createSignal, type Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";

const MESSAGES = { downloadSize: "[{size}]" };

/** An element, as JSX would make it. */
const h = (
  component: string,
  props: Record<string, unknown> | null,
  ...children: unknown[]
): JSX.Element =>
  createComponent(Dynamic, {
    component,
    ...props,
    children: children.length === 1 ? children[0] : children,
  } as never);

/** How many times each reader of one slice ran: a page's own bookkeeping, read by the test. */
const renders = (globalThis as { __renders?: Record<string, number> }).__renders ?? {};
(globalThis as { __renders?: Record<string, number> }).__renders = renders;

/** Reads one slice of the model, and nothing else: its effect runs when the engine's state changes. */
function Engine(props: { engine: Accessor<string | undefined> }): JSX.Element {
  createEffect(
    () => props.engine(),
    () => {
      renders["engine"] = (renders["engine"] ?? 0) + 1;
    },
  );
  return h("p", { id: "engine" }, () => props.engine() ?? "none");
}

export function App(): JSX.Element {
  const [code, setCode] = createSignal('echo "solid"');
  const [events, setEvents] = createSignal<string[]>([]);
  const [model, ref] = createElementPlayground();
  const engine = createPlaygroundState(model, (s) => s.state.engine);
  const heard = (name: string) => setEvents((list) => [...list, name]);
  return h(
    "main",
    null,
    h("p", { id: "mirror" }, code),
    createComponent(Engine, { engine }),
    createComponent(Playground, {
      ref,
      id: "lesson",
      language: "echo",
      base: "/paidia/",
      get value() {
        return code();
      },
      onChange: (value, detail) => {
        setCode(value);
        heard(`code:${detail.by}`);
      },
      onState: () => heard("state"),
      onItems: () => heard("items"),
      onDiagnostics: () => heard("diagnostics"),
      onLink: () => heard("link"),
      messages: MESSAGES,
      setup: "# setup <b>",
      examples: [{ id: "one", label: "One", code: 'echo "one"' }],
      runIcon: h("b", null, "R"),
    }),
    createComponent(PlaygroundOutput, { for: "lesson", output: "run", controls: true }),
    // A site's item view, written as Solid component, is on the page of ViewsApp (`/<name>-views/`), so that this page registers nothing (D124).
    h(
      "button",
      { type: "button", id: "set", onClick: () => setCode('echo "set by the page"') },
      "Set",
    ),
    h(
      "button",
      { type: "button", id: "run", onClick: () => void model()?.run() },
      "Run from the page",
    ),
    h(
      "button",
      {
        type: "button",
        id: "mark",
        onClick: () =>
          void model()
            ?.feature("marks")
            .then((m) => m.link([{ from: 0, to: 4 }])),
      },
      "Link",
    ),
    h("ul", { id: "events" }, () => events().map((name) => h("li", null, name))),
  );
}
