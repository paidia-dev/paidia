// A Solid page that uses `@paidia/solid` as a site would: the server renders it, the client
// hydrates it. Plain `createComponent` and `Dynamic`, so the page needs no Solid compiler plugin.
import {
  controlView,
  type ControlViewProps,
  createElementPlayground,
  itemView,
  type ItemViewProps,
  createPlaygroundState,
  Playground,
  PlaygroundControl,
  PlaygroundOutput,
  PlaygroundTabs,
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
const GIVEN = [{ kind: "text/plain", data: "given by the page" }];
/** What is no text goes to the element's property: marks as a list, and a store of the page's own. */
const MARKERS = [{ lines: [1, 1] as [number, number] }];
const STORE = {
  list: async () => ({ entries: [] }),
  load: async () => {
    (globalThis as { __loads?: number }).__loads = 1;
    return undefined;
  },
  save: async (key: string | undefined) => ({ key: key ?? "one", updated: "" }),
  delete: async () => {},
};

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

/** The site's own context: the item view below reads it through the wrapper's Portal. */
const Theme = createContext<string>("none");

/** The echo package's own kind, drawn by a Solid component (`defineItemView` in `client.ts`). */
function Shout(props: ItemViewProps<{ text: string }, SiteItemCtx>): JSX.Element {
  const theme = useContext(Theme);
  return h(
    "p",
    { id: "shout" },
    () => `${theme}|${props.ctx.language}|${props.ctx.output}|${props.item.data.text}`,
  );
}

/** The view to register: `defineItemView({ kind, schema, view: shout })`. */
export const shout = itemView(Shout);

/** The control's words now; `version` says the playground changed, so the state is read again. */
const label = (
  control: ControlViewProps["control"],
  context: ControlViewProps["context"],
  _version: number,
) => control.state(context.translator()).label;

/** A site control's view: a button of the framework's, in the context the site gave. */
function RichButton(props: ControlViewProps): JSX.Element {
  const theme = useContext(Theme);
  return h(
    "button",
    {
      type: "button",
      class: "site-rich",
      onClick: (event: Event) => void props.control.press(event),
    },
    () => `${theme}:${label(props.control, props.context, props.version)}`,
  );
}

/** The view to register: `defineControl({ name, state, press, view: richView })`. */
export const richView = controlView(RichButton);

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
      onInput: (value, detail) => {
        setCode(value);
        heard(`code:${detail.by}`);
      },
      onState: () => heard("state"),
      onItems: () => heard("items"),
      onDiagnostics: () => heard("diagnostics"),
      onLink: () => heard("link"),
      messages: MESSAGES,
      // A list of words is an attribute, in the server's HTML too.
      toolbar: ["run", "examples"],
      disable: ["rename", "references"],
      markers: MARKERS,
      storage: STORE,
      storageKey: "lesson",
      setup: "# setup <b>",
      // The standard input of each run, a prop as `setup` is.
      stdin: "|piped",
      examples: [{ id: "one", label: "One", code: 'echo "one"' }],
      runIcon: h("b", null, "R"),
    }),
    createComponent(PlaygroundOutput, { for: "lesson", output: "run", controls: true }),
    createComponent(PlaygroundOutput, { for: "lesson", output: "rich" }),
    createComponent(PlaygroundControl, { for: "lesson", name: "site.rich" }),
    createComponent(PlaygroundOutput, { id: "given", items: GIVEN, provenance: "site" }),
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
    createComponent(PlaygroundTabs, {
      id: "versions",
      label: "Version",
      get children() {
        return ["One", "Two"].map((label) =>
          createComponent(Playground, {
            language: "echo",
            base: "/paidia/",
            label,
            defaultValue: `echo "${label.toLowerCase()}"`,
          }),
        ) as unknown as JSX.Element;
      },
    }),
  );
}
