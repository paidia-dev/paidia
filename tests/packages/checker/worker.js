// A check-only language for the browser tests: diagnostics, no outputs. Any
// line with "TODO" is flagged, and offers a fix; "UNUSED" and "OLD" have the tags for it. A word of lowercase letters is a name:
// `let name` writes it, any other use reads it. A line that ends with "{" folds to its "}".
// The server also formats (trailing spaces go; a document with the word "whole" is written anew), renames,
// but to no name that begins with a digit, and lists references. A call has two
// signatures, whatever is called. A name is defined at its `let`; one with none, but for `lost`, in
// the library, whose text the server gives; that name completes, and brings its import. The word `like` has
// a hint after it: the document's first name, whose part leads to it. `print`, `class`,
// `tag` and `mode` complete to snippets, for a host that takes them. Written without this repo's libraries.
var documents = {};
var snippets = false;
var SNIPPETS = {
  print: { insertText: "print(${1:text}, $2)", additionalTextEdits: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: "use std\n" }] },
  class: { insertText: 'class="$1"' },
  tag: { insertText: "<$1>\n\t$0\n</$1>" },
  mode: { insertText: "mode ${1|fast,slow|};" },
};
var LIBRARY = "// A long start.\n".repeat(100) + "let later\n// The end.\n";
function send(m) {
  postMessage(JSON.stringify(m));
}
function respond(m, result) {
  send({ jsonrpc: "2.0", id: m.id, result: result });
}
function lines(uri) {
  return documents[uri].split("\n");
}
function check(uri) {
  var out = [];
  lines(uri).forEach(function (line, i) {
    function flag(word, told) {
      var at = line.indexOf(word);
      if (at >= 0)
        out.push(Object.assign({ range: { start: { line: i, character: at }, end: { line: i, character: at + word.length } } }, told));
    }
    flag("TODO", { severity: 2, message: "unfinished" });
    flag("UNUSED", { severity: 4, message: "never read", tags: [1] });
    flag("OLD", { severity: 4, message: "use new", tags: [2] });
  });
  send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: out } });
}
/** Every name in the document: its text, where it is, and whether `let` writes it. */
function names(uri) {
  var found = [];
  lines(uri).forEach(function (line, i) {
    var re = /[a-z]+/g;
    var hit;
    while ((hit = re.exec(line)))
      found.push({ word: hit[0], line: i, from: hit.index, to: hit.index + hit[0].length, write: /\blet\s+$/.test(line.slice(0, hit.index)) });
  });
  return found;
}
function nameAt(uri, p) {
  return names(uri).filter(function (n) {
    return n.line === p.line && n.from <= p.character && p.character <= n.to;
  })[0];
}
function rangeOf(n) {
  return { start: { line: n.line, character: n.from }, end: { line: n.line, character: n.to } };
}
function trailing(uri, first, last) {
  var edits = [];
  lines(uri).forEach(function (line, i) {
    var kept = line.replace(/\s+$/, "");
    if (i >= first && i <= last && kept.length < line.length)
      edits.push({ range: { start: { line: i, character: kept.length }, end: { line: i, character: line.length } }, newText: "" });
  });
  return edits;
}
addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  var uri = m.params && m.params.textDocument && m.params.textDocument.uri;
  if (m.method === "textDocument/didOpen") {
    documents[uri] = m.params.textDocument.text;
    return check(uri);
  }
  if (m.method === "textDocument/didChange") {
    documents[uri] = m.params.contentChanges[0].text;
    return check(uri);
  }
  if (m.id === undefined) return;
  if (m.method === "initialize") {
    snippets = m.params.capabilities.textDocument.completion.completionItem.snippetSupport;
    return send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        capabilities: {
          textDocumentSync: 1,
          documentHighlightProvider: true,
          referencesProvider: true,
          foldingRangeProvider: true,
          renameProvider: { prepareProvider: true },
          codeActionProvider: true,
          documentFormattingProvider: true,
          documentRangeFormattingProvider: true,
          completionProvider: { resolveProvider: true },
          definitionProvider: true,
          inlayHintProvider: true,
          workspace: { textDocumentContent: { schemes: ["playground"] } },
          signatureHelpProvider: { triggerCharacters: ["("] },
        },
        serverInfo: { name: "checker" },
      },
    });
  }
  if (m.method === "shutdown") return respond(m, null);
  if (m.method === "textDocument/documentHighlight") {
    var at = nameAt(uri, m.params.position);
    return respond(
      m,
      at
        ? names(uri).filter(function (n) { return n.word === at.word; }).map(function (n) { return { range: rangeOf(n), kind: n.write ? 3 : 2 }; })
        : [],
    );
  }
  if (m.method === "textDocument/references") {
    var ref = nameAt(uri, m.params.position);
    return respond(
      m,
      ref ? names(uri).filter(function (n) { return n.word === ref.word; }).map(function (n) { return { uri: uri, range: rangeOf(n) }; }) : [],
    );
  }
  if (m.method === "textDocument/prepareRename") {
    var prep = nameAt(uri, m.params.position);
    return respond(m, prep ? { range: rangeOf(prep), placeholder: prep.word } : null);
  }
  if (m.method === "textDocument/rename") {
    var target = nameAt(uri, m.params.position);
    var edits = target
      ? names(uri).filter(function (n) { return n.word === target.word; }).map(function (n) { return { range: rangeOf(n), newText: m.params.newName }; })
      : [];
    var changes = {};
    changes[uri] = edits;
    return respond(m, target && !/^\d/.test(m.params.newName) ? { changes: changes } : null);
  }
  if (m.method === "textDocument/completion") {
    var typed = lines(uri)[m.params.position.line].slice(0, m.params.position.character);
    if (/\blat[a-z]*$/.test(typed)) return respond(m, [{ label: "later" }]);
    var word = /[a-z]*$/.exec(typed)[0];
    return respond(
      m,
      Object.keys(snippets && word.length > 2 ? SNIPPETS : {})
        .filter(function (name) { return name.indexOf(word) === 0; })
        .map(function (name) { return Object.assign({ label: name, insertTextFormat: 2 }, SNIPPETS[name]); }),
    );
  }
  if (m.method === "completionItem/resolve") {
    if (m.params.label !== "later") return respond(m, m.params);
    var start = { line: 0, character: 0 };
    m.params.documentation = { kind: "markdown", value: "Not now.\n\n```checker\nTODO later\n```\n\n```\nTODO\n```" };
    m.params.additionalTextEdits = [{ range: { start: start, end: start }, newText: "use std\n" }];
    return respond(m, m.params);
  }
  if (m.method === "textDocument/definition") {
    var used = nameAt(uri, m.params.position);
    var written = used && names(uri).filter(function (n) { return n.word === used.word && n.write; })[0];
    if (written) return respond(m, { uri: uri, range: rangeOf(written) });
    var line = LIBRARY.split("\n").indexOf("let " + (used && used.word));
    return respond(
      m,
      line < 0 ? [] : [{ uri: "playground://outside/std/list.checker", range: { start: { line: line, character: 4 }, end: { line: line, character: 4 } } }],
    );
  }
  if (m.method === "textDocument/inlayHint") {
    var first = names(uri).filter(function (n) { return n.write; })[0];
    return respond(
      m,
      names(uri).filter(function (n) { return n.word === "like"; }).map(function (n) {
        return {
          position: rangeOf(n).end,
          label: [{ value: ": " }, { value: first.word, tooltip: "The first name.", location: { uri: uri, range: rangeOf(first) } }],
          tooltip: { kind: "markdown", value: "What `like` is like." },
        };
      }),
    );
  }
  if (m.method === "workspace/textDocumentContent")
    return respond(m, m.params.uri === "playground://outside/std/list.checker" ? { text: LIBRARY } : null);
  if (m.method === "textDocument/signatureHelp") {
    // The arguments before the cursor, in the call that is open there.
    var call = /\(([^()]*)$/.exec(lines(uri)[m.params.position.line].slice(0, m.params.position.character));
    return respond(m, call && {
      signatures: [
        { label: "call(one)", documentation: "With one.", parameters: [{ label: "one" }] },
        { label: "call(one, two)", documentation: "With two.", parameters: [{ label: "one" }, { label: "two" }] },
      ],
      activeSignature: call[1].split(",").length - 1,
      activeParameter: call[1].split(",").length - 1,
    });
  }
  if (m.method === "textDocument/foldingRange") {
    var open = [];
    var ranges = [];
    lines(uri).forEach(function (line, i) {
      if (/\{\s*$/.test(line)) open.push(i);
      else if (/^\s*\}/.test(line) && open.length > 0) ranges.push({ startLine: open.pop(), endLine: i });
    });
    return respond(m, ranges);
  }
  if (m.method === "textDocument/formatting") {
    if (!/\bwhole\b/.test(documents[uri])) return respond(m, trailing(uri, 0, lines(uri).length));
    var all = { start: { line: 0, character: 0 }, end: { line: lines(uri).length, character: 0 } };
    return respond(m, [{ range: all, newText: documents[uri].replace(/[ \t]+$/gm, "") }]);
  }
  if (m.method === "textDocument/rangeFormatting")
    return respond(m, trailing(uri, m.params.range.start.line, m.params.range.end.line));
  if (m.method === "textDocument/codeAction") {
    var fixes = (m.params.context.diagnostics || []).map(function (d) {
      var change = {};
      change[uri] = [{ range: d.range, newText: "DONE" }];
      return { title: "Replace TODO with DONE", kind: "quickfix", isPreferred: true, edit: { changes: change } };
    });
    return respond(m, fixes);
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
