// A prover in miniature (D95): its document is sentences, each ending with a full stop, and it
// checks them in steps. `playground/step` moves the checked text a sentence on or back, or to the
// last sentence before a place; `playground/checking` says which part it is still checking, then
// that nothing is left (a document with the word `flood` says it 200 times in a row first; one
// with the word `slow` answers a step after 300 ms; one with `hold` says nothing is left after
// 800 ms; one with `stale` then says it checks the first sentence of the version before). The output `goals` (Run runs it too, so foreign text has a Run) shows a goal for the
// checked text: a hypothesis `X : nat` for each sentence `intro X.`, its type tagged, the
// lines last in view, and the place it was asked at (it follows the cursor; its word `line` is a
// tag with a detail of its own, except on line 1). `playground/inspect` gives the detail of a type's tag, with a link and a
// picture a host must not let through for foreign code. Written without this repo's libraries.
var documents = {};
var checked = {};
var view = {};
var named = [];
function send(message) {
  postMessage(JSON.stringify(message));
}
var OUTPUTS = [{ id: "goals", title: "Goals", triggers: ["run", "demand"], needs: "position", follow: "cursor", kinds: ["application/vnd.playground.goals+json", "text/plain"] }];
function offsetOf(text, position) {
  var lines = text.split("\n");
  var offset = 0;
  for (var i = 0; i < position.line && i < lines.length; i++) offset += lines[i].length + 1;
  return Math.min(text.length, offset + position.character);
}
function positionOf(text, offset) {
  var before = text.slice(0, offset).split("\n");
  return { line: before.length - 1, character: before[before.length - 1].length };
}
// Where each sentence ends: just past its full stop.
function ends(text) {
  var found = [];
  for (var i = 0; i < text.length; i++) if (text[i] === ".") found.push(i + 1);
  return found;
}
function step(text, from, to) {
  var all = ends(text);
  if (to === "next") {
    for (var i = 0; i < all.length; i++) if (all[i] > from) return all[i];
    return from;
  }
  var limit = to === "previous" ? from - 1 : offsetOf(text, to);
  var at = 0;
  for (var j = 0; j < all.length; j++) if (all[j] <= limit) at = all[j];
  return at;
}
function checking(uri, ranges) {
  if (named.indexOf("checking") < 0) return;
  send({ jsonrpc: "2.0", method: "playground/checking", params: { textDocument: { uri: uri, version: documents[uri].version }, ranges: ranges } });
}
function range(text, from, to) {
  return { start: positionOf(text, from), end: positionOf(text, to) };
}
// The sentences `intro X.` before the checked end, with where each stands.
function intros(uri) {
  var text = documents[uri].text;
  var found = [];
  var re = /intro (\w+)\./g;
  var m;
  while ((m = re.exec(text)) && m.index + m[0].length <= (checked[uri] || 0))
    found.push({ name: m[1], from: m.index, to: m.index + m[0].length });
  return found;
}
addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  if (m.method === "textDocument/didOpen") {
    documents[m.params.textDocument.uri] = { text: m.params.textDocument.text, version: m.params.textDocument.version };
    return;
  }
  if (m.method === "textDocument/didChange") {
    var uri = m.params.textDocument.uri;
    documents[uri] = { text: m.params.contentChanges[0].text, version: m.params.textDocument.version };
    checked[uri] = Math.min(checked[uri] || 0, documents[uri].text.length);
    return;
  }
  if (m.method === "playground/viewRange") {
    view[m.params.textDocument.uri] = m.params.range;
    return;
  }
  if (m.id === undefined || m.method === undefined) return;
  if (m.method === "initialize") {
    var host = m.params && m.params.capabilities && m.params.capabilities.experimental;
    named = (host && host.playground && host.playground.features) || [];
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1, outputs: OUTPUTS, features: ["inspect", "steps", "viewRange"] } } },
        serverInfo: { name: "steps" },
      },
    });
  }
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  var doc = documents[m.params && m.params.textDocument && m.params.textDocument.uri];
  if (!doc) return send({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "no such document" } });
  var uri = m.params.textDocument.uri;
  var text = doc.text;
  if (m.method === "playground/step") {
    var from = m.params.from ? offsetOf(text, m.params.from) : 0;
    var to = step(text, from, m.params.to);
    checked[uri] = to;
    if (text.indexOf("flood") >= 0) for (var i = 1; i <= 200; i++) checking(uri, [range(text, 0, Math.min(i, text.length))]);
    else if (to > from) checking(uri, [range(text, from, to)]);
    setTimeout(function () {
      checking(uri, []);
      if (text.indexOf("stale") >= 0 && named.indexOf("checking") >= 0)
        send({ jsonrpc: "2.0", method: "playground/checking", params: { textDocument: { uri: uri, version: documents[uri].version - 1 }, ranges: [range(text, 0, step(text, 0, "next"))] } });
    }, text.indexOf("hold") >= 0 ? 800 : 10);
    var answer = { jsonrpc: "2.0", id: m.id, result: { position: positionOf(text, to) } };
    if (text.indexOf("slow") >= 0)
      return setTimeout(function () {
        send(answer);
      }, 300);
    return send(answer);
  }
  if (m.method === "playground/produce") {
    var hypotheses = intros(uri).map(function (h) {
      return { names: [h.name], type: { text: "nat", tags: [{ id: "t-" + h.name, from: 0, to: 3 }] } };
    });
    var seen = view[uri];
    var items = [
      { id: "goal", kind: "application/vnd.playground.goals+json", data: { goals: [{ hypotheses: hypotheses, conclusion: { text: "sum " + hypotheses.length, tags: [{ id: "sum", from: 0, to: 3 }] } }] } },
    ];
    if (seen) items.push({ id: "view", kind: "text/plain", data: "in view: lines " + seen.start.line + " to " + seen.end.line });
    if (m.params.range) items.push({ id: "at", kind: "text/plain", data: "asked at line " + m.params.range.start.line + ", character " + m.params.range.start.character, tags: m.params.range.start.line === 1 ? [] : [{ id: "line", from: 9, to: 13 }] });
    return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: items } });
  }
  if (m.method === "playground/inspect") {
    var tag = m.params.tag;
    if (tag === "line") return send({ jsonrpc: "2.0", id: m.id, result: { contents: "a **line**, counted from 0" } });
    var intro = intros(uri).filter(function (h) {
      return "t-" + h.name === tag;
    })[0];
    if (!intro) return send({ jsonrpc: "2.0", id: m.id, result: { contents: "" } });
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        contents: "**nat**, the \u202e[natural numbers](https://example.com/nat) of " + intro.name + " ![zero](https://example.com/0.png)",
        definition: range(text, intro.from, intro.to),
      },
    });
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
