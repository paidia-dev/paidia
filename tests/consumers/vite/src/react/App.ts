// A React page that uses `paidia/react` as a site would: the server renders it,
// the client hydrates it. Plain `createElement`, so Node renders it without a compiler.
import {
  Playground,
  PlaygroundOutput,
  usePlaygroundState,
  useElementPlayground,
  type PaidiaPlaygroundElement,
} from "paidia/react";
import { createElement as h, useRef, useState } from "react";

const MESSAGES = { downloadSize: "[{name}, {size}]" };

export function App() {
  const [code, setCode] = useState('echo "react"');
  const [events, setEvents] = useState<string[]>([]);
  const ref = useRef<PaidiaPlaygroundElement>(null);
  const model = useElementPlayground(ref);
  const phase = usePlaygroundState(model, (s) => s.phase);
  const heard = (name: string) => () => setEvents((list) => [...list, name]);
  return h(
    "main",
    null,
    h("p", { id: "mirror" }, code),
    h("p", { id: "phase" }, phase ?? "none"),
    h(Playground, {
      ref,
      id: "lesson",
      language: "echo",
      base: "/paidia/",
      code,
      onCodeChange: (next: string) => {
        setCode(next);
        heard("code")();
      },
      onState: heard("state"),
      onItems: heard("items"),
      onDiagnostics: heard("diagnostics"),
      onLink: heard("link"),
      messages: MESSAGES,
      setup: "# setup <b>",
      examples: [{ id: "one", label: "One", code: 'echo "one"' }],
    }),
    h(PlaygroundOutput, { htmlFor: "lesson", output: "run", controls: true }),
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
      { type: "button", id: "mark", onClick: () => ref.current?.link([{ from: 0, to: 4 }]) },
      "Link",
    ),
    h(
      "ul",
      { id: "events" },
      events.map((name, i) => h("li", { key: i }, name)),
    ),
  );
}
