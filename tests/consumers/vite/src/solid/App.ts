// A Solid page that uses `@paidia/solid` as a site would: the server renders it, the client
// hydrates it. Plain `createComponent` and `Dynamic`, so the page needs no Solid compiler plugin.
import {
  createElementPlayground,
  createPlaygroundState,
  Playground,
  PlaygroundOutput,
} from "@paidia/solid";
import { Dynamic } from "@solidjs/web";
import {
  createComponent,
  createEffect,
  createSignal,
  Show,
  type Accessor,
  type Component,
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
  const [language, setLanguage] = createSignal("echo");
  const [tests, setTests] = createSignal<string | undefined>();
  const [wrap, setWrap] = createSignal(false);
  const [open, setOpen] = createSignal(true);
  // `part` changes, the model does not: the accessor reads the part that the page asks for.
  const [part, setPart] = createSignal<"language" | "code">("language");
  const shown = createPlaygroundState(model, (s) => (part() === "code" ? s.code : s.language?.id));
  const heard = (name: string) => setEvents((list) => [...list, name]);
  return h(
    "main",
    null,
    h("p", { id: "mirror" }, code),
    createComponent(Engine, { engine }),
    h("p", { id: "part" }, () => shown() ?? "none"),
    createComponent(Show as Component<{ when: boolean; children: JSX.Element }>, {
      get when() {
        return open();
      },
      get children() {
        return createComponent(Playground, {
          ref,
          id: "lesson",
          get language() {
            return language();
          },
          get tests() {
            return tests();
          },
          get wrap() {
            return wrap();
          },
          base: "/paidia/",
          get value() {
            return code();
          },
          onInput: (value, detail) => {
            setCode(value);
            heard(`code:${detail.by}`);
          },
          onChange: () => heard("commit"),
          onState: () => heard("state"),
          onItems: () => heard("items"),
          onDiagnostics: () => heard("diagnostics"),
          onLink: () => heard("link"),
          onBind: ({ playground }) => heard(playground ? "bind" : "gone"),
          // HTML's own attributes and handlers reach the element.
          onClick: () => heard("click"),
          messages: MESSAGES,
          setup: "# setup <b>",
          examples: [{ id: "one", label: "One", code: 'echo "one"' }],
          runIcon: h("b", null, "R"),
        });
      },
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
    // What the page changes of a playground that is there: its language, a prop it takes away, the
    // part that a component reads, and whether the playground is on the page at all.
    h(
      "button",
      { type: "button", id: "language", onClick: () => setLanguage("degrade") },
      "Language",
    ),
    h("button", { type: "button", id: "wrap", onClick: () => setWrap(!wrap()) }, "Wrap"),
    h(
      "button",
      { type: "button", id: "tests", onClick: () => setTests(tests() ? undefined : "the tests") },
      "Tests",
    ),
    h(
      "button",
      { type: "button", id: "read-code", onClick: () => setPart("code") },
      "Read the code",
    ),
    h(
      "button",
      { type: "button", id: "toggle", onClick: () => setOpen((on) => !on) },
      "Open or close",
    ),
    h("ul", { id: "events" }, () => events().map((name) => h("li", null, name))),
  );
}
