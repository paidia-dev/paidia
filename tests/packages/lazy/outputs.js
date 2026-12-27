// The outputs worker of a package with lazy files (D189). A program is lines, done in their order:
// `fetch <what>` prints the text of what it names, or `refused`; `both <what>` asks twice at the same
// time and once more after; `need <what>` fails the run if it does not come; `loop <what>` asks
// twenty times and prints how many came; `end <what>` prints how long its text is, and its last eight
// characters. Written without this repo's libraries.
var documents = {};
function send(message) {
  postMessage(JSON.stringify(message));
}
function text(what) {
  return fetch(what).then(function (r) { return r.text(); });
}
var COMMANDS = {
  fetch: function (what) {
    return text(what).then(
      function (t) { return what + ": " + t; },
      function () { return what + ": refused"; },
    );
  },
  both: function (what) {
    return Promise.all([text(what), text(what)]).then(function (two) {
      return text(what).then(function (third) { return two.concat(third).join(" + "); });
    });
  },
  need: text,
  end: function (what) {
    return text(what).then(function (t) { return what + ": " + t.length + " " + t.slice(-8); });
  },
  loop: async function (what) {
    var came = 0;
    for (var i = 0; i < 20; i++) await text(what).then(function () { came++; }, function () {});
    return what + ": " + came + " of 20";
  },
};
async function run(program) {
  var printed = "";
  for (var line of program.split("\n")) {
    var space = line.indexOf(" ");
    var command = COMMANDS[line.slice(0, space)];
    if (command) printed += (await command(line.slice(space + 1))) + "\n";
  }
  return printed;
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
  if (m.id === undefined) return;
  if (m.method === "initialize")
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1 } } },
        serverInfo: { name: "lazy-outputs" },
      },
    });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "playground/produce")
    return run(m.params.textDocument.text ?? documents[m.params.textDocument.uri]).then(
      function (printed) {
        send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [{ kind: "text/plain", data: printed }] } });
      },
      function (error) {
        send({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: error.message } });
      },
    );
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
