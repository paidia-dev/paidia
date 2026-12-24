// A Preact page that uses `@paidia/preact`: the server renders it, the client hydrates it.
import {
  controlView,
  type ControlViewProps,
  itemView,
  type ItemViewProps,
  type PaidiaOutputElement,
  type PaidiaPlaygroundElement,
  Playground,
  PlaygroundControl,
  PlaygroundOutput,
  PlaygroundTabs,
  type PlaygroundModel,
  useElementPlayground,
  usePlaygroundState,
} from "@paidia/preact";
import { elementPlayground, playgroundSignal } from "@paidia/preact/signals";
import type { SiteItemCtx } from "@paidia/core/element";
import { effect, type ReadonlySignal, signal } from "@preact/signals-core";
import { createContext, h } from "preact";
import { memo } from "preact/compat";
import { useCallback, useContext, useEffect, useMemo, useState } from "preact/hooks";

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

/** How many times each reader of one slice rendered: a page's own bookkeeping, read by the test. */
const renders = (globalThis as { __renders?: Record<string, number> }).__renders ?? {};
(globalThis as { __renders?: Record<string, number> }).__renders = renders;

/** What a callback ref with a cleanup was called with, in order: read by the test. */
const refs = (globalThis as { __refs?: string[] }).__refs ?? [];
(globalThis as { __refs?: string[] }).__refs = refs;

/** Reads one slice of the model, and nothing else: it renders when the engine's state changes. */
const Engine = memo(function Engine(props: { model: PlaygroundModel | undefined }) {
  const engine = usePlaygroundState(props.model, (s) => s.state.engine);
  renders["engine"] = (renders["engine"] ?? 0) + 1;
  return h("p", { id: "engine" }, engine ?? "none");
});

/**
 * The same slice through `@paidia/preact/signals`: a signal of the element, its model's signal,
 * the signal of the engine's state, and an effect that writes it into the page.
 */
function SignalEngine(props: { element: ReadonlySignal<PaidiaPlaygroundElement | null> }) {
  const engine = useMemo(
    () => playgroundSignal(elementPlayground(props.element), (s) => s.state.engine),
    [],
  );
  const [shown, setShown] = useState("none");
  useEffect(() => effect(() => setShown(engine.value ?? "none")), []);
  return h("p", { id: "signal-engine" }, shown);
}

/** The site's own context: the item view below reads it through the wrapper's portal. */
const Theme = createContext("none");

/** The echo package's own kind, drawn by a Preact component (`defineItemView` in `client.ts`). */
function Shout(props: ItemViewProps<{ text: string }, SiteItemCtx>) {
  const theme = useContext(Theme);
  return h(
    "p",
    { id: "shout" },
    `${theme}|${props.ctx.language}|${props.ctx.output}|${props.item.data.text}`,
  );
}

/** The view to register: `defineItemView({ kind, schema, view: shout })`. */
export const shout = itemView(Shout);

/** A site control's view: a button of the framework's, in the context the site gave. */
function RichButton({ control, context }: ControlViewProps) {
  const theme = useContext(Theme);
  return h(
    "button",
    {
      type: "button",
      className: "site-rich",
      onClick: (event: Event | { nativeEvent: Event }) =>
        void control.press("nativeEvent" in event ? event.nativeEvent : event),
    },
    `${theme}:${control.state(context.translator()).label}`,
  );
}

/** The view to register: `defineControl({ name, state, press, view: richView })`. */
export const richView = controlView(RichButton);

export function App() {
  const [code, setCode] = useState('echo "preact"');
  const [kept, setKept] = useState(true);
  // The fields the page asks for, which the test changes: a prop that is a flag with words.
  const [inputs, setInputs] = useState<boolean | string | undefined>(undefined);
  useEffect(() => void Object.assign(globalThis, { __inputs: setInputs }), []);
  // The wrapper hands the element to the page's callback ref, and the framework calls the
  // cleanup it returns when the element goes, in place of the ref with null.
  const tracked = useCallback((el: PaidiaOutputElement | null) => {
    refs.push(`ref ${el?.localName ?? "null"}`);
    return () => {
      refs.push("cleanup");
    };
  }, []);
  const [events, setEvents] = useState<string[]>([]);
  const [model, ref] = useElementPlayground();
  // The element itself too, for the signals: a callback ref that hands it on.
  const element = useMemo(() => signal<PaidiaPlaygroundElement | null>(null), []);
  const both = useCallback(
    (el: PaidiaPlaygroundElement | null) => {
      element.value = el;
      return ref(el);
    },
    [ref],
  );
  const heard = (name: string) => setEvents((list) => [...list, name]);
  return h(
    Theme.Provider,
    { value: "ocean" },
    h(
      "main",
      null,
      h("p", { id: "mirror" }, code),
      h(Engine, { model }),
      h(Playground, {
        ref: both,
        id: "lesson",
        language: "echo",
        base: "/paidia/",
        value: code,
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
        inputs,
        examples: [{ id: "one", label: "One", code: 'echo "one"' }],
        runIcon: h("b", null, "R"),
      }),
      h(PlaygroundOutput, { htmlFor: "lesson", output: "run", controls: true }),
      h(PlaygroundOutput, { htmlFor: "lesson", output: "rich" }),
      h(PlaygroundControl, { htmlFor: "lesson", name: "site.rich" }),
      h(PlaygroundOutput, { id: "given", items: GIVEN, provenance: "site" }),
      h(SignalEngine, { element }),
      kept ? h(PlaygroundOutput, { htmlFor: "lesson", output: "lines", ref: tracked }) : null,
      h("button", { type: "button", id: "drop", onClick: () => setKept(false) }, "Drop"),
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
        { type: "button", id: "run", onClick: () => void model?.run() },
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
      h(
        PlaygroundTabs,
        { id: "versions", label: "Version" },
        ["One", "Two"].map((label) =>
          h(Playground, {
            key: label,
            language: "echo",
            base: "/paidia/",
            label,
            defaultValue: `echo "${label.toLowerCase()}"`,
          }),
        ),
      ),
    ),
  );
}
