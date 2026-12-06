// SPDX-License-Identifier: 0BSD
// A language package's worker written by hand, as one in another language
// would be: plain JSON-RPC over postMessage, no library. The "echo"
// language prints its document back; a line starting with "!" is an error.
// It is the conformance kit's test fixture (kit.test.ts).
var documents = {};
var started = fetch("data/greeting.txt").then(function (r) {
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
var OUTPUTS = [
  { id: "run", title: "Output", triggers: ["run"], takes: ["stdin", "argv"], options: [{ id: "mode", title: "Mode", values: [{ id: "as-is", title: "As is" }, { id: "upper", title: "Upper case" }] }], kinds: ["text/plain", "text/x-ansi"] },
  { id: "lines", title: "Lines", triggers: ["change"], kinds: ["application/vnd.playground.table+json", "application/vnd.playground.diagnostics+json"] },
  { id: "graph", title: "Graph", triggers: ["demand"], needs: "position", follow: "cursor", kinds: ["application/vnd.playground.graph+json"] },
  { id: "rich", title: "Rich", triggers: ["demand"], kinds: ["text/html", "application/vnd.echo.shout+json"] },
];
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
      result: {
        capabilities: { textDocumentSync: 1, hoverProvider: true, completionProvider: {}, signatureHelpProvider: {}, definitionProvider: true,semanticTokensProvider: { legend: { tokenTypes: ["type"], tokenModifiers: [] }, full: true }, inlayHintProvider: true, experimental: { playground: { version: 1, outputs: OUTPUTS, features: [] } } },
        serverInfo: { name: "echo" },
      },
    });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "textDocument/hover")
    return send({ jsonrpc: "2.0", id: m.id, result: { contents: "echo: " + documents[m.params.textDocument.uri].length + " characters" } });
  if (m.method === "textDocument/inlayHint") {
    // Each line's length, after it, on lines that mention keys (tests/access.spec.ts): a hint only the server gives.
    var hints = [];
    documents[m.params.textDocument.uri].split("\n").forEach(function (line, n) {
      if (line.indexOf("keys") >= 0) hints.push({ position: { line: n, character: line.length }, label: ": " + line.length, paddingLeft: true });
    });
    return send({ jsonrpc: "2.0", id: m.id, result: hints });
  }
  if (m.method === "textDocument/semanticTokens/full") {
    // Capitalised words are types: something only the server says.
    var data = [];
    var prevLine = 0;
    var prevStart = 0;
    documents[m.params.textDocument.uri].split("\n").forEach(function (line, n) {
      var re = /\b[A-Z][A-Za-z]*\b/g;
      var hit;
      while ((hit = re.exec(line))) {
        data.push(n - prevLine, n === prevLine ? hit.index - prevStart : hit.index, hit[0].length, 0, 0);
        prevLine = n;
        prevStart = hit.index;
      }
    });
    return send({ jsonrpc: "2.0", id: m.id, result: { data: data } });
  }
  if (m.method === "textDocument/completion")
    return send({ jsonrpc: "2.0", id: m.id, result: [{ label: "echo" }, { label: "shout" }, { label: "echo-back" }] });
  if (m.method === "textDocument/signatureHelp")
    return send({ jsonrpc: "2.0", id: m.id, result: { signatures: [{ label: "echo(text)", parameters: [{ label: "text" }] }], activeSignature: 0, activeParameter: 0 } });
  if (m.method === "textDocument/definition")
    // Every name is defined on the document's first line.
    return send({ jsonrpc: "2.0", id: m.id, result: { uri: m.params.textDocument.uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } } });
  if (m.method === "playground/produce") {
    var text = documents[m.params.textDocument.uri];
    if (m.params.output === "run") {
      // Input up front (docs/protocol.md §5.2): the mode is the reader's choice; stdin and argv follow the text.
      if (m.params.options && m.params.options.mode === "upper") text = text.toUpperCase();
      if (m.params.stdin !== undefined) text += m.params.stdin;
      if (m.params.argv !== undefined) text += m.params.argv.join(" ");
      return started.then(function (greeting) {
        send({ jsonrpc: "2.0", method: "playground/items", params: { request: m.id, items: [{ kind: "text/plain", data: greeting }] } });
        send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: text } }] } });
      });
    }
    if (m.params.output === "rich")
      return send({
        jsonrpc: "2.0",
        id: m.id,
        result: {
          status: "ok",
          items: [
            { kind: "text/html", data: "<p><b>bold</b> echo</p><script>window.ran = true</script>" },
            { kind: "application/vnd.echo.shout+json", data: { text: text.split("\n")[0] }, id: "shout", actions: [{ id: "apply", title: "First", args: 1 }, { id: "apply", title: "Second", args: 2 }] },
          ],
        },
      });
    if (m.params.output === "graph") {
      var lines = text.split("\n").filter(function (l) { return l !== ""; });
      var nodes = lines.map(function (l, i) { return { id: "n" + i, label: l }; });
      var edges = [];
      for (var i = 1; i < lines.length; i++) edges.push({ from: "n" + (i - 1), to: "n" + i });
      return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [{ kind: "application/vnd.playground.graph+json", data: { nodes: nodes, edges: edges, layout: "layered" } }] } });
    }
    // A line starting with "!" cannot be shown: an error with its reason, not a table (docs/protocol.md §5.2).
    var bang = text.split("\n").findIndex(function (l) { return l.charAt(0) === "!"; });
    if (bang >= 0)
      return send({ jsonrpc: "2.0", id: m.id, result: { status: "error", items: [{ kind: "application/vnd.playground.diagnostics+json", data: [{ range: { start: { line: bang, character: 0 }, end: { line: bang, character: 1 } }, severity: 1, message: "a bang" }] }] } });
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: { status: "ok", items: [{ kind: "application/vnd.playground.table+json", data: { columns: ["line"], rows: text.split("\n").map(function (l) { return [l]; }) } }] },
    });
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unknown " + m.method } });
});
