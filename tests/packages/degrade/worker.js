// A package whose first variant needs JSPI and takes the reader's input (D94, D97); the fallback
// variant (fallback.js) does not. This worker is the first variant's: where the host named the
// feature `input`, it asks the reader for a line, over and over, with `playground/input`, until the
// end of input, and says what it heard; elsewhere it prints the document and its stdin, as the
// fallback does. The prompt is the document's first line; a second line `wait <ms>` makes it wait
// that long before it asks again. Written without this repo's libraries.
var documents = {};
var asked = {};
var next = 1;
var named = [];
function send(message) {
  postMessage(JSON.stringify(message));
}
var OUTPUTS = [{ id: "run", title: "Output", triggers: ["run"], takes: ["stdin"], kinds: ["text/x-ansi"] }];
// The host named `input`: ask it. Resolves with the line, or null at the end of input.
function ask(produce, prompt) {
  var id = "ask-" + next++;
  return new Promise(function (resolve, reject) {
    asked[id] = { resolve: resolve, reject: reject, produce: produce };
    send({ jsonrpc: "2.0", id: id, method: "playground/input", params: { request: produce, prompt: prompt } });
  });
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
  if (m.method === "$/cancelRequest") {
    // Stop: the run ends with RequestCancelled, and a line it waits for is given up.
    Object.keys(asked).forEach(function (id) {
      if (asked[id].produce === m.params.id) asked[id].reject(new Error("cancelled"));
    });
    return;
  }
  if (m.method === undefined && m.id !== undefined && asked[m.id]) {
    // The host's answer to a request for a line.
    var waiting = asked[m.id];
    delete asked[m.id];
    if (m.error) waiting.reject(new Error(m.error.code === -32800 ? "cancelled" : m.error.message));
    else waiting.resolve(m.result && typeof m.result.text === "string" ? m.result.text : null);
    return;
  }
  if (m.id === undefined) return;
  if (m.method === "initialize") {
    var host = m.params && m.params.capabilities && m.params.capabilities.experimental;
    named = (host && host.playground && host.playground.features) || [];
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1, outputs: OUTPUTS, features: [] } } },
        serverInfo: { name: "degrade" },
      },
    });
  }
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "playground/produce" && named.indexOf("input") < 0)
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: { status: "ok", items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: documents[m.params.textDocument.uri] + (m.params.stdin || "") } }] },
    });
  if (m.method === "playground/produce") {
    var lines = documents[m.params.textDocument.uri].split("\n");
    var prompt = lines[0];
    var wait = Number((/^wait (\d+)$/.exec(lines[1] || "") || [])[1] || 0);
    var heard = [];
    var finish = function (code) {
      if (code) return send({ jsonrpc: "2.0", id: m.id, error: { code: code, message: "cancelled" } });
      send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: heard.join("\n") } }] } });
    };
    var again = function () {
      ask(m.id, prompt).then(
        function (line) {
          if (line === null) {
            heard.push("end of input");
            return finish();
          }
          heard.push("heard: " + line);
          send({ jsonrpc: "2.0", method: "playground/items", params: { request: m.id, items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: "heard: " + line + "\n" } }] } });
          setTimeout(again, wait);
        },
        function () {
          finish(-32800);
        },
      );
    };
    return again();
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
