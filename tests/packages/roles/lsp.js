// The language server of a package with one worker per role (D113): hover says how long the
// document is, a line that starts with "!" is an error, and "." is completed with "dotted". It lists `shared/greeting.txt` too.
// A document that starts with "md:" is answered with the rest as Markdown, whatever it says
// (tests/markup.spec.ts).
var documents = {};
var greeting = fetch("shared/greeting.txt").then(function (r) {
  return r.text();
});
function send(message) {
  postMessage(JSON.stringify(message));
}
function diagnostics(uri) {
  var lines = documents[uri].split("\n");
  var out = [];
  for (var i = 0; i < lines.length; i++)
    if (lines[i].charAt(0) === "!")
      out.push({
        range: { start: { line: i, character: 0 }, end: { line: i, character: lines[i].length } },
        severity: 1,
        message: "a bang",
      });
  send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: out } });
}
addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  if (m.method === "textDocument/didOpen") {
    documents[m.params.textDocument.uri] = m.params.textDocument.text;
    diagnostics(m.params.textDocument.uri);
    return;
  }
  if (m.method === "textDocument/didChange") {
    documents[m.params.textDocument.uri] = m.params.contentChanges[0].text;
    diagnostics(m.params.textDocument.uri);
    return;
  }
  if (m.id === undefined) return;
  if (m.method === "initialize")
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: { capabilities: { textDocumentSync: 1, hoverProvider: true, completionProvider: { triggerCharacters: ["."] } }, serverInfo: { name: "roles-lsp" } },
    });
  if (m.method === "textDocument/completion") return send({ jsonrpc: "2.0", id: m.id, result: [{ label: "dotted" }] });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "textDocument/hover" && documents[m.params.textDocument.uri].indexOf("md:") === 0)
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: { contents: { kind: "markdown", value: documents[m.params.textDocument.uri].slice(3) } },
    });
  if (m.method === "textDocument/hover")
    return greeting.then(function (g) {
      send({ jsonrpc: "2.0", id: m.id, result: { contents: g + documents[m.params.textDocument.uri].length + " characters" } });
    });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
