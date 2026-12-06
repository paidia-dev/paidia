/**
 * The kernel's registry, faked for the model's tests (docs/plan.md D111). A test mocks the
 * registry module so that `registry(base, scope)` gives the fake its rig registered under
 * that scope; `open()`, the connection and admission then run for real, over an engine the
 * test drives:
 *
 *   const fakes = vi.hoisted(() => new Map<string, unknown>());
 *   vi.mock("../kernel/registry.ts", () => ({ registry: (_b: unknown, s: string) => fakes.get(s) }));
 *
 * Not shipped (`tsconfig.npm.json` excludes it).
 */
import type { EngineState } from "../kernel/engine.ts";
import { type Grammar, needPatterns } from "../kernel/grammar.ts";
import type { Manifest } from "../protocol/index.ts";

/** What the connection reads of an engine before anything runs; a test's engine has the rest. */
export interface EngineLike {
  readonly state: EngineState;
  onState(handler: (state: EngineState) => void): () => void;
}

/** A package as the registry knows it, over `engine`. */
export function fakeLanguage(options: {
  manifest: Manifest;
  engine: EngineLike;
  allowRemote?: (hash?: string) => void;
  remoteAllowed?: (hash?: string) => boolean;
  provenance?: "site" | "foreign";
  grammarData?: unknown;
}): unknown {
  const agreed = new Set<string>();
  const shared = new Map<
    string,
    { value: unknown; close?: ((value: never) => void) | undefined }
  >();
  // What was kept for the engine goes with it, as in the registry.
  options.engine.onState((state) => {
    if (state.kind !== "idle") return;
    const kept = [...shared.values()];
    shared.clear();
    for (const { value, close } of kept) close?.(value as never);
  });
  const entry = {
    manifest: options.manifest,
    base: new URL("https://example.test/pg/toy/"),
    root: new URL("https://example.test/pg/index.json"),
    index: {},
    grammar: "toy",
    grammarData: (options.grammarData ?? {
      name: "toy",
      scopeName: "source.toy",
      patterns: [],
    }) as Grammar,
    engine: options.engine,
    provenance: options.provenance ?? "site",
    allowRemote: (hash?: string) => {
      agreed.add(hash ?? "");
      options.allowRemote?.(hash);
    },
    remoteAllowed:
      options.remoteAllowed ?? ((hash?: string) => agreed.has(hash ?? "") || agreed.has("")),
    shared: <T>(key: string, make: () => T, close?: (value: T) => void): T => {
      const kept = shared.get(key);
      if (kept) return kept.value as T;
      const value = make();
      shared.set(key, { value, close: close as ((value: never) => void) | undefined });
      return value;
    },
    unshare: (key: string, value: unknown) => {
      if (shared.get(key)?.value === value) shared.delete(key);
    },
  };
  // As the catalogue does for a site's package: the highlighter's module resolves its patterns (D121).
  if (entry.provenance === "site") void needPatterns(entry);
  return entry;
}

export interface FakeRegistry {
  language(name: string): Promise<unknown>;
  hold(id: string): () => void;
  holders(id: string): number;
  foreign(options?: { remote?: boolean }): FakeRegistry;
}

/** A registry whose `language` the test writes; `foreign` makes the registry of foreign code (D105). */
export function fakeRegistry(
  language: (name: string) => Promise<unknown>,
  foreign?: () => FakeRegistry,
): FakeRegistry {
  let held = 0;
  const registry: FakeRegistry = {
    language,
    hold: () => {
      held++;
      let holding = true;
      return () => {
        if (holding) held--;
        holding = false;
      };
    },
    holders: () => held,
    foreign: () => foreign?.() ?? registry,
  };
  return registry;
}
