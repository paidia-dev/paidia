// A package whose document is a web page (docs/plan.md D13): its one output is the document, as
// `text/html`, or, after a first line `own`, as an item of its own kind, which its renderer draws.
// A style sheet among the files beside it goes in where the page links it, as with the language `html`: a page that
// forgets the line is drawn without it. Written without this repo's libraries.
var documents = {};
var sheets = {};
function send(message) {
  postMessage(JSON.stringify(message));
}
var OWN = "application/vnd.page.own+json";
addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  if (m.method === "playground/documentContext") {
    sheets[m.params.textDocument.uri] = m.params.files.filter(function (f) { return /\.css$/.test(f.name); });
    return;
  }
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
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1 } } },
        serverInfo: { name: "page" },
      },
    });
  if (m.method === "playground/produce") {
    var text = m.params.textDocument.text ?? documents[m.params.textDocument.uri];
    var own = /^own\n([^]*)$/.exec(text);
    var files = sheets[m.params.textDocument.uri] || [];
    var styled = text.replace(/<link rel="stylesheet" href="([^"]*)">/g, function (link, name) {
      var file = files.find(function (f) { return f.name === name; });
      return file ? "<style>" + file.text + "</style>" : link;
    });
    var item = own ? { kind: OWN, data: own[1] } : { kind: "text/html", data: styled };
    return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [item] } });
  }
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unknown method" } });
});
