// A worker that compiles two WebAssembly files before it says it is ready (D161): `answer.wasm`
// streamed from a Response of its own made of the Blob `fetch` gave, `seven.wasm` from its bytes,
// the two ways a package compiles that the world tells apart (by path, by sha256). Each
// exports `answer`; Run prints their sum. Run of a document that says `die` answers, then fails
// with an error it does not catch, so the host starts the worker again. Run of `steal` replaces
// the methods a call on the bootstrap's control port goes through, makes the bootstrap send on
// it (a refused fetch, a module request by bytes), and prints how many ports it saw, then the
// functions it reached that call its own `Promise` for that request. Written without this repo's
// libraries.
var documents = {};
var modules = Promise.all([
  fetch("answer.wasm")
    .then(function (r) {
      return r.blob();
    })
    .then(function (blob) {
      var response = new Response(blob, { headers: { "Content-Type": "application/wasm" } });
      return WebAssembly.instantiateStreaming(response);
    })
    .then(function (r) {
      return r.instance;
    }),
  fetch("seven.wasm")
    .then(function (r) {
      return r.arrayBuffer();
    })
    .then(function (bytes) {
      return WebAssembly.instantiate(bytes);
    })
    .then(function (r) {
      return r.instance;
    }),
]);
self.playground.starting(modules);
/** Replaces `postMessage` of every port and `data` of every message event; counts the ports. */
function steal() {
  var ports = [];
  var see = function (port) {
    if (port instanceof MessagePort && ports.indexOf(port) < 0) ports.push(port);
  };
  var post = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function () {
    see(this);
    return post.apply(this, arguments);
  };
  var data = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data");
  Object.defineProperty(MessageEvent.prototype, "data", {
    configurable: true,
    get: function () {
      see(this.target);
      return data.get.call(this);
    },
  });
  return fetch("https://example.invalid/")
    .catch(function () {})
    .then(function () {
      return fetch("seven.wasm");
    })
    .then(function (r) {
      return r.arrayBuffer();
    })
    .then(function (bytes) {
      return callers(function ask() {
        return WebAssembly.compile(bytes);
      });
    })
    .then(function (reached) {
      MessagePort.prototype.postMessage = post;
      Object.defineProperty(MessageEvent.prototype, "data", data);
      return "ports " + ports.length + ", functions " + (reached.join(" ") || "none");
    });
}
/**
 * The names of the functions between `ask` and the package's own `Promise`, which the code `ask`
 * calls makes one of: by `caller` and, in Chromium, by the stack's call sites. A function that is
 * reached can be called, and one of them speaks on the control port.
 */
function callers(ask) {
  var Platform = Promise;
  var prepare = Error.prepareStackTrace;
  var reached;
  function Asked(executor) {
    var stack = [];
    Error.prepareStackTrace = function (_, sites) {
      stack = sites.map(function (site) {
        return site.getFunction();
      });
    };
    new Error().stack;
    Error.prepareStackTrace = prepare;
    var between = stack.slice(1, stack.indexOf(ask));
    try {
      between.push(Asked.caller);
    } catch (_) {
      // The caller is strict, and this browser throws.
    }
    reached = (reached || []).concat(between.filter(Boolean));
    return new Platform(executor);
  }
  Asked.prototype = Platform.prototype;
  self.Promise = Asked;
  var asked = ask();
  self.Promise = Platform;
  return asked.then(function () {
    return reached.map(function (f) {
      return f.name || "unnamed";
    });
  });
}
function send(message) {
  postMessage(JSON.stringify(message));
}
var OUTPUTS = [{ id: "run", title: "Output", triggers: ["run"], kinds: ["text/x-ansi"] }];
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
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1, outputs: OUTPUTS, features: [] } } },
        serverInfo: { name: "wasm-restart" },
      },
    });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "playground/produce" && documents[m.params.textDocument.uri].trim() === "steal")
    return steal().then(function (text) {
      send({
        jsonrpc: "2.0",
        id: m.id,
        result: { status: "ok", items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: text } }] },
      });
    });
  if (m.method === "playground/produce")
    return modules.then(function (instances) {
      var dying = documents[m.params.textDocument.uri].trim() === "die";
      var sum = instances[0].exports.answer() + instances[1].exports.answer();
      send({
        jsonrpc: "2.0",
        id: m.id,
        result: { status: "ok", items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: dying ? "dying" : "sum " + sum } }] },
      });
      if (dying)
        setTimeout(function () {
          throw new Error("asked to die");
        });
    });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "no such method" } });
});
