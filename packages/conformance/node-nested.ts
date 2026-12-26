/**
 * A worker that a package's worker starts, in a Node.js worker thread (./node-platform.ts starts it):
 * a classic one, with nothing of the package's world, as in a browser.
 */
import { parentPort, workerData } from "node:worker_threads";
import {
  type Envelope,
  envelope,
  installPlatform,
  messageEvent,
  type Nested,
  type Told,
  wordsOf,
} from "./node-platform.ts";

const port = parentPort;
if (!port) throw new Error("node-nested.ts runs as a worker thread");
const { url, text, ...shared } = workerData as Nested;
const say = (told: Told, transfer: Parameters<typeof port.postMessage>[1] = []) =>
  port.postMessage(told, transfer);

const { run, tell, uncaught } = installPlatform({
  ...shared,
  post: (message, transfer) =>
    say({ type: "message", ...envelope(message, transfer) }, [...transfer]),
  close: () => say({ type: "closed" }),
  refused: (what) => say({ type: "refused", what }),
  failed(type, error) {
    const words = wordsOf(error);
    const message = `Uncaught ${words.message}`;
    const stack = words.stack ?? message;
    if (type === "error") say({ type: "failed", message, stack });
    // Only the console hears of a rejection, as in a browser.
    else console.error(`Uncaught (in promise) ${stack}`);
  },
});

try {
  run(text, url);
} catch (error) {
  uncaught(error);
}
// What came meanwhile waits on the port. By `addEventListener`, whose listener gets each message in its turn
// (`takeTurns`, ./node-platform.ts).
(port as unknown as EventTarget).addEventListener("message", (event) =>
  tell(messageEvent((event as MessageEvent<Envelope>).data)),
);
