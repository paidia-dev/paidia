// Outputs that link to the document, for the browser tests (docs/plan.md
// D39). Run gives, for a document of lines:
// - code: each line upper-cased, each word of it a token, mapped to its line (`mappings`), the
//   item's `source` the first line;
// - a tree and a graph with a node per line (`range`), the graph with a
//   rank-skipping edge and a self-loop;
// - a table with a row per line, the last row of no place (`ranges`, D188);
// - an SVG filled with the page's foreground colour, with a title;
// - a diagnostic on the second line, whose code a page describes, and one on the fourth, whose
//   description is no link, and one per line `!{…}`, whose JSON is what it adds (D169);
// - the run's args, if the page gave any (D52), and its options, if it declares some (D84);
// - for a first line `play`, only a sound (D258): half a second of a tone for each line, and a cue that
//   says the line and names its place, the first one as long as two; with a line `tracks` it tells two (D269),
//   the second without a name;
// - for a first line `states`, only a trace of two states (D271): a vector over an array of eight, a pointer into it
//   whose place is the second line, and a stack that gets a place;
// - for a first line `areas`, only two pictures with areas (D268): a wide drawing with a part for each
//   word of the lines, all their places its ranges, the first word's around the others, and an image of
//   pixels with the third line's;
// - for a line `print`, a text before all this and ten after it, one every 200 ms;
// - steps for a renderer of its own that links (renderers/steps.js, D53).
// Written without this repo's libraries.
var documents = {};
function send(m) {
  postMessage(JSON.stringify(m));
}
function lineRange(i, line) {
  return { start: { line: i, character: 0 }, end: { line: i, character: line.length } };
}
/** 8000 samples of 8 bits a second, `seconds` of a tone of 440 Hz, as a WAV file in base64. */
function tone(seconds) {
  var samples = "";
  for (var i = 0; i < seconds * 8000; i++)
    samples += String.fromCharCode(128 + Math.round(100 * Math.sin((2 * Math.PI * 440 * i) / 8000)));
  var u32 = function (n) {
    return String.fromCharCode(n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24);
  };
  return btoa(
    "RIFF" + u32(36 + samples.length) + "WAVEfmt " + u32(16) + "\x01\0\x01\0" + u32(8000) + u32(8000) +
      "\x01\0\x08\0" + "data" + u32(samples.length) + samples,
  );
}
function pictures(lines) {
  var words = lines.filter(function (line, i) { return lines.indexOf(line) === i; });
  var area = function (word, box) {
    var ranges = lines.flatMap(function (line, i) { return line === word ? [lineRange(i, line)] : []; });
    return { box: box, ranges: ranges, label: "the word " + word };
  };
  var boxes = words.map(function (word, i) { return i === 0 ? [-100, 0, 1600, 100] : [i * 700 - 600, 20, 200, 60]; });
  var drawn = boxes.map(function (b, i) {
    return '<rect x="' + b[0] + '" y="' + b[1] + '" width="' + b[2] + '" height="' + b[3] + '" fill="' +
      (i === 0 ? "none" : "var(--pg-border)") + '"/>';
  });
  return [
    {
      kind: "image/svg+xml",
      data: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 0 1600 100"><title>The words</title>' + drawn.join("") + "</svg>",
      areas: words.map(function (word, i) { return area(word, boxes[i]); }),
    },
    {
      kind: "image/png",
      data: {
        base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        alt: "A green square",
        width: 100,
        height: 100,
      },
      areas: [area(lines[2], [50, 0, 50, 100])],
    },
  ];
}
function states(lines) {
  var eight = [1, 2, 3, 4, 5, 6, 7, 8].join(".5 ") + ".5";
  var step = function (title, at, places) {
    return {
      title: title,
      items: [
        {
          kind: "application/vnd.playground.state+json",
          data: {
            groups: [
              {
                title: "Registers",
                cells: [
                  { name: "v0", value: eight, count: 8, size: 32 },
                  { name: "v1", value: "0 0 0 0", count: 4, size: 16 },
                  { name: "p", value: "a+" + at, to: { name: "a", index: at }, range: lineRange(1, lines[1]) },
                  { name: "q", value: "0", unused: true },
                ],
              },
              { title: "Memory", cells: [{ name: "a", value: eight, count: 8 }] },
              { title: "Stack", layout: "stack", room: 2, cells: places },
            ],
          },
        },
      ],
    };
  };
  var last = { name: "main", value: "7", section: "main" };
  return [
    {
      kind: "application/vnd.playground.trace+json",
      data: {
        steps: [step("one", 1, [last]), step("two", 6, [{ value: "8", was: null, section: "f" }, last])],
      },
    },
  ];
}
function items(text) {
  var lines = text.split("\n");
  if (lines[0] === "states") return states(lines);
  if (lines[0] === "areas") return pictures(lines);
  if (lines[0] === "play")
    return [
      {
        kind: "audio/wav",
        data: {
          base64: tone(lines.length / 2),
          alt: "A tone for each line",
          cues: lines.map(function (line, i) {
            var cue = { startMs: i * 500, range: lineRange(i, line), text: line + " " };
            if (i === 0) cue.endMs = 1000;
            return cue;
          }),
          tracks: lines.includes("tracks")
            ? [{ title: "Voice", wave: [0, 1, 0.5, 0] }, { wave: [0.4] }]
            : undefined,
        },
      },
    ];
  var nodes = lines.map(function (line, i) {
    return { id: "n" + i, label: line || "(empty)", range: lineRange(i, line) };
  });
  var edges = [];
  if (lines.length >= 3)
    edges = [
      { from: "n0", to: "n1" },
      { from: "n1", to: "n2" },
      { from: "n0", to: "n2", label: "skip" },
      { from: "n1", to: "n1", label: "loop" },
    ];
  return [
    {
      kind: "application/vnd.playground.code+json",
      source: lineRange(0, lines[0]),
      data: {
        language: "links",
        text: text.toUpperCase(),
        mappings: lines.map(function (line, i) {
          return { from: lineRange(i, line), to: lineRange(i, line) };
        }),
      },
    },
    {
      kind: "application/vnd.playground.tree+json",
      data: {
        label: "lines",
        children: lines.map(function (line, i) {
          return { label: line || "(empty)", range: lineRange(i, line) };
        }),
      },
    },
    { kind: "application/vnd.playground.graph+json", data: { nodes: nodes, edges: edges } },
    {
      kind: "application/vnd.playground.table+json",
      data: {
        columns: ["", "row"],
        rows: lines
          .map(function (line, i) {
            return [null, "row " + (i + 1)];
          })
          .concat([[null, "no row"]]),
        ranges: lines
          .map(function (line, i) {
            return lineRange(i, line);
          })
          .concat([null]),
      },
    },
    {
      kind: "image/svg+xml",
      data:
        '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><title>A square in the page\'s colour</title><rect width="20" height="20" fill="var(--pg-fg, #ff00ff)"/></svg>',
      text: "A square in the page's colour.\nIt is twenty pixels wide.\nNothing stands in it.",
    },
    {
      kind: "application/vnd.links.steps+json",
      data: {
        rows: lines.map(function (line, i) {
          return { label: "step " + (i + 1), range: lineRange(i, line) };
        }),
      },
    },
    {
      kind: "application/vnd.playground.diagnostics+json",
      data: [
        [1, "the second line", "https://docs.links.test/L2"],
        [3, "the fourth line", "javascript:alert(1)"],
      ]
        .filter(function (d) { return d[0] < lines.length; })
        .map(function (d) {
          return {
            range: lineRange(d[0], lines[d[0]]),
            severity: 2,
            source: "links",
            code: "L" + (d[0] + 1),
            codeDescription: { href: d[2] },
            message: d[1],
          };
        })
        .concat(
          lines.flatMap(function (line, i) {
            if (line.slice(0, 2) !== "!{") return [];
            return [Object.assign({ range: lineRange(i, line), message: "line " + (i + 1) }, JSON.parse(line.slice(1)))];
          }),
        ),
    },
  ];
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
        serverInfo: { name: "links" },
      },
    });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  if (m.method === "playground/produce") {
    var text = m.params.textDocument.text ?? documents[m.params.textDocument.uri] ?? "";
    var found = items(text).concat(
      m.params.args === undefined ? [] : [{ kind: "text/plain", data: "args " + JSON.stringify(m.params.args) }],
      m.params.options === undefined ? [] : [{ kind: "text/plain", data: "options " + JSON.stringify(m.params.options) }],
    );
    if (text.split("\n").indexOf("print") < 0)
      return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: found } });
    var printed = 0;
    var tell = function (more) {
      send({ jsonrpc: "2.0", method: "playground/items", params: { request: m.id, items: more } });
    };
    tell([{ kind: "text/plain", data: "starting\n" }]);
    var timer = setInterval(function () {
      tell((printed === 0 ? found : []).concat([{ kind: "text/plain", data: "printed " + ++printed + "\n" }]));
      if (printed < 10) return;
      clearInterval(timer);
      send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [] } });
    }, 200);
    return;
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
