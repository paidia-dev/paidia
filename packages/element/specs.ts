/**
 * What each element is, as data: its attributes, properties and methods and
 * how each behaves before the implementation chunk is there (docs/plan.md
 * D69). `shell.ts` makes the classes from these; `api.ts` documents them.
 */
import { codeOf, exampleTemplates, idleSnapshot, initialState, templateText } from "./early.ts";
import type { ShellSpec } from "./shell.ts";

const none = () => undefined;
const empty = () => [];

export const paidiaPlayground: ShellSpec = {
  tag: "paidia-playground",
  attributes: [
    "language",
    "base",
    "scope",
    "chrome",
    "tabs",
    "live",
    "toolbar",
    "readonly",
    "keymap",
    "start",
    "label",
    "disable",
    "share",
    "storage",
    "storage-key",
    "run-timeout",
    "precompute",
    "attach",
    "unstyled",
  ],
  reflected: [
    { name: "language", attribute: "language" },
    { name: "base", attribute: "base" },
    { name: "scope", attribute: "scope" },
    { name: "chrome", attribute: "chrome" },
    { name: "tabs", attribute: "tabs" },
    { name: "toolbar", attribute: "toolbar" },
    { name: "readOnly", attribute: "readonly", boolean: true },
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
  ],
  early: {
    code: codeOf,
    setup: (host) => templateText(host, "setup"),
    prelude: (host) => templateText(host, "prelude"),
    tests: (host) => templateText(host, "tests"),
    examples: exampleTemplates,
    live: (host) => host.getAttribute("live") ?? "shown",
    storage: (host) => host.getAttribute("storage") ?? "none",
    playground: none,
    messages: none,
    state: initialState,
    outputs: empty,
    diagnostics: empty,
    selection: none,
    marked: empty,
    linked: empty,
  },
  writable: ["code", "setup", "prelude", "tests", "examples", "live", "storage", "messages"],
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
  load: () => import("./playground.tsx").then((m) => m.create),
};

export const paidiaOutput: ShellSpec = {
  tag: "paidia-output",
  attributes: ["for", "output", "controls", "chrome", "unstyled"],
  reflected: [
    { name: "htmlFor", attribute: "for" },
    { name: "output", attribute: "output" },
    { name: "controls", attribute: "controls", boolean: true },
    { name: "chrome", attribute: "chrome" },
    { name: "unstyled", attribute: "unstyled", boolean: true },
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
  load: () => import("./output.tsx").then((m) => m.create),
};

export const paidiaItems: ShellSpec = {
  tag: "paidia-items",
  attributes: ["for", "output", "chrome", "readonly", "language", "base", "unstyled"],
  reflected: [
    { name: "htmlFor", attribute: "for" },
    { name: "output", attribute: "output" },
    { name: "chrome", attribute: "chrome" },
    { name: "readOnly", attribute: "readonly", boolean: true },
    { name: "language", attribute: "language" },
    { name: "base", attribute: "base" },
    { name: "unstyled", attribute: "unstyled", boolean: true },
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
  load: () => import("./items.tsx").then((m) => m.create),
};
