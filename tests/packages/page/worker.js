// A package whose document is a web page (docs/plan.md D13): its one output is the document, as
// `text/html`, or, after a first line `own`, as an item of its own kind, which its renderer draws.
// Written without this repo's libraries.
var documents = {};
function send(message) {
  postMessage(JSON.stringify(message));
}
var OWN = "application/vnd.page.own+json";
var OUTPUTS = [
  { id: "page", title: "Page", triggers: ["run"], kinds: ["text/html", OWN] },
];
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
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1, outputs: OUTPUTS } } },
        serverInfo: { name: "page" },
      },
    });
  if (m.method === "playground/produce") {
    var text = documents[m.params.textDocument.uri];
    var own = /^own\n([^]*)$/.exec(text);
    var item = own ? { kind: OWN, data: own[1] } : { kind: "text/html", data: text };
    return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [item] } });
  }
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unknown method" } });
});
