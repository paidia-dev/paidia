/**
 * What each element is, as data: its attributes, properties and methods and
 * how each behaves before the implementation chunk is there (docs/plan.md
 * D69), and the elements its implementation needs (D110). `shell.ts` makes the
 * classes from these; `api.ts` documents them.
 */
import {
  codeOf,
  exampleTemplates,
  idleSnapshot,
  initialState,
  noteParsed,
  templateText,
} from "./early.ts";
import type { ShellSpec } from "./shell.ts";

const none = () => undefined;
const empty = () => [];

/** The elements of the host's root that an attribute names, one id per word. */
const named =
  (attribute: string) =>
  (host: HTMLElement): Element[] => {
    const root = host.getRootNode();
    if (!(root instanceof Document || root instanceof ShadowRoot)) return [];
    return (host.getAttribute(attribute) ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .flatMap((id) => root.getElementById(id) ?? []);
  };

export const paidiaPlayground: ShellSpec = {
  tag: "paidia-playground",
  attributes: [
    "name",
    "language",
    "base",
    "scope",
    "remote",
    "chrome",
    "tabs",
    "live",
    "toolbar",
    "readonly",
    "editor",
    "keymap",
    "start",
    "label",
    "argv",
    "inputs",
    "disable",
    "share",
    "storage",
    "storage-key",
    "run-timeout",
    "precompute",
    "attach",
    "autorun",
    "markers",
    "bands",
    "diff",
    "depends-on",
    "unstyled",
    "load",
  ],
  reflected: [
    { name: "name", attribute: "name" },
    { name: "language", attribute: "language" },
    { name: "base", attribute: "base" },
    { name: "scope", attribute: "scope" },
    { name: "remote", attribute: "remote" },
    { name: "chrome", attribute: "chrome" },
    { name: "tabs", attribute: "tabs" },
    { name: "toolbar", attribute: "toolbar" },
    { name: "readOnly", attribute: "readonly", boolean: true },
    { name: "editor", attribute: "editor" },
    { name: "keymap", attribute: "keymap" },
    { name: "start", attribute: "start" },
    { name: "label", attribute: "label" },
    { name: "disable", attribute: "disable" },
    { name: "share", attribute: "share" },
    { name: "storageKey", attribute: "storage-key" },
    { name: "runTimeout", attribute: "run-timeout" },
    { name: "precompute", attribute: "precompute", boolean: true },
    { name: "unstyled", attribute: "unstyled", boolean: true },
    { name: "attach", attribute: "attach", boolean: true },
    { name: "autorun", attribute: "autorun", boolean: true },
    { name: "bands", attribute: "bands", boolean: true },
    { name: "diff", attribute: "diff", boolean: true },
    { name: "dependsOn", attribute: "depends-on" },
    { name: "load", attribute: "load" },
  ],
  early: {
    value: codeOf,
    defaultValue: codeOf,
    setup: (host) => templateText(host, "setup"),
    prelude: (host) => templateText(host, "prelude"),
    tests: (host) => templateText(host, "tests"),
    examples: exampleTemplates,
    live: (host) => host.getAttribute("live") ?? "shown",
    storage: (host) => host.getAttribute("storage") ?? "none",
    playground: none,
    messages: none,
    editorExtensions: none,
    state: initialState,
    outputs: empty,
    diagnostics: empty,
    selection: none,
    marked: empty,
    linked: empty,
    markers: (host) => host.getAttribute("markers") ?? "",
  },
  writable: [
    "value",
    "setup",
    "prelude",
    "tests",
    "examples",
    "live",
    "storage",
    "messages",
    "markers",
    "editorExtensions",
  ],
  lazy: ["ready"],
  waits: [
    "run",
    "act",
    "activate",
    "insertText",
    "hover",
    "inlayHints",
    "reset",
    "shareLink",
    "flush",
    "clearStored",
    "openKey",
    "packageExamples",
  ],
  queued: ["mark", "link", "seed", "stop", "cancel", "applyChanges", "focus"],
  answers: {
    output: (_host, [id]) => idleSnapshot(String(id)),
    isLive: () => false,
    isStale: () => false,
    tokens: empty,
    progressOf: () => ({}),
  },
  form: { value: codeOf },
  seen: noteParsed,
  load: () => import("./playground.ts").then((m) => m.create),
  // A cell's document holds the cells it builds on (D92).
  needs: named("depends-on"),
  // With `attach`, the element is hidden and the `<pre>` before it shows (D80).
  placeOf: (host) => (host.hasAttribute("attach") ? host.previousElementSibling : null) ?? host,
};

export const paidiaOutput: ShellSpec = {
  tag: "paidia-output",
  attributes: ["for", "output", "compare", "layout", "controls", "chrome", "unstyled", "load"],
  reflected: [
    { name: "htmlFor", attribute: "for" },
    { name: "output", attribute: "output" },
    { name: "compare", attribute: "compare" },
    { name: "layout", attribute: "layout" },
    { name: "controls", attribute: "controls", boolean: true },
    { name: "chrome", attribute: "chrome" },
    { name: "unstyled", attribute: "unstyled", boolean: true },
    { name: "load", attribute: "load" },
  ],
  early: {
    playground: none,
    messages: none,
    snapshot: (host) => idleSnapshot(host.getAttribute("output") ?? ""),
  },
  writable: ["playground", "messages"],
  waits: [],
  queued: [],
  answers: {},
  load: () => import("./output.ts").then((m) => m.create),
  needs: named("for"),
};

export const paidiaItems: ShellSpec = {
  tag: "paidia-items",
  attributes: ["for", "output", "chrome", "readonly", "language", "base", "unstyled", "load"],
  reflected: [
    { name: "htmlFor", attribute: "for" },
    { name: "output", attribute: "output" },
    { name: "chrome", attribute: "chrome" },
    { name: "readOnly", attribute: "readonly", boolean: true },
    { name: "language", attribute: "language" },
    { name: "base", attribute: "base" },
    { name: "unstyled", attribute: "unstyled", boolean: true },
    { name: "load", attribute: "load" },
  ],
  early: {
    playground: none,
    messages: none,
    snapshot: none,
    items: empty,
  },
  writable: ["playground", "snapshot", "items", "messages"],
  waits: [],
  queued: [],
  answers: {},
  load: () => import("./items.ts").then((m) => m.create),
  needs: named("for"),
};

export const paidiaControl: ShellSpec = {
  tag: "paidia-control",
  attributes: ["for", "name", "output", "unstyled", "load"],
  reflected: [
    { name: "htmlFor", attribute: "for" },
    { name: "name", attribute: "name" },
    { name: "output", attribute: "output" },
    { name: "unstyled", attribute: "unstyled", boolean: true },
    { name: "load", attribute: "load" },
  ],
  early: {
    playground: none,
    messages: none,
  },
  writable: ["playground", "messages"],
  waits: [],
  queued: [],
  answers: {},
  keepsPress: true,
  load: () => import("./control.ts").then((m) => m.create),
  needs: named("for"),
};
