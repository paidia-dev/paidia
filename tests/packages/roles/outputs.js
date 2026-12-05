// The outputs worker of a package with one worker per role (D113): Run prints the document
// after the greeting in `shared/greeting.txt`, a file the language server lists too. It
// needs nothing from the other worker. Written without this repo's libraries.
var documents = {};
var greeting = fetch("shared/greeting.txt").then(function (r) {
  return r.text();
});
function send(message) {
  postMessage(JSON.stringify(message));
}
var OUTPUTS = [{ id: "run", title: "Output", triggers: ["run"], kinds: ["text/x-ansi"] }];
addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  if (m.method === "textDocument/didOpen") {
    documents[m.params.textDocument.uri] = m.params.textDocument.text;
    return;
  }
  if (m.method === "textDocument/didChange") {
    documents[m.params.textDocument.uri] = m.params.contentChanges[0].text;
    return;
  }
  if (m.id === undefined) return;
  if (m.method === "initialize")
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1, outputs: OUTPUTS, features: [] } } },
        serverInfo: { name: "roles-outputs" },
      },
    });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "playground/produce")
    return greeting.then(function (g) {
      send({
        jsonrpc: "2.0",
        id: m.id,
        result: { status: "ok", items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: g + documents[m.params.textDocument.uri] } }] },
      });
    });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
