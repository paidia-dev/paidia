// A language whose one output is a probe for a hostile renderer, for the e2e
// tests of the renderer frame (docs/plan.md D105). The program is the probe's
// servers: `host=<address> udp=<port> tcp=<port>`, where the test listens, and
// `only=<n>` to make the n-th attempt alone. With `frame=wasm` its renderers run in the frame
// that allows WebAssembly (D273). Written
// without this repo's libraries, as any package's worker could be.
var documents = {};
function send(m) {
  postMessage(JSON.stringify(m));
}
function ports(text) {
  var out = { host: "127.0.0.1", udp: 0, tcp: 0, only: "", item: "probe", frame: "" };
  String(text)
    .split(/\s+/)
    .forEach(function (word) {
      var m = /^(udp|tcp)=(\d{1,5})$/.exec(word);
      if (m) out[m[1]] = Number(m[2]);
      var h = /^(host|only|item|frame)=(.*)$/.exec(word);
      if (h) out[h[1]] = h[2];
    });
  return out;
}
// The probe for the package's own renderer, HTML output (`item=html`), HTML with a meta refresh
// (`item=meta`), with frames (`item=srcdoc`) or with links to the test's server (`item=link`) for the
// built-in one, or an item whose renderer navigates its own frame (`item=navigate`).
function items(p) {
  var own = p.frame === "wasm" ? "-wasm+json" : "+json";
  // The second link has its address from an animation: no attribute of it says so. The third is drawn by
  // `<use>` alone, twice, once in a control of the page: a press there is on a copy, which no script sees. The
  // last is in a disabled button: the browser tells no script of a press there.
  if (p.item === "link") {
    var to = "http://" + p.host + ":" + p.tcp + "/link";
    return [
      {
        kind: "text/html",
        data:
          '<p id="html-output">HTML output</p><a id="html-link" href="' +
          to +
          '">a link</a><svg width="99" height="40"><a id="svg-link"><set attributeName="href" to="' +
          to +
          '"/><rect width="99" height="40"/></a></svg><svg width="99" height="40"><defs><a id="copied" href="' +
          to +
          '"><rect width="99" height="40"/></a></defs><use id="use-link" href="#copied"/></svg>' +
          '<label><svg width="99" height="40"><use id="label-link" href="#copied"/></svg></label>' +
          '<button disabled><a id="off-link" href="' +
          to +
          '">off</a></button>',
      },
    ];
  }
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
    return [{ kind: "application/vnd.escape.navigate" + own, data: p }];
  // A document in `srcdoc` is another page for the browser: WebKit opens a connection for its
  // `<link rel=preconnect>` whatever the policy says, and Chromium one for the address of a frame.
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
          '\'>" hidden></iframe><iframe src="' +
          inner +
          '" hidden></iframe><p id="html-output">HTML output</p>',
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
  return [{ kind: "application/vnd.escape.probe" + own, data: p }];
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
          experimental: { playground: { version: 1 } },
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
