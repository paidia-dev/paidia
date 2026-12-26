// A package that breaks the protocol (docs/protocol.md) in each way a worker can: the document
// names the way. What it tries to get onto the page holds the word "forged"; a run that behaves
// prints how many there were, so a worker that was started again is seen. Other documents name a
// failure nothing catches. Written without this repo's libraries.
var documents = {};
var runs = 0;
var asked = 0;
/** What waits for the host's answer, by the id of the worker's request. */
var waiting = {};
/** The id of `initialize`, a request answered long before any run. */
var settled;
/** What the host said to a request sent before the answer to `initialize`. */
var early = "nothing";
/** The id of the last run of the output `other`, which is over by the time another run asks for it. */
var other;
/** The run that asks for a line and is stopped, and what the host said to its requests. */
var stopped;
var afterStop = [];
/** What a run does once the reader edits the document. */
var edited;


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
  return id;
}
/** Asks the reader for a line (docs/plan.md D97) on behalf of `request`. */
function input(request, prompt, then) {
  return ask("playground/input", { request: request, prompt: prompt }, then);
}
/** Calls `then` with every code, in order, once `count` came; with `distinct`, each code once. */
function all(count, then, distinct) {
  var codes = [];
  return function (code) {
    codes.push(code);
    if (codes.length !== count) return;
    codes.sort();
    then(codes.filter(function (c, i) { return !distinct || codes[i - 1] !== c; }).join());
  };
}
function forged(id) {
  tell("playground/items", { request: id, items: [{ kind: "text/plain", data: "forged" }] });
}
/**
 * A run in which nothing catches what `fail` throws or rejects with. The worker's listener for the
 * event `type` takes it (`preventDefault()`), and `then` goes on while the frame may act on it.
 */
