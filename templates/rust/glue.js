// SPDX-License-Identifier: 0BSD
/**
 * The worker's own part of server.js: start the WebAssembly module, then
 * hand it each message and post what it returns. Built after wasm-bindgen's
 * `lambda.js`, which defines `wasm_bindgen` (build.ts).
 * One classic script: Chromium starts no module worker from the frame's
 * `blob:` URL.
 */
const ready = wasm_bindgen({ module_or_path: fetch("lambda_bg.wasm") }).then(
  () => new wasm_bindgen.Worker(),
);
// The frame holds messages until this settles (protocol §3.1).
self.playground.starting(ready);
self.addEventListener("message", async (event) => {
  if (typeof event.data !== "string") return;
  const worker = await ready;
  for (const message of worker.handle(event.data)) self.postMessage(message);
});
