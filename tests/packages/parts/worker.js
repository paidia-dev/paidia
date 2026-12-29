// A package whose one run gives items of several sorts (docs/plan.md D174). Each line of its
// document is a word and a text: `out` and `err` print the text on a stream, `fig` draws a square of
// that colour, `bad` reports the text at its line, `fail` ends the run with that error, `wait`
// keeps it going until it is stopped, and `flood` prints numbered lines until then. The first line a
// run prints is how often `run` was produced, unless the document says `quiet`. `check` counts the
// document's words and `tree` its lines, and both fail with the same error. `play` is a story in scenes:
// a press on one of a scene's buttons brings the next one after 200 ms. `list` gives three items, each with a button
// that counts its presses in its words and one that takes the item away, both at once. Written without this repo's libraries.
var documents = {};
var runs = 0;
/** The request of a run that waits to be stopped, and the timer of one that prints until then. */
var waiting;
var flood;
function send(message) {
  postMessage(JSON.stringify(message));
}
var ANSI = "text/x-ansi";
var DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
function square(colour) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="' + colour + '"/></svg>';
}
/**
 * The items of scene `n` of a story, after `gone`: a text of its own each time, whose ways on share one id, then a
 * text with a button that stays. The third scene is the last, with no way on.
 */
function scene(n, gone) {
  var ways = n < 3 ? ["left", "right"] : [];
  var actions = ways.map(function (way) { return { id: "go", title: "Go " + way + " in " + n, args: n + 1 }; });
  var items = [{ kind: "text/plain", data: "scene " + n + "\n", id: "scene-" + n, actions: actions }];
  if (gone) items.unshift({ kind: "text/plain", data: "", id: "scene-" + gone, op: "clear" });
  var more = n > 1 ? [{ id: "back", title: "Back", args: n - 1 }] : [];
  return items.concat({ kind: "text/plain", data: "seen: " + n + "\n", id: "seen", op: "replace", actions: more.concat({ id: "stay", title: "Stay", args: n }) });
}
/** The item `id` of the list, whose first button was pressed `n` times. */
function counted(id, n) {
  var actions = [{ id: "add", title: "Add to " + id + " (" + n + ")", args: n + 1 }, { id: "drop", title: "Delete " + id }];
  return { kind: "text/plain", data: id + ": " + n + "\n", id: id, op: "replace", actions: actions };
}
function produce(output, text) {
  var lines = text.split("\n");
  if (output === "lines") return [{ kind: "text/plain", data: "lines: " + lines.length }];
  var fails = /^fail (.*)$/m.exec(text);
  if (fails) throw new Error(fails[1]);
  if (output === "tree") return [{ kind: "text/plain", data: "tree of " + lines.length }];
  if (output === "check") return [{ kind: "text/plain", data: "words: " + text.split(/\s+/).filter(Boolean).length }];
  if (/^play/m.test(text)) return scene(1);
  if (/^list/m.test(text)) return ["a", "b", "c"].map(function (id) { return counted(id, 0); });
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
/**
 * Prints 1000 lines of 100 characters each 40 ms, as often as `ctx.print` sends for a program that
 * never stops: more than a frame draws, and some 13 s before the run's bound ends it (D133).
 */
function prints(request) {
  var line = 0;
  flood = setInterval(function () {
    var text = "";
    for (var i = 0; i < 1000; i++) text += ("line " + line++).padEnd(99, ".") + "\n";
    var item = { kind: ANSI, data: { stream: "stdout", text: text } };
    send({ jsonrpc: "2.0", method: "playground/items", params: { request: request, items: [item] } });
  }, 40);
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
    clearInterval(flood);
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
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1 } } },
        serverInfo: { name: "parts" },
      },
    });
  if (m.method === "playground/produce") {
    var text = m.params.textDocument.text ?? documents[m.params.textDocument.uri];
    var says = /^(wait|flood)/m.exec(text);
    if (m.params.output === "run" && says) {
      waiting = m.id;
      if (says[1] === "flood") prints(m.id);
      return;
    }
    try {
      var items = produce(m.params.output, text);
      return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: items } });
    } catch (error) {
      return send({ jsonrpc: "2.0", id: m.id, error: { code: -32803, message: error.message } });
    }
  }
  if (m.method === "playground/action") {
    if (/^[abc]$/.test(m.params.item)) {
      var item = counted(m.params.item, m.params.args || 0);
      if (m.params.action === "drop") item.op = "clear";
      return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [item] } });
    }
    var from = Number(m.params.item === "seen" ? m.params.action === "back" ? m.params.args + 1 : 0 : m.params.item.slice(6));
    var next = scene(m.params.args, from);
    return setTimeout(function () { send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: next } }); }, 200);
  }
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unknown method" } });
});
