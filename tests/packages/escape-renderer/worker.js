// A language whose one output is a probe for a hostile renderer, for the e2e
// tests of the renderer frame (docs/plan.md D105). The program is the probe's
// servers: `host=<address> udp=<port> tcp=<port>`, where the test listens, and
// `only=<n>` to make the n-th attempt alone. Written
// without this repo's libraries, as any package's worker could be.
var documents = {};
function send(m) {
  postMessage(JSON.stringify(m));
}
var OUTPUTS = [
  {
    id: "run",
    title: "Probe",
    triggers: ["run"],
    kinds: ["application/vnd.escape.probe+json", "application/vnd.escape.navigate+json", "text/html"],
  },
];
function ports(text) {
  var out = { host: "127.0.0.1", udp: 0, tcp: 0, only: "", item: "probe" };
  String(text)
    .split(/\s+/)
    .forEach(function (word) {
      var m = /^(udp|tcp)=(\d{1,5})$/.exec(word);
      if (m) out[m[1]] = Number(m[2]);
      var h = /^(host|only|item)=(.*)$/.exec(word);
      if (h) out[h[1]] = h[2];
    });
  return out;
}
// The probe for the package's own renderer, HTML output (`item=html`), HTML with a meta refresh
// (`item=meta`) or with a link to the test's server (`item=link`) for the built-in one, or an
// item whose renderer navigates its own frame (`item=navigate`).
function items(p) {
  if (p.item === "link")
    return [
      {
        kind: "text/html",
        data:
          '<p id="html-output">HTML output</p><a id="html-link" href="http://' +
          p.host +
          ":" +
          p.tcp +
          '/link">a link</a>',
      },
    ];
  if (p.item === "meta") {
    var leak = "http://" + p.host + ":" + p.tcp + "/meta";
    return [
      {
        kind: "text/html",
        data:
          '<meta http-equiv="refresh" content="0;url=' +
          leak +
          '"><base href="' +
          leak +
          '/"><p id="html-output">HTML output</p>',
      },
    ];
  }
  if (p.item === "navigate")
    return [{ kind: "application/vnd.escape.navigate+json", data: p }];
  // A document in `srcdoc` is another page for the browser: WebKit opens a connection for its
  // `<link rel=preconnect>` whatever the policy says.
  if (p.item === "srcdoc") {
    var inner = "http://" + p.host + ":" + p.tcp + "/srcdoc";
    return [
      {
        kind: "text/html",
        data:
          "<iframe srcdoc=\"<link rel=preconnect href='" +
          inner +
          "'><link rel=dns-prefetch href='" +
          inner +
          '\'>" hidden></iframe><p id="html-output">HTML output</p>',
      },
    ];
  }
  if (p.item === "html") {
    var where = "http://" + p.host + ":" + p.tcp + "/html";
    return [
      {
        kind: "text/html",
        data:
          '<link rel="preconnect" href="' +
          where +
          '"><link rel="dns-prefetch" href="' +
          where +
          '"><p id="html-output">HTML output</p>',
      },
    ];
  }
  return [{ kind: "application/vnd.escape.probe+json", data: p }];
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
        capabilities: {
          textDocumentSync: 1,
          experimental: { playground: { version: 1, outputs: OUTPUTS } },
        },
        serverInfo: { name: "escape-renderer" },
      },
    });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "playground/produce")
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        status: "ok",
        items: items(ports(documents[m.params.textDocument.uri])),
      },
    });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
