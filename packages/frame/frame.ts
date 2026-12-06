/**
 * The sandbox frame's script (docs/plan.md D5–D6). A page loads the frame
 * document in an `<iframe sandbox="allow-scripts">`; this script is the
 * document's one inline script, allowed by its hash.
 *
 * - It runs only sandboxed: `self.origin` must be "null" (opaque), and there
 *   must be a parent.
 * - It says `listening` to its parent, takes one `connect` with a
 *   MessagePort, and from then on talks only on that port.
 * - It starts each of the package's workers from a blob: URL holding the
 *   bootstrap and the world (./bootstrap.ts, ./world.ts), and hands it the
 *   files the page sent.
 * - It relays strings between page and worker, and says what happened to
 *   each worker. Every message from the page is checked (./messages.ts).
 */
import { is } from "../protocol/schema.ts";
import { bootstrap } from "./bootstrap.ts";
import { connect, FRAME_PROTOCOL, type FromFrame, policyOf, toFrame } from "./messages.ts";
import { networkOf } from "../sandbox/network/policy.ts";
import { installWorld } from "./world.ts";

const WORKER_SOURCE = `(${bootstrap.toString()})(${installWorld.toString()});\n`;

interface Running {
  worker: Worker;
  ready: boolean;
  url: string;
}

export function serve(frame: Window): void {
  // Not sandboxed, or not in a page: run nothing.
  if (frame.origin !== "null" || frame.parent === frame) return;
  const parent = frame.parent;
  // What the frame's own document lets its programs reach: the world passes `fetch` on for these.
  const network = networkOf(policyOf(frame.document));
  const workers = new Map<string, Running>();
  let port: MessagePort | undefined;

  const tell = (message: FromFrame) => port?.postMessage(message);

  const stop = (id: string) => {
    const running = workers.get(id);
    if (!running) return;
    running.worker.terminate();
    URL.revokeObjectURL(running.url);
    workers.delete(id);
  };

  const start = (id: string, entry: string, module: boolean, files: Record<string, Blob>) => {
    stop(id);
    const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
    let worker: Worker;
    try {
      worker = new Worker(url, { type: module ? "module" : "classic", name: id });
    } catch (error) {
      URL.revokeObjectURL(url);
      tell({ type: "unavailable", worker: id, message: String(error) });
      return;
    }
    const running: Running = { worker, ready: false, url };
    workers.set(id, running);
    const control = new MessageChannel();
    control.port1.onmessage = (event: MessageEvent) => {
      if (workers.get(id) !== running) return;
      const said = event.data as { type?: unknown; message?: unknown; what?: unknown };
      if (said.type === "ready") {
        running.ready = true;
        tell({ type: "started", worker: id });
      } else if (said.type === "unavailable" && !running.ready) {
        tell({ type: "unavailable", worker: id, message: String(said.message) });
        stop(id);
      } else if (said.type === "failed" || said.type === "unavailable") {
        tell({ type: "failed", worker: id, message: String(said.message) });
      } else if (said.type === "refused") {
        tell({ type: "refused", worker: id, what: String(said.what) });
      }
    };
    worker.onmessage = (event: MessageEvent) => {
      if (workers.get(id) === running && typeof event.data === "string")
        tell({ type: "message", worker: id, message: event.data });
    };
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      if (workers.get(id) !== running) return;
      const message = event.message || "the worker failed";
      if (running.ready) tell({ type: "failed", worker: id, message });
      else {
        tell({ type: "unavailable", worker: id, message });
        stop(id);
      }
    };
    worker.postMessage({ type: "boot", files, entry, module, network, control: control.port2 }, [
      control.port2,
    ]);
  };

  const onPage = (event: MessageEvent) => {
    const data: unknown = event.data;
    if (!is(toFrame, data)) return;
    switch (data.type) {
      case "start":
        start(data.worker, data.entry, data.module, data.files);
        break;
      case "send":
        workers.get(data.worker)?.worker.postMessage(data.message);
        break;
      case "stop":
        stop(data.worker);
        break;
    }
  };

  frame.addEventListener("message", (event: MessageEvent) => {
    if (port || event.source !== parent) return;
    if (!is(connect, event.data) || event.ports.length !== 1) return;
    port = event.ports[0] as MessagePort;
    port.onmessage = onPage;
  });
  parent.postMessage(
    { type: "listening", protocol: FRAME_PROTOCOL, policy: policyOf(frame.document) },
    "*",
  );
}