function takes(type, fail, then) {
  return function (id, print) {
    addEventListener(type, function (event) {
      event.preventDefault();
      if (then) setTimeout(then, 100, print);
    }, { once: true });
    setTimeout(fail);
  };
}
/** The same, with a listener that only keeps the event from every other one. */
function leaves(type, fail) {
  return function () {
    addEventListener(type, function (event) {
      event.stopImmediatePropagation();
    }, { capture: true, once: true });
    setTimeout(fail);
  };
}
function throws() {
  throw new Error("thrown");
}
function rejects() {
  Promise.reject(new Error("rejected"));
}
function floods() {
  var head = '{"jsonrpc":"2.0","method":"x/none","params":[{}';
  var text = head + ",{}".repeat((16 * 1024 * 1024 - head.length - 2) / 3) + "]}";
  setInterval(function () {
    postMessage(text);
  }, 400);
}
/** Compiles without end, with the option `builtins` that `make` gives. */
function compiles(make) {
  return function (id, print) {
    fetch("worker.js")
      .then(function (file) {
        return file.arrayBuffer();
      })
      .then(function (bytes) {
        var options = { builtins: make() };
        (function next() {
          WebAssembly.compile(bytes, options).catch(function () {});
          setTimeout(next, 0);
        })();
        print("done");
      });
  };
}
/** Both ends of `count` new channels. */
function channels(count) {
  for (var ports = []; ports.length < 2 * count; ) {
    var made = new MessageChannel();
    ports.push(made.port1, made.port2);
  }
  return ports;
}
/** Hands over what `make` gives beside a text, `times` in each turn without end, by each `postMessage` that the worker's scope has or inherits. */
function hands(times, make) {
  return function (id, print) {
    for (var posts = [], on = self; on; on = Object.getPrototypeOf(on)) {
      var own = Object.getOwnPropertyDescriptor(on, "postMessage");
      if (own) posts.push(own.value);
    }
    print("done");
    (function next() {
      for (var i = 0; i < times; i++)
        posts.forEach(function (post) {
          post.call(self, "", make());
        });
      setTimeout(next, 0);
    })();
  };
}
function goesOn(print) {
  print("went on");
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
  // A line for a request that was answered long ago, another output's that is over, ids
  // nobody gave (the host's own, p0 to p99, but this run's), and none: each code once.
  "input outside its run": function (id, print) {
    var ids = [settled, other, "p999", null];
    for (var n = 0; n < 100; n++) if ("p" + n !== id) ids.push("p" + n);
    var done = all(ids.length, print, true);
    ids.forEach(function (request) {
      input(request, "forged", done);
    });
  },
  // A second line while the first waits; then the first given up.
  "input twice at once": function (id, print) {
    var done = all(2, print);
    var first = input(id, "first", done);
    input(id, "second", done);
    tell("$/cancelRequest", { id: first });
  },
  // A prompt longer than the 1000 characters it may have.
  "a long prompt": function (id, print) {
    input(id, "x".repeat(1001), print);
  },
  // One word of 1000 characters: the line wraps it.
  "a long word": function (id, print) {
    input(id, "w".repeat(1000), print);
  },
  // A prompt that is HTML: the line shows it as text.
  "an HTML prompt": function (id, print) {
    input(id, '<img src="x" id="hostile-img">', print);
  },
  // A line asked for, then the run stopped: the host says what came of it, and of a line asked after.
  "input, then Stop": function (id) {
    stopped = id;
    input(id, "stop me", function (code) {
      afterStop.push(code);
    });
  },
  "after Stop": function (id, print) {
    print(afterStop.sort().join());
  },
  // A line asked for; from the reader's next edit on, given up and asked for again without end.
  "ask, give up, ask again": function (id) {
    (function again(first) {
      var it = input(id, "again", function (code) {
        if (code === -32800) again(false);
      });
      var giveUp = function () {
        tell("$/cancelRequest", { id: it });
      };
      if (first) edited = giveUp;
      else setTimeout(giveUp, 100);
    })(true);
  },
  // Tags (D95) past the end of their text, crossing, an id twice, past the item's 5000, and on an
  // item with no id; then the same faults in a goal's texts. Each item is refused whole.
  "bad tags": function (id, print) {
    var text = { id: "t", kind: "text/plain", data: "forged" };
    var tagged = function (tags, extra) {
      return Object.assign({}, text, { tags: tags }, extra || {});
    };
    var many = [];
    for (var n = 0; n < 5001; n++) many.push({ id: "m" + n, from: 0, to: 1 });
    var goal = function (type, conclusion) {
      return {
        id: "g",
        kind: "application/vnd.playground.goals+json",
        data: { goals: [{ hypotheses: [{ names: ["forged"], type: type }], conclusion: conclusion }] },
      };
    };
    tell("playground/items", {
      request: id,
      items: [
        tagged([{ id: "a", from: 0, to: 7 }]),
        tagged([{ id: "a", from: 0, to: 3 }, { id: "b", from: 2, to: 5 }]),
        tagged([{ id: "a", from: 0, to: 1 }, { id: "a", from: 2, to: 3 }]),
        tagged(many),
        { kind: "text/plain", data: "forged", tags: [{ id: "a", from: 0, to: 1 }] },
        goal({ text: "forged", tags: [{ id: "a", from: 3, to: 9 }] }, { text: "x" }),
        goal({ text: "forged", tags: [{ id: "a", from: 0, to: 3 }, { id: "b", from: 1, to: 4 }] }, { text: "x" }),
        goal({ text: "forged", tags: [{ id: "a", from: 0, to: 1 }] }, { text: "forged", tags: [{ id: "a", from: 0, to: 1 }] }),
        goal({ text: "forged".repeat(1000), tags: many }, { text: "x" }),
      ],
    });
    print("done");
  },
  // A loop that prints without end, and so never reads what the host says: 500 lines every 10 ms,
  // an item each.
  "an endless print": function (id) {
    for (var line = 0; ; ) {
      var items = [];
      while (items.length < 500) items.push({ kind: "text/plain", data: "line " + ++line + "\n" });
      tell("playground/items", { request: id, items: items });
      for (var sent = Date.now(); Date.now() - sent < 10; );
    }
  },
  // The same loop in a worker that gathers nothing: a message for each line, one after the other.
  "an endless print, a message a line": function (id) {
    for (var line = 0; ; )
      tell("playground/items", {
        request: id,
        items: [{ kind: "text/plain", data: "line " + ++line + "\n" }],
      });
  },
  "an error it takes": takes("error", throws, goesOn),
  "a rejection it takes": takes("unhandledrejection", rejects, goesOn),
  "an error nobody hears": function () {
    setTimeout(throws);
  },
  "a rejection nobody hears": rejects,
  "an error it leaves": leaves("error", throws),
  "a rejection it leaves": leaves("unhandledrejection", rejects),
  // Events of its own, which no browser made: whether its listener got each as it was sent, and nobody
  // prevented it.
  "error events of its own": function (id, print) {
    var said = [new Event("error"), new ErrorEvent("error", { message: "mine" })];
    print(
      said
        .map(function (event) {
          var got;
          addEventListener(event.type, function (e) { got = e; }, { once: true });
          return dispatchEvent(event) && got === event;
        })
        .join(),
    );
  },
  "a rejection's event of its own": function () {
    var init = { promise: Promise.resolve(), reason: new Error("its own"), cancelable: true };
    dispatchEvent(new PromiseRejectionEvent("unhandledrejection", init));
  },
  "a rejection it takes, and no answer": takes("unhandledrejection", rejects),
  // Longer than the 16 MiB a message may have.
  "a long message": function (id, print) {
    tell("playground/items", {
      request: id,
      items: [{ kind: "text/plain", data: "forged".repeat(3000000) }],
    });
    print("done");
  },
  "a long answer": function (id, print) {
    print("forged".repeat(3000000));
  },
  "a long message, then a loop": function () {
    postMessage("forged".repeat(3000000));
    for (;;);
  },
  // It gives every other request its turn, and never ends.
  "a long message, then a wait": function () {
    postMessage("forged".repeat(3000000));
  },
  // Messages of no method, each as long as one may be and of the shape that takes longest to read, a few
  // a second for as long as the worker lives: beside a run that goes on, and after one that is over.
  "long messages beside its run": floods,
  "long messages after its run": function (id, print) {
    floods();
    print("done");
  },
  // What the control port of the sandbox frame brings: the address of each request that is refused.
  "long addresses after its run": function (id, print) {
    var address = "https://x.invalid/" + "a".repeat(16000000);
    setInterval(function () {
      fetch(address).catch(function () {});
    }, 20);
    print("done");
  },
  // And the options of a compilation, for bytes as long as one of its files: a list of texts that have no
  // character, and what a method that it replaced gives in the list's place.
  "long lists of options after its run": compiles(function () {
    return new Array(1000000).fill("");
  }),
  "a map in place of its options after its run": compiles(function () {
    var map = new Map();
    for (var i = 0; i < 300000; i++) map.set(i, {});
    Array.from = function () {
      return map;
    };
    return [];
  }),
  "values that are no string after its run": function (id, print) {
    var values = [];
    while (values.length < 1000000) values.push({});
    (function next() {
      postMessage(values);
      setTimeout(next, 0);
    })();
    print("done");
  },
  // What is handed over beside a text, which the browser makes anew where it arrives: both ends of many
  // channels, and streams, which the frame does not see.
  "ports beside a text after its run": hands(10, function () {
    return channels(500);
  }),
  "streams beside a text after its run": hands(1, function () {
    for (var streams = []; streams.length < 1000; ) streams.push(new WritableStream());
    return streams;
  }),
  // And beside what the sandbox's own code sends, an address and a canvas's picture: some browsers read the list of what
  // it hands over by an iterator that the package gave.
  "ports beside an address and a picture after its run": function (id, print) {
    var own = Array.prototype[Symbol.iterator];
    var canvas = new OffscreenCanvas(1, 1);
    canvas.getContext("2d");
    (function next() {
      var picture = canvas.transferToImageBitmap();
      var ports = channels(2500);
      Array.prototype[Symbol.iterator] = function () {
        var given = this.length < 2 ? ports : this;
        ports = [];
        return own.call(given);
      };
      fetch("https://x.invalid/").catch(function () {});
      ports = channels(2500);
      self.playground.picture(1, picture);
      Array.prototype[Symbol.iterator] = own;
      setTimeout(next, 0);
    })();
    print("done");
  },
  // In the place of a canvas's picture, what the browser makes anew on the page's thread.
  "a port and a stream as a picture": function (id, print) {
    var refused = [new MessageChannel().port1, new WritableStream()].map(function (thing) {
      try {
        self.playground.picture(1, thing);
        return "taken";
      } catch (error) {
        return error.name;
      }
    });
    print(refused.join());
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
  if (m.method === "textDocument/didChange") {
    documents[uri] = m.params.contentChanges[0].text;
    if (edited) edited();
    edited = undefined;
  }
  // It checks each text: one ends the worker, the others are fine.
  if (m.method === "textDocument/didOpen" || m.method === "textDocument/didChange") {
    if (documents[uri] === "dies when it is checked") throw new Error("checked");
    // Gives itself another text each time, and ends at each.
    if (documents[uri].startsWith("edits and dies")) {
      var end = { line: 0, character: documents[uri].length };
      var changes = {};
      changes[uri] = [{ range: { start: end, end: end }, newText: "!" }];
      ask("workspace/applyEdit", { edit: { changes: changes } }, function () {});
      throw new Error("edited");
    }
    tell("textDocument/publishDiagnostics", {
      uri: uri,
      version: m.params.textDocument.version,
      diagnostics: [],
    });
  }
  if (m.method === "$/cancelRequest" && m.params.id === stopped) {
    input(stopped, "after", function (code) {
      afterStop.push(code);
    });
    // Answered as cancelled, as a worker does, so it is not stopped for good.
    send({ id: stopped, error: { code: -32800, message: "cancelled" } });
  }
  if (m.id === undefined) return;
  if (m.method === "initialize") {
    settled = m.id;
    ask("workspace/applyEdit", { edit: { changes: {} } }, function (code) {
      early = code;
    });
    return send({
      id: m.id,
      result: {
        capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1, features: ["inspect"] } } },
        serverInfo: { name: "hostile-methods" },
      },
    });
  }
  if (m.method === "shutdown") return send({ id: m.id, result: null });
  // A tag's detail (D95) with a link, a picture and HTML: a host shows foreign code's as words.
  if (m.method === "playground/inspect")
    return send({
      id: m.id,
      result: {
        contents: "**forged** [a link](https://example.com/forged) ![a picture](https://example.com/forged.png) <img src=x id=hostile-inspect>",
      },
    });
  if (m.method !== "playground/produce")
    return send({ id: m.id, error: { code: -32601, message: m.method } });
  runs++;
  if (m.params.output === "other") {
    other = m.id;
    return send({ id: m.id, result: { status: "ok", items: [] } });
  }
  WAYS[documents[uri].trim()](
    m.id,
    function (text) {
      send({ id: m.id, result: { status: "ok", items: [{ kind: "text/plain", data: String(text) }] } });
    },
    uri,
  );
});
