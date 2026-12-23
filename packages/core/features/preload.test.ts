/**
 * The `preload` feature (D175): which playgrounds of a page ask for a turn, by the site's default and
 * their own word, and what is asked of the kernel in it, by the device. The queue is
 * `preload.queue.test.ts`'s, what the kernel does `kernel/engine/early.test.ts`'s.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Preload } from "../../data/preload.ts";
import { configure } from "../../kernel/index.ts";
import type { Manifest } from "../../protocol/index.ts";
import { createPlayground } from "../facade.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const toy = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["outputs"], variants: [] }],
  outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

/** What the kernel was asked for: the playground, what, and whether it is in the page. */
const asked: [string, string, () => boolean][] = [];
/** A device with a mouse whose browser does not say its memory. */
const device = { deviceMemory: undefined as number | undefined, fine: true };
const made: { dispose(): void }[] = [];

class FakeElement {
  isConnected = true;
  getAttributeNames = () => [];
  getAttribute = () => null;
  // In the order they are made.
  compareDocumentPosition = () => 2;
}

/** A playground named `scope`, over an engine that writes down what it is asked for. */
function playground(scope: string, preload?: Preload, element?: FakeElement) {
  const engine = {
    state: { kind: "idle" as const },
    onState: () => () => {},
    download: { variant: 0, runtime: "wasm", bytes: 1 },
    downloadOf: () => ({ variant: 0, runtime: "wasm", bytes: 1 }),
    stuck: () => false,
    remoteWorkers: [],
    negotiated: { host: [], worker: [] },
    channel: { send: () => {}, subscribe: () => () => {} },
    onDownload: () => () => {},
    preload: async (stage: string, _roles: unknown, there: () => boolean) => {
      asked.push([scope, stage, there]);
      return { ready: false, again: new Promise(() => {}) };
    },
    close: () => {},
  };
  fakes.set(
    scope,
    fakeRegistry(async () => fakeLanguage({ manifest: toy, engine })),
  );
  const pg = createPlayground({
    language: "toy",
    code: "a",
    scope,
    ...(preload ? { preload } : {}),
    ...(element ? { element } : {}),
  });
  made.push(pg);
  return pg;
}
const turns = () => asked.map(([scope, stage]) => `${scope} ${stage}`);
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  asked.length = 0;
  Object.assign(device, { deviceMemory: undefined, fine: true });
  vi.stubGlobal("Element", FakeElement);
  vi.stubGlobal("navigator", device);
  vi.stubGlobal("matchMedia", (query: string) => {
    expect(query).toBe("(any-pointer: fine)");
    return { matches: device.fine };
  });
  vi.stubGlobal("Node", { DOCUMENT_POSITION_FOLLOWING: 4 });
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("requestIdleCallback", (then: () => void) => void setTimeout(then));
});
/** A page that has loaded and is shown: stubbed after the settings, which one copy of the framework takes there. */
const page = () =>
  vi.stubGlobal("document", {
    readyState: "complete",
    visibilityState: "visible",
    addEventListener: () => {},
  });
afterEach(() => {
  for (const pg of made.splice(0)) pg.dispose();
  vi.unstubAllGlobals();
  configure({ defaults: {} });
});

it("asks for what the site's default says, but not for a playground that says none, and follows a later word", async () => {
  configure({ defaults: { preload: "files" } });
  page();
  playground("default");
  const none = playground("none", "none");
  playground("engine", "engine");
  await vi.waitFor(() => expect(turns()).toEqual(["default files", "engine engine"]));
  await settled();
  none.update({ preload: "files" });
  await vi.waitFor(() => expect(turns().slice(2)).toEqual(["none files"]));
  none.update({ preload: "engine" });
  await vi.waitFor(() => expect(turns().slice(3)).toEqual(["none engine"]));
});

it.each([
  ["little memory", { deviceMemory: 4, fine: true }, "files"],
  ["enough memory, and a mouse", { deviceMemory: 8, fine: true }, "engine"],
  ["a touch screen alone, whatever its memory", { deviceMemory: 8, fine: false }, "files"],
  ["a mouse, and a browser that does not say", { fine: true }, "engine"],
  ["fingers alone, and a browser that does not say", { fine: false }, "files"],
])("starts an engine ahead by the device: %s", async (_name, given, stage) => {
  Object.assign(device, given);
  page();
  const pg = playground("a", "engine");
  await vi.waitFor(() => expect(turns()).toEqual([`a ${stage}`]));
  // The site's script knows what it asks for.
  await pg.preload("engine");
  expect(turns()[1]).toBe("a engine");
});

it("tells the kernel whether the playground is in the page, and has the others asked again when it leaves", async () => {
  page();
  const [here, gone] = [new FakeElement(), new FakeElement()];
  const leaving = playground("gone", "engine", gone);
  playground("here", "engine", here);
  await vi.waitFor(() => expect(turns()).toHaveLength(2));
  gone.isConnected = false;
  leaving.loadText("b");
  await vi.waitFor(() => expect(turns()).toHaveLength(3));
  await settled();
  expect(turns()).toEqual(["gone engine", "here engine", "here engine"]);
  expect(asked.map(([, , there]) => there())).toEqual([false, true, true]);
});
