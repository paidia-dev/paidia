/**
 * The language of a playground's titles (docs/plan.md D205): the page's where the playground is, or
 * the one it was given, and what follows when either changes, or the site's own titles.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { configure } from "../../kernel/index.ts";
import type { Manifest } from "../../protocol/index.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import type { Model } from "../facade.ts";
import { createModel } from "./model.ts";
import type { PlaygroundOptions } from "./types.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

/** A node of the page with a `lang`, below another. */
class FakeElement {
  lang: string;
  readonly parentNode: FakeElement | null;
  constructor(lang: string, parentNode: FakeElement | null = null) {
    [this.lang, this.parentNode] = [lang, parentNode];
  }
  getAttribute = (name: string) => (name === "lang" ? this.lang : null);
  getAttributeNames = () => ["lang"];
  contains(other: FakeElement | null): boolean {
    return other !== null && (other === this || this.contains(other.parentNode));
  }
}
/** Who watches a node's `lang` now. */
const watching = new Set<{ nodes: Set<unknown>; tell: () => void }>();
/** The page changes the `lang` of `node`. */
const say = (node: FakeElement, lang: string) => {
  node.lang = lang;
  for (const { nodes, tell } of [...watching]) if (nodes.has(node)) tell();
};

let html: FakeElement;
beforeEach(() => {
  html = new FakeElement("en");
  vi.stubGlobal("document", { documentElement: html, addEventListener: () => {} });
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("Element", FakeElement);
  vi.stubGlobal(
    "MutationObserver",
    class {
      readonly entry: { nodes: Set<unknown>; tell: () => void };
      constructor(tell: () => void) {
        this.entry = { nodes: new Set(), tell };
        watching.add(this.entry);
      }
      observe = (node: unknown) => void this.entry.nodes.add(node);
      disconnect = () => void watching.delete(this.entry);
    },
  );
});

const models: Model[] = [];
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
  expect(watching.size).toBe(0);
  vi.unstubAllGlobals();
});

let made = 0;
/** A playground of a package that has its titles in three languages from the site, and what it shows. */
async function playground(options: Partial<PlaygroundOptions> = {}) {
  const id = `toy${++made}`;
  const said = (word: string) => ({
    outputs: { run: { title: word } },
    examples: { world: `${word}!` },
  });
  configure({ titles: { [id]: { de: said("Ausgabe"), fr: said("Sortie"), it: said("Uscita") } } });
  const manifest = {
    manifest: 1,
    id,
    name: "Toy",
    version: "1",
    aliases: [],
    extensions: [".toy"],
    grammar: { scopeName: "source.toy", path: "g.json" },
    workers: [{ id: "w", serves: ["outputs"], variants: [] }],
    outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
    examples: [{ name: "world", code: "w" }],
    license: "MIT",
  } as unknown as Manifest;
  const engine = {
    state: { kind: "idle" as const },
    download: { variant: 0, runtime: "wasm", bytes: 1 },
    downloadOf: () => ({ variant: 0, runtime: "wasm", bytes: 1 }),
    stuck: () => false,
    onState: () => () => {},
    release: () => {},
    close: () => {},
  };
  fakes.set(
    id,
    fakeRegistry(async () => fakeLanguage({ manifest, engine })),
  );
  const model = createModel({ language: id, scope: id, editor: "none", ...options });
  models.push(model);
  await model.ready;
  const now = () => {
    const { language } = model.snapshot;
    return [language?.outputs[0]?.title, ...(language?.examples ?? [])];
  };
  return { model, now, id };
}

it("is the page's from the first snapshot on, and follows a page that switches it", async () => {
  html.lang = "de-AT";
  const { model, now } = await playground();
  expect(now()).toEqual(["Ausgabe", "Ausgabe!"]);
  let told = 0;
  model.subscribe(() => void told++);
  say(html, "fr");
  await vi.waitFor(() => expect(now()).toEqual(["Sortie", "Sortie!"]));
  expect(told).toBe(1);
  say(html, "ja");
  await vi.waitFor(() => expect(now()).toEqual(["Output", "world"]));
});

it("is the page's at the element, then where the playground is shown, whatever is in between", async () => {
  const [section, view] = [new FakeElement("de", html), new FakeElement("fr", html)];
  const { model, now } = await playground({ element: section });
  expect(now()[0]).toBe("Ausgabe");
  // The view says of its own labels that they are English: the page's language counts.
  const host = new FakeElement("en", view) as unknown as HTMLElement;
  await model.attach(host, { defer: true, page: view as unknown as Node });
  await vi.waitFor(() => expect(now()[0]).toBe("Sortie"));
  model.detach();
  await model.attach(host, { defer: true });
  say(view, "it");
  await vi.waitFor(() => expect(now()[0]).toBe("Uscita"));
});

it("is the one it was given, wherever it is shown, until that is taken away", async () => {
  html.lang = "fr";
  const { model, now } = await playground({ locale: "de" });
  await model.attach(html as unknown as HTMLElement, { defer: true });
  expect(now()[0]).toBe("Ausgabe");
  model.update({ locale: "it" });
  await vi.waitFor(() => expect(now()[0]).toBe("Uscita"));
  model.update({ locale: undefined });
  await vi.waitFor(() => expect(now()[0]).toBe("Sortie"));
});

it("has the titles that the site gives late, and those of the last of two switches", async () => {
  html.lang = "de";
  const { now, id } = await playground();
  configure({ titles: { [id]: { de: { outputs: { run: { title: "Ergebnis" } } } } } });
  await vi.waitFor(() => expect(now()).toEqual(["Ergebnis", "Ausgabe!"]));
  say(html, "it");
  say(html, "fr");
  await vi.waitFor(() => expect(now()[0]).toBe("Sortie"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(now()[0]).toBe("Sortie");
});
