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
// The files beside a document and where its code starts and ends (docs/protocol.md §4.2, the feature
// "documentContext"), told before its text. A line "include name" needs the file of that name, and a
// run prints the name and length of each file and the length of the hidden text after the code.
var contexts = {};
function included(uri, line) {
  return ((contexts[uri] || {}).files || []).filter(function (f) { return line === "include " + f.name; })[0];
}
function diagnostics(uri) {
  var lines = documents[uri].split("\n");
  var out = [];
  function error(i, message) {
    out.push({
      range: { start: { line: i, character: 0 }, end: { line: i, character: lines[i].length } },
      severity: 1,
      message: message,
    });
  }
  lines.forEach(function (line, i) {
    if (line.charAt(0) === "!") error(i, "a bang");
    if (line.indexOf("include ") === 0 && !included(uri, line)) error(i, "no file " + line.slice(8));
    // `know w` is an error where the document does not `def w` (a name that is not defined).
    var know = /^know (\S+)/.exec(line);
    if (know && lines.indexOf("def " + know[1]) < 0) error(i, "unknown " + know[1]);
  });
  // What is wrong in a file is said where the code names it, else at the code's start, by its name.
  var context = contexts[uri] || { files: [] };
  context.files.forEach(function (f) {
    if (!/^!/m.test(f.text)) return;
    var at = lines.indexOf("include " + f.name);
    error(at < 0 ? context.firstLine : at, f.name + ": a bang");
  });
  send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: out } });
}
// Sessions (docs/plan.md D98): one environment per name, counting its runs and the words its
// runs defined (a line "def w"); gone with the worker, or when the host resets or releases it.
var sessions = new Map();
// The run that waits to be stopped.
var lingering;
// A file that few programs need, `lazy` in the manifest: a run with a line "farewell" fetches it, the
// first one alone (docs/protocol.md §3.1). One that did not come is asked for again by the next run.
var farewell;
// Images (docs/protocol.md §5.3): a line "image words" also shows a picture of 40 by 20 pixels,
// named by the words, to a host that lists the kind, and prints the words to one that does not. A
// line "file name" hands the reader a file of that name in the same way, "formula words" shows a formula.
var hostKinds = [];
function either(kind, data, words) {
  return hostKinds.indexOf(kind) >= 0 ? { kind: kind, data: data } : { kind: "text/plain", data: "[" + words + "]\n" };
}
var PNG = "iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAYAAAD/Rn+7AAAAQUlEQVR4AezSsQ0AAAREUVGa2Ii2YojfKL5EeYk8l9Wznzfj+XggfZCCClIBmreDClIBmreDClIBmreDClIBmj8AAAD///V9Jp0AAAAGSURBVAMAELZbkfnvmR4AAAAASUVORK5CYII=";
function image(words) {
  return either("image/png", { base64: PNG, alt: words, width: 40, height: 20 }, words);
}
function file(name) {
  return either("application/vnd.playground.file+json", { name: name, base64: btoa("made by echo\n") }, name);
}
function formula(words) {
  return either("application/mathml+xml", { mathml: "<math><msup><mi>x</mi><mn>2</mn></msup></math>", alt: words }, words);
}
var SHOWN = { image: image, file: file, formula: formula };
var OUTPUTS = [
  { id: "run", title: "Output", triggers: ["run"], takes: ["stdin", "argv"], options: [{ id: "mode", title: "Mode", values: [{ id: "as-is", title: "As is" }, { id: "upper", title: "Upper case" }] }], kinds: ["text/plain", "text/x-ansi", "image/png", "application/vnd.playground.file+json", "application/mathml+xml"] },
  { id: "lines", title: "Lines", triggers: ["change"], kinds: ["application/vnd.playground.table+json", "application/vnd.playground.diagnostics+json"] },
  { id: "graph", title: "Graph", triggers: ["demand"], needs: "position", follow: "cursor", kinds: ["application/vnd.playground.graph+json"] },
  { id: "rich", title: "Rich", triggers: ["demand"], kinds: ["text/html", "application/vnd.echo.shout+json"] },
  { id: "session", title: "Session", triggers: ["demand"], session: true, timeoutMs: 1000, kinds: ["text/plain"] },
  { id: "check", title: "Tests", triggers: ["run"], tests: true, kinds: ["application/vnd.playground.verdicts+json"] },
];
addEventListener("message", function receive(event) {
  var m = JSON.parse(event.data);
  if (m.method === "playground/documentContext") {
    contexts[m.params.textDocument.uri] = m.params;
    return;
  }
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
  if (m.method === "playground/release") {
    (m.params.sessions || []).forEach(function (name) {
      sessions.delete(name);
    });
    return;
  }
  if (m.method === "$/cancelRequest" && lingering === m.params.id)
    send({ jsonrpc: "2.0", id: lingering, error: { code: -32800, message: "stopped" } });
  if (m.id === undefined) return;
  if (m.method === "playground/reset") {
    if (m.params && m.params.session !== undefined) sessions.delete(m.params.session);
    else sessions.clear();
    return send({ jsonrpc: "2.0", id: m.id, result: null });
  }
  if (m.method === "initialize") {
    var host = (m.params.capabilities.experimental || {}).playground || {};
    hostKinds = host.kinds || [];
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        capabilities: { textDocumentSync: 1, hoverProvider: true, completionProvider: {}, signatureHelpProvider: {}, definitionProvider: true,semanticTokensProvider: { legend: { tokenTypes: ["type"], tokenModifiers: [] }, full: true }, inlayHintProvider: true, experimental: { playground: { version: 1, outputs: OUTPUTS, features: ["documentContext"] } } },
        serverInfo: { name: "echo" },
      },
    });
  }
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
    return send({ jsonrpc: "2.0", id: m.id, result: [{ label: "echo", insertText: 'echo "$1"', insertTextFormat: 2 }, { label: "shout" }, { label: "echo-back" }] });
  if (m.method === "textDocument/signatureHelp")
    return send({ jsonrpc: "2.0", id: m.id, result: { signatures: [{ label: "echo(text)", parameters: [{ label: "text" }] }], activeSignature: 0, activeParameter: 0 } });
  if (m.method === "textDocument/definition") {
    // Every name is defined on the document's first line; an included file, in that file.
    var place = m.params.textDocument.uri;
    var file = /^include (.*)/.exec(documents[place].split("\n")[m.params.position.line]);
    if (file) place = place.slice(0, place.lastIndexOf("/") + 1) + file[1].split("/").map(encodeURIComponent).join("/");
    return send({ jsonrpc: "2.0", id: m.id, result: { uri: place, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } } });
  }
  if (m.method === "playground/produce") {
    var text = documents[m.params.textDocument.uri];
    if (m.params.output === "run") {
      if (/^farewell$/m.test(text)) {
        if (farewell === undefined)
          return void fetch("data/farewell.txt").then(function (r) { return r.text(); }).then(
            function (t) { farewell = t; receive(event); },
            function (error) { send({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: error.message } }); });
        text += farewell;
      }
      // Input up front (docs/protocol.md §5.2): the mode is the reader's choice; stdin and argv follow the text.
      if (m.params.options && m.params.options.mode === "upper") text = text.toUpperCase();
      // The context role document is for an output that keeps a session (D98): say if one came.
      (m.params.context || []).forEach(function (c) {
        if (c.role === "document") text += " [document context]";
      });
      var beside = contexts[m.params.textDocument.uri] || { files: [] };
      beside.files.forEach(function (f) { text += "\n[file " + f.name + ": " + f.text.length + "]"; });
      if (beside.afterLength) text += "\n[after: " + beside.afterLength + "]";
      if (m.params.stdin !== undefined) text += m.params.stdin;
      if (m.params.argv !== undefined) text += m.params.argv.join(" ");
      var shown = text.split("\n").map(function (l) { return /^(image|file|formula) (.*)/.exec(l); }).filter(Boolean).map(function (m) { return SHOWN[m[1]](m[2]); });
      return started.then(function (greeting) {
        send({ jsonrpc: "2.0", method: "playground/items", params: { request: m.id, items: [{ kind: "text/plain", data: greeting }] } });
        send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: text } }].concat(shown) } });
      });
    }
    if (m.params.output === "session") {
      // A run that sends its own text (the role document) evaluates that, not the open document.
      (m.params.context || []).forEach(function (c) {
        if (c.role === "document") text = c.text;
      });
      // A document that starts with "hang" never answers: the host's limit restarts the worker.
      if (text.indexOf("hang") === 0) return;
      // One that starts with "linger" answers once it is stopped.
      if (text.indexOf("linger") === 0) return void (lingering = m.id);
      var name = m.params.session;
      var env = name === undefined ? undefined : sessions.get(name);
      if (!env) env = { runs: 0, words: new Map() };
      if (name !== undefined) sessions.set(name, env);
      env.runs++;
      var said = ["session " + (name === undefined ? "none" : name) + ": run " + env.runs];
      text.split("\n").forEach(function (l) {
        var def = /^def (\S+)/.exec(l);
        var use = /^use (\S+)/.exec(l);
        if (l === "size") said.push("size: " + text.split("\n").length);
        if (def) env.words.set(def[1], true);
        if (use) said.push(use[1] + ": " + (env.words.has(use[1]) ? "defined" : "undefined"));
      });
      return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [{ kind: "text/plain", data: said.join("\n") }] } });
    }
    if (m.params.output === "check") {
      // The page's tests (docs/protocol.md §5.1): each line of them is text the document must hold. No
      // tests, no verdict.
      var verdicts = [];
      (m.params.context || []).forEach(function (c) {
        if (c.role !== "tests") return;
        c.text.split("\n").forEach(function (line) {
          if (line === "") return;
          var ok = text.indexOf(line) >= 0;
          verdicts.push(ok ? { name: "prints " + line, ok: true } : { name: "prints " + line, ok: false, message: "it does not" });
        });
      });
      return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: verdicts.length ? [{ kind: "application/vnd.playground.verdicts+json", data: verdicts }] : [] } });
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
