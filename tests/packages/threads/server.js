// The server of both variants of this package: `count()` answers each run with a line of text.
// Written without this repo's libraries.
function serveCount(count) {
  var OUTPUTS = [{ id: "run", title: "Output", triggers: ["run"], kinds: ["text/x-ansi"] }];
  function send(id, body) {
    postMessage(JSON.stringify(Object.assign({ jsonrpc: "2.0", id: id }, body)));
  }
  addEventListener("message", function (event) {
    var m = JSON.parse(event.data);
    if (m.id === undefined) return;
    if (m.method === "initialize")
      return send(m.id, {
        result: {
          capabilities: {
            textDocumentSync: 1,
            experimental: { playground: { version: 1, outputs: OUTPUTS, features: [] } },
          },
          serverInfo: { name: "threads" },
        },
      });
    if (m.method === "shutdown") return send(m.id, { result: null });
    if (m.method !== "playground/produce")
      return send(m.id, { error: { code: -32601, message: m.method } });
    Promise.resolve()
      .then(count)
      .then(
        function (text) {
          send(m.id, {
            result: {
              status: "ok",
              items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: text } }],
            },
          });
        },
        function (error) {
          send(m.id, { error: { code: -32000, message: String((error && error.message) || error) } });
        },
      );
  });
}
