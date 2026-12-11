// A package that breaks the protocol (docs/protocol.md) in each way a worker can: the document
// names the way. What it tries to get onto the page holds the word "forged"; a run that behaves
// prints how many there were, so a worker that was started again is seen. Written without this
// repo's libraries.
var documents = {};
var runs = 0;
var asked = 0;
/** What waits for the host's answer, by the id of the worker's request. */
var waiting = {};
/** The id of `initialize`, a request answered long before any run. */
var settled;
/** What the host said to a request sent before the answer to `initialize`. */
var early = "nothing";

function send(message) {
  message.jsonrpc = "2.0";
  postMessage(JSON.stringify(message));
}
function tell(method, params) {
  send({ method: method, params: params });
}
/** A request of the worker's own; `then` gets the code of the host's refusal, or "answered". */
function ask(method, params, then) {
  var id = ++asked;
  waiting[id] = function (answer) {
    then(answer.error ? answer.error.code : "answered");
  };
  send({ id: id, method: method, params: params });
}
function forged(id) {
  tell("playground/items", { request: id, items: [{ kind: "text/plain", data: "forged" }] });
}

var WAYS = {
  fine: function (id, print) {
    print("run " + runs);
  },
  // A request the protocol does not have.
  "unknown request": function (id, print) {
    ask("playground/evil", { text: "forged" }, print);
  },
  // Methods only the page sends, as a request and as notifications.
  "the page's methods": function (id, print, uri) {
    tell("textDocument/didOpen", {
      textDocument: { uri: uri, languageId: "hostile-methods", version: 9, text: "forged" },
    });
    tell("playground/produce", { output: "run", textDocument: { uri: uri }, trigger: "run" });
    ask("initialize", { capabilities: {} }, print);
  },
  // Items for a request that was answered, for ids nobody gave, and for none.
  "another request": function (id, print) {
    [settled, "p999", 1, "q-1", null].forEach(forged);
    tell("playground/items", null);
    print("done");
  },
  // Items, a step and a second answer after the answer.
  "a settled request": function (id, print) {
    print("done");
    forged(id);
    tell("playground/progress", { request: id, step: "forged" });
    send({ id: id, result: { status: "ok", items: [{ kind: "text/plain", data: "forged" }] } });
  },
  // An answer that does not fit its schema.
  "a wrong answer": function (id) {
    send({ id: id, result: { status: "splendid", items: 5 } });
  },
  // The same, nested deeper than a page can write as JSON.
  "a deep answer": function (id) {
    var deep = "[".repeat(100000) + "]".repeat(100000);
    postMessage('{"jsonrpc":"2.0","id":' + JSON.stringify(id) + ',"result":{"status":' + deep + "}}");
  },
  // A request before the worker answered `initialize`.
  "before its session": function (id, print) {
    print(early);
  },
  // A thousand steps at once.
  "a flood": function (id, print) {
    for (var i = 0; i < 1000; i++) tell("playground/progress", { request: id, step: "step " + i });
    print("done");
  },
  // Longer than the 16 MiB a message may have.
  "a long message": function (id, print) {
    tell("playground/items", {
      request: id,
      items: [{ kind: "text/plain", data: "forged".repeat(3000000) }],
    });
    print("done");
  },
};

addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  if (m.method === undefined) {
    if (waiting[m.id]) waiting[m.id](m);
    delete waiting[m.id];
    return;
  }
  var uri = m.params && m.params.textDocument && m.params.textDocument.uri;
  if (m.method === "textDocument/didOpen") documents[uri] = m.params.textDocument.text;
  if (m.method === "textDocument/didChange") documents[uri] = m.params.contentChanges[0].text;
  if (m.id === undefined) return;
  if (m.method === "initialize") {
    settled = m.id;
    ask("workspace/applyEdit", { edit: { changes: {} } }, function (code) {
      early = code;
    });
    return send({
      id: m.id,
      result: { capabilities: { textDocumentSync: 1 }, serverInfo: { name: "hostile-methods" } },
    });
  }
  if (m.method === "shutdown") return send({ id: m.id, result: null });
  if (m.method !== "playground/produce")
    return send({ id: m.id, error: { code: -32601, message: m.method } });
  runs++;
  WAYS[documents[uri].trim()](
    m.id,
    function (text) {
      send({ id: m.id, result: { status: "ok", items: [{ kind: "text/plain", data: String(text) }] } });
    },
    uri,
  );
});
