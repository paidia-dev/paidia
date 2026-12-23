// A Preact page that uses `@paidia/preact`: the server renders it, the client hydrates it.
import {
  type PaidiaPlaygroundElement,
  Playground,
  PlaygroundOutput,
  type PlaygroundModel,
  useElementPlayground,
  usePlaygroundState,
} from "@paidia/preact";
import { h } from "preact";
import { memo } from "preact/compat";
import { useRef, useState } from "preact/hooks";

const MESSAGES = { downloadSize: "[{size}]" };

/** How many times each reader of one slice rendered: a page's own bookkeeping, read by the test. */
const renders = (globalThis as { __renders?: Record<string, number> }).__renders ?? {};
(globalThis as { __renders?: Record<string, number> }).__renders = renders;

/** Reads one slice of the model, and nothing else: it renders when the engine's state changes. */
const Engine = memo(function Engine(props: { model: PlaygroundModel | undefined }) {
  const engine = usePlaygroundState(props.model, (s) => s.state.engine);
  renders["engine"] = (renders["engine"] ?? 0) + 1;
  return h("p", { id: "engine" }, engine ?? "none");
});

export function App() {
  const [code, setCode] = useState('echo "preact"');
  const [events, setEvents] = useState<string[]>([]);
  const ref = useRef<PaidiaPlaygroundElement>(null);
  const model = useElementPlayground(ref);
  const heard = (name: string) => setEvents((list) => [...list, name]);
  return h(
    "main",
    null,
    h("p", { id: "mirror" }, code),
    h(Engine, { model }),
    h(Playground, {
      ref,
      id: "lesson",
      language: "echo",
      base: "/paidia/",
      value: code,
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
    h(PlaygroundOutput, { htmlFor: "lesson", output: "run", controls: true }),
    // A site's item view, written as Preact component, is on the page of ViewsApp (`/<name>-views/`), so that this page registers nothing (D124).
    h(
      "button",
      { type: "button", id: "set", onClick: () => setCode('echo "set by the page"') },
      "Set",
    ),
    h(
      "button",
      { type: "button", id: "run", onClick: () => void ref.current?.run() },
      "Run from the page",
    ),
    h(
      "button",
      {
        type: "button",
        id: "mark",
        onClick: () => void model?.feature("marks").then((m) => m.link([{ from: 0, to: 4 }])),
      },
      "Link",
    ),
    h(
      "ul",
      { id: "events" },
      events.map((name, i) => h("li", { key: i }, name)),
    ),
  );
}
