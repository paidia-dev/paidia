// A server that computes without yielding. Its first variant reads the interrupt word
// (docs/protocol.md §4.4) in its loop; its second has none. A run that ends says how many this
// worker had, so a worker that was started again is seen. Written without this repo's libraries.
var word = self.playground.interrupt;
var documents = {};
var runs = 0;
var OUTPUTS = [
  { id: "run", title: "Output", triggers: ["run"], timeoutMs: 3000, kinds: ["text/plain"] },
];

function send(message) {
  message.jsonrpc = "2.0";
  postMessage(JSON.stringify(message));
}
var item = function (text) {
  return { kind: "text/plain", data: text };
};

/** Computes for `ms`; whether it was interrupted before. */
function loop(ms) {
  var end = performance.now() + ms;
  while (performance.now() < end)
    if (word && Atomics.load(word, 0) === 2) {
      Atomics.store(word, 0, 0);
      return true;
    }
  return false;
}

addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  var uri = m.params && m.params.textDocument && m.params.textDocument.uri;
  if (m.method === "textDocument/didOpen") documents[uri] = m.params.textDocument.text;
  if (m.method === "textDocument/didChange") documents[uri] = m.params.contentChanges[0].text;
  // The word was written before this message: what it was for is over.
  if (m.method === "$/cancelRequest" && word) Atomics.store(word, 0, 0);
  if (m.id === undefined) return;
  if (m.method === "initialize")
    return send({
      id: m.id,
      result: {
        capabilities: {
          textDocumentSync: 1,
          experimental: {
            playground: { version: 1, outputs: OUTPUTS, features: word ? ["interrupt"] : [] },
          },
        },
        serverInfo: { name: "interrupt" },
      },
    });
  if (m.method === "shutdown") return send({ id: m.id, result: null });
  if (m.method !== "playground/produce")
    return send({ id: m.id, error: { code: -32601, message: m.method } });
  runs++;
  // `loop` never ends, `loop 400` after so many ms.
  var program = documents[uri].trim().split(" ");
  if (program[0] === "loop") {
    send({
      method: "playground/items",
      params: { request: m.id, items: [item("looping")] },
    });
    if (loop(Number(program[1] || Infinity)))
      return send({ id: m.id, error: { code: -32800, message: "interrupted" } });
  }
  send({ id: m.id, result: { status: "ok", items: [item("run " + runs)] } });
});
