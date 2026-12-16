// A Preact page that uses `paidia/preact`: the server renders it, the client hydrates it.
import {
  itemView,
  type ItemViewProps,
  type PaidiaPlaygroundElement,
  Playground,
  PlaygroundOutput,
  type PlaygroundModel,
  useElementPlayground,
  usePlaygroundState,
} from "paidia/preact";
import type { SiteItemCtx } from "paidia/element";
import { createContext, h } from "preact";
import { memo } from "preact/compat";
import { useContext, useRef, useState } from "preact/hooks";

const MESSAGES = { downloadSize: "[{size}]" };

/** How many times each reader of one slice rendered: a page's own bookkeeping, read by the test. */
const renders = (globalThis as { __renders?: Record<string, number> }).__renders ?? {};
(globalThis as { __renders?: Record<string, number> }).__renders = renders;

/** Reads one slice of the model, and nothing else: it renders when the phase changes. */
const Phase = memo(function Phase(props: { model: PlaygroundModel | undefined }) {
  const phase = usePlaygroundState(props.model, (s) => s.phase);
  renders["phase"] = (renders["phase"] ?? 0) + 1;
  return h("p", { id: "phase" }, phase ?? "none");
});

/** The site's own context: the item view below reads it through the wrapper's portal. */
const Theme = createContext("none");

/** The echo package's own kind, drawn by a Preact component (`defineItemView` in `client.ts`). */
function Shout(props: ItemViewProps<{ text: string }, SiteItemCtx>) {
  const theme = useContext(Theme);
  return h("p", { id: "shout" }, `${theme}|${props.ctx.language}|${props.item.data.text}`);
}

/** The view to register: `defineItemView({ kind, schema, view: shout })`. */
export const shout = itemView(Shout);

export function App() {
  const [code, setCode] = useState('echo "preact"');
  const [events, setEvents] = useState<string[]>([]);
  const ref = useRef<PaidiaPlaygroundElement>(null);
  const model = useElementPlayground(ref);
  const heard = (name: string) => setEvents((list) => [...list, name]);
  return h(
    Theme.Provider,
    { value: "ocean" },
    h(
      "main",
      null,
      h("p", { id: "mirror" }, code),
      h(Phase, { model }),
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
      h(PlaygroundOutput, { htmlFor: "lesson", output: "rich" }),
      h(
        "button",
        {
          type: "button",
          id: "rich",
          // A press before the element has made its model would be lost: the button waits for it.
          disabled: !model,
          onClick: () => void model?.run("rich"),
        },
        "Rich",
      ),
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
    ),
  );
}
