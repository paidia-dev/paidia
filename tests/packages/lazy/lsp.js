// The language server of a package with lazy files (D189): hover says what its own holds.
function send(message) {
  postMessage(JSON.stringify(message));
}
addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  if (m.id === undefined) return;
  if (m.method === "initialize")
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: { capabilities: { textDocumentSync: 1, hoverProvider: true }, serverInfo: { name: "lazy-lsp" } },
    });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "textDocument/hover")
    return fetch("data/theirs.txt").then(function (r) { return r.text(); }).then(function (t) {
      send({ jsonrpc: "2.0", id: m.id, result: { contents: t } });
    });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
