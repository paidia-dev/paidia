/**
 * The page's queue of playgrounds to make ready (D175): when a turn begins, whose it is, and which
 * turns are taken again. What a turn does is the kernel's (`kernel/engine/ahead.test.ts`).
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Prepared } from "../../kernel/index.ts";
import type { Waiting } from "./preload.queue.ts";

/** The page: its load, its idle moments and its visibility are the test's to give. */
const page = {
  document: { readyState: "loading", visibilityState: "visible", addEventListener: vi.fn() },
  load: () => {},
  idle: [] as (() => void)[],
};
let queue: typeof import("./preload.queue.ts");

beforeEach(async () => {
  page.document.readyState = "loading";
  page.document.visibilityState = "visible";
  page.document.addEventListener.mockReset();
  page.idle.length = 0;
  vi.stubGlobal("document", page.document);
  vi.stubGlobal("Node", { DOCUMENT_POSITION_FOLLOWING: 4 });
  vi.stubGlobal("addEventListener", (_type: string, then: () => void) => {
    page.load = then;
  });
  vi.stubGlobal("requestIdleCallback", (then: () => void) => page.idle.push(then));
  // The queue is the page's: each test has a page of its own.
  vi.resetModules();
  queue = await import("./preload.queue.ts");
});
afterEach(() => vi.unstubAllGlobals());

const settled = () => new Promise((resolve) => setTimeout(resolve));
const idle = async () => {
  await settled();
  for (const then of page.idle.splice(0)) then();
  await settled();
};

/** An element at `place` in the document. */
const at = (place: number) =>
  ({
    place,
    compareDocumentPosition: (other: { place: number }) => (other.place > place ? 4 : 2),
  }) as unknown as Element;

const turns: string[] = [];
afterEach(() => {
  turns.length = 0;
});
const one = (
  name: string,
  element: Element | undefined,
  result = async (): Promise<Prepared> => ({ ready: true }),
): Waiting => ({
  element,
  turn: () => {
    turns.push(name);
    return result();
  },
});

it("waits for the page to load and the browser to be idle, then goes one at a time in document order", async () => {
  let finish = (_: Prepared) => {};
  queue.enlist(one("no element", undefined));
  queue.enlist(one("second", at(2)));
  queue.enlist(one("first", at(1), () => new Promise((resolve) => (finish = resolve))));
  const withdraw = queue.enlist(one("removed", at(0)));
  withdraw();
  await idle();
  expect(turns).toEqual([]);
  page.load();
  await settled();
  expect(turns).toEqual([]);
  page.document.readyState = "complete";
  await idle();
  expect(turns).toEqual(["first"]);
  await idle();
  expect(turns).toEqual(["first"]);
  finish({ ready: true });
  await idle();
  await idle();
  expect(turns).toEqual(["first", "second", "no element"]);
});

it("gives no turn in a hidden document, and goes on when it is shown", async () => {
  page.document.readyState = "complete";
  page.document.visibilityState = "hidden";
  queue.enlist(one("a", at(1)));
  await idle();
  expect(turns).toEqual([]);
  page.document.visibilityState = "visible";
  const [[type, shown]] = page.document.addEventListener.mock.calls as [[string, () => void]];
  expect(type).toBe("visibilitychange");
  shown();
  await idle();
  expect(turns).toEqual(["a"]);
});

it("takes a turn again when the kernel says that it may bring more, or a playground left, and no other", async () => {
  page.document.readyState = "complete";
  let free = () => {};
  const refused = async (): Promise<Prepared> => ({
    ready: false,
    again: new Promise((resolve) => (free = resolve)),
  });
  queue.enlist(one("whole", at(1)));
  queue.enlist(one("no room", at(2), refused));
  queue.enlist(one("no file", at(3), async () => ({ ready: false })));
  for (let i = 0; i < 4; i++) await idle();
  expect(turns).toEqual(["whole", "no room", "no file"]);
  turns.length = 0;
  free();
  await idle();
  await idle();
  expect(turns).toEqual(["no room"]);
  queue.left();
  await idle();
  expect(turns).toEqual(["no room", "no room"]);
});

it("gives a playground that was taken away in its turn no other", async () => {
  page.document.readyState = "complete";
  let free = () => {};
  const withdraw = queue.enlist(
    one("gone", at(1), async () => ({
      ready: true,
      again: new Promise((resolve) => (free = resolve)),
    })),
  );
  await idle();
  withdraw();
  free();
  await idle();
  expect(turns).toEqual(["gone"]);
});
