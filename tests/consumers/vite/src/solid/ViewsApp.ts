// A Solid page that uses `@paidia/solid` as a site would: the server renders it, the client
// hydrates it. Plain `createComponent` and `Dynamic`, so the page needs no Solid compiler plugin.
import {
  createElementPlayground,
  itemView,
  type ItemViewProps,
  createPlaygroundState,
  Playground,
  PlaygroundOutput,
} from "@paidia/solid";
import type { SiteItemCtx } from "@paidia/core/element";
import { Dynamic } from "@solidjs/web";
import {
  createComponent,
  createContext,
  createEffect,
  createSignal,
  useContext,
  type Accessor,
} from "solid-js";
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

/** Reads one slice of the model, and nothing else: its effect runs when the phase changes. */
function Phase(props: { phase: Accessor<string | undefined> }): JSX.Element {
  createEffect(
    () => props.phase(),
    () => {
      renders["phase"] = (renders["phase"] ?? 0) + 1;
    },
  );
  return h("p", { id: "phase" }, () => props.phase() ?? "none");
}

/** The site's own context: the item view below reads it through the wrapper's Portal. */
const Theme = createContext<string>("none");

/** The echo package's own kind, drawn by a Solid component (`defineItemView` in `client.ts`). */
function Shout(props: ItemViewProps<{ text: string }, SiteItemCtx>): JSX.Element {
  const theme = useContext(Theme);
  return h("p", { id: "shout" }, () => `${theme}|${props.ctx.language}|${props.item.data.text}`);
}

/** The view to register: `defineItemView({ kind, schema, view: shout })`. */
export const shout = itemView(Shout);

export function App(): JSX.Element {
  return createComponent(Theme, {
    value: "ocean",
    get children() {
      return createComponent(Page, {});
    },
  });
}

function Page(): JSX.Element {
  const [code, setCode] = createSignal('echo "solid"');
  const [events, setEvents] = createSignal<string[]>([]);
  const [model, ref] = createElementPlayground();
  const phase = createPlaygroundState(model, (s) => s.phase);
  const heard = (name: string) => setEvents((list) => [...list, name]);
  return h(
    "main",
    null,
    h("p", { id: "mirror" }, code),
    createComponent(Phase, { phase }),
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
    createComponent(PlaygroundOutput, { htmlFor: "lesson", output: "run", controls: true }),
    createComponent(PlaygroundOutput, { htmlFor: "lesson", output: "rich" }),
    createComponent(Dynamic, {
      component: "button",
      type: "button",
      id: "rich",
      // A press before the element has made its model would be lost: the button waits for it.
      get disabled() {
        return !model();
      },
      onClick: () => void model()?.run("rich"),
      children: "Rich",
    }),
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
