// A server that computes without yielding. Its first variant reads the interrupt word
// (docs/protocol.md §4.4) in its loop; its second has none. A run that ends says how many this
// worker had, so a worker that was started again is seen. Written without this repo's libraries.
var word = self.playground.interrupt;
/** Whether it is the language server too, which computes the program in order to check it. */
var checks = false;
var documents = {};
var runs = 0;
/** The runs that wait for a line, by the id of the request for it. */
var waiting = {};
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

/** Says in the word which run it computes, 0 for none; an interrupt left there was for another. */
function computes(id) {
  if (!word) return;
  Atomics.store(word, 1, 0);
  Atomics.store(word, 0, 0);
  Atomics.store(word, 1, id);
}

function answer(id, reply) {
  computes(0);
  reply.id = id;
  send(reply);
}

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

/** Its problem is the word TODO; a text that begins with `endless` it does not come out of. */
function check(document) {
  if (!checks) return;
  var text = documents[document.uri];
  if (text.trim().split(" ")[0] === "endless") loop(Infinity);
  var at = text.indexOf("TODO");
  var range = { start: { line: 0, character: at }, end: { line: 0, character: at + 4 } };
  var found = at < 0 ? [] : [{ range: range, severity: 1, message: "unfinished" }];
  var params = { uri: document.uri, version: document.version, diagnostics: found };
  send({ method: "textDocument/publishDiagnostics", params: params });
}

addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  var uri = m.params && m.params.textDocument && m.params.textDocument.uri;
  if (m.method === "textDocument/didOpen") documents[uri] = m.params.textDocument.text;
  if (m.method === "textDocument/didChange") documents[uri] = m.params.contentChanges[0].text;
  if (/did(Open|Change)$/.test(m.method)) check(m.params.textDocument);
  if (m.method === "$/cancelRequest")
    for (var asked in waiting)
      if (waiting[asked] === m.params.id) {
        delete waiting[asked];
        answer(m.params.id, { error: { code: -32800, message: "cancelled" } });
      }
  if (m.id === undefined || m.method === undefined) return;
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
  // `loop` never ends, `loop 400` after so many ms, and says from when to when it ran; `print 50`
  // says a line so many times; `ask` waits for a line until it is stopped; `wait` never answers and
  // hears no Stop; `post <url>` posts there once, and says nothing for two seconds; `flood steps`,
  // `flood values`, `flood long` and `flood empty` post for ever what holds no item.
  var program = documents[uri].trim().split(" ");
  var print = function (text) {
    send({ method: "playground/items", params: { request: m.id, items: [item(text)] } });
  };
  if (program[0] === "ask") {
    waiting["ask " + m.id] = m.id;
    return send({ id: "ask " + m.id, method: "playground/input", params: { request: m.id } });
  }
  if (program[0] === "wait") return print("waiting");
  if (program[0] === "post") {
    fetch(program[1], { method: "POST", body: "a run" }).catch(function () {});
    return setTimeout(answer, 2000, m.id, { result: { status: "ok", items: [] } });
  }
  computes(m.id);
  // The shortest that is counted as the run's: more of them come in a second than of any other.
  var empty = JSON.stringify({ params: { request: m.id, items: [] } });
  if (program[0] === "flood")
    for (var step = "x".repeat(program[1] === "long" ? 1e6 : 100); ; )
      if (program[1] === "values") postMessage({ x: step });
      else if (program[1] === "empty") postMessage(empty);
      else send({ method: "playground/progress", params: { request: m.id, step: step } });
  var said = [item("run " + runs)];
  if (program[0] === "print") for (var i = 0; i < program[1]; i++) print("line " + i);
  if (program[0] === "loop") {
    var from = Date.now();
    print("looping");
    if (loop(Number(program[1] || Infinity)))
      return answer(m.id, { error: { code: -32800, message: "interrupted" } });
    said.push(item(from + " " + Date.now()));
  }
  answer(m.id, { result: { status: "ok", items: said } });
});
