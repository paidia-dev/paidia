import { expect, it } from "vitest";
import { REMOTE_PROTOCOL } from "../protocol/index.ts";
import { startRemoteWorker } from "./remote-host.ts";

/** A socket the test speaks for: it opens at once and says what the test gives it. */
class FakeSocket extends EventTarget {
  static last: FakeSocket | undefined;
  binaryType = "blob";
  readyState = 1;
  readonly CLOSED = 3;
  constructor() {
    super();
    FakeSocket.last = this;
    queueMicrotask(() => this.dispatchEvent(new Event("open")));
  }
  send(): void {}
  close(): void {}
  say(frame: unknown): void {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) }));
  }
}

it("takes the remote's welcome by its own keys, whatever Object.prototype holds", async () => {
  const worker = startRemoteWorker(
    { url: "wss://remote.test/", WebSocket: FakeSocket as unknown as typeof WebSocket },
    { package: "toy", build: "a".repeat(64), worker: "w" },
  );
  await new Promise((r) => setTimeout(r, 0));
  const welcome = {
    paidia: REMOTE_PROTOCOL,
    session: "s",
    resumed: false,
    received: 0,
    limits: { up: 1000, down: 4000, idleMs: 600000, sessionMs: 1800000, resumeMs: 0 },
    features: [],
  };
  Object.assign(Object.prototype, { queued: 1 });
  try {
    FakeSocket.last?.say(welcome);
  } finally {
    Reflect.deleteProperty(Object.prototype, "queued");
  }
  const hung = new Promise((r) => setTimeout(() => r("hung"), 200));
  expect(await Promise.race([worker.ready.then(() => "welcomed"), hung])).toBe("welcomed");
  expect(worker.queued).toEqual([]);
});
