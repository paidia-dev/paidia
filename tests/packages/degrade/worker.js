// A package whose first variant needs JSPI (D94's degradation note): both variants run the
// same worker, which prints the document. Written without this repo's libraries.
var documents = {};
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
        serverInfo: { name: "degrade" },
      },
    });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "playground/produce")
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: { status: "ok", items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: documents[m.params.textDocument.uri] } }] },
    });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
