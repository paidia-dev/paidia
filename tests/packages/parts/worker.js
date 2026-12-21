// A package whose one run gives items of several sorts (docs/plan.md D174). Each line of its
// document is a word and a text: `out` and `err` print the text on a stream, `fig` draws a square of
// that colour, `bad` reports the text at its line, `fail` ends the run with that error, and `wait`
// keeps it going until it is stopped. The first line a run prints is how often `run` was produced,
// unless the document says `quiet`. `check` counts the document's words and `tree` its lines, and
// both fail with the same error. Written without this repo's libraries.
var documents = {};
var runs = 0;
/** The request of a run that waits to be stopped. */
var waiting;
function send(message) {
  postMessage(JSON.stringify(message));
}
var ANSI = "text/x-ansi";
var DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
var OUTPUTS = [
  { id: "check", title: "Verdict", triggers: ["run"], kinds: ["text/plain"] },
  { id: "run", title: "Output", triggers: ["run"], kinds: [ANSI, "image/svg+xml", DIAGNOSTICS] },
  { id: "tree", title: "Tree", triggers: ["demand"], kinds: ["text/plain"] },
  { id: "lines", title: "Lines", triggers: ["change"], kinds: ["text/plain"] },
];
function square(colour) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="' + colour + '"/></svg>';
}
function produce(output, text) {
  var lines = text.split("\n");
  if (output === "lines") return [{ kind: "text/plain", data: "lines: " + lines.length }];
  var fails = /^fail (.*)$/m.exec(text);
  if (fails) throw new Error(fails[1]);
  if (output === "tree") return [{ kind: "text/plain", data: "tree of " + lines.length }];
  if (output === "check") return [{ kind: "text/plain", data: "words: " + text.split(/\s+/).filter(Boolean).length }];
  runs++;
  var items = /^quiet/m.test(text) ? [] : [{ kind: ANSI, data: { stream: "stdout", text: "run " + runs + "\n" } }];
  lines.forEach(function (line, n) {
    var word = line.split(" ")[0];
    var rest = line.slice(word.length + 1);
    if (word === "out") items.push({ kind: ANSI, data: { stream: "stdout", text: rest + "\n" } });
    if (word === "err") items.push({ kind: ANSI, data: { stream: "stderr", text: rest + "\n" } });
    if (word === "fig") items.push({ kind: "image/svg+xml", data: square(rest) });
    if (word === "bad")
      items.push({ kind: DIAGNOSTICS, data: [{ range: { start: { line: n, character: 0 }, end: { line: n, character: line.length } }, severity: 1, message: rest }] });
  });
  return items;
}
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
  if (m.method === "$/cancelRequest" && m.params.id === waiting) {
    send({ jsonrpc: "2.0", id: waiting, error: { code: -32800, message: "cancelled" } });
    waiting = undefined;
    return;
  }
  if (m.id === undefined) return;
  if (m.method === "initialize")
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1, outputs: OUTPUTS } } },
        serverInfo: { name: "parts" },
      },
    });
  if (m.method === "playground/produce") {
    if (m.params.output === "run" && /^wait/m.test(documents[m.params.textDocument.uri])) {
      waiting = m.id;
      return;
    }
    try {
      var items = produce(m.params.output, documents[m.params.textDocument.uri]);
      return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: items } });
    } catch (error) {
      return send({ jsonrpc: "2.0", id: m.id, error: { code: -32803, message: error.message } });
    }
  }
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unknown method" } });
});
