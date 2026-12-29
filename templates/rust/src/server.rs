// SPDX-License-Identifier: 0BSD
//! The λ-calculus's server: LSP for the editor and five outputs, by hand
//! (protocol §3–§5). `Server::handle` takes one JSON-RPC message
//! and returns the messages to send, in order: no I/O, so `cargo test`
//! drives it as the host would.
//!
//! Requests are answered at once, one after another, so a `$/cancelRequest`
//! always comes after its answer and is ignored. A server whose requests take
//! long gives them a worker of its own, which the host restarts on a timeout.

use std::collections::HashMap;

use serde_json::{Value, json};

use crate::lambda::{self, ParseError, Program, Span, Term};

const NAME: &str = "lambda-template-rust";
const PROTOCOL_VERSION: u32 = 1;
/// Steps before a reduction gives up: the default of `run`'s parameter in `source.json`.
const LIMIT: u64 = 1000;
const STEPS: usize = 50;

const METHOD_NOT_FOUND: i64 = -32601;
const INVALID_PARAMS: i64 = -32602;
const SERVER_NOT_INITIALIZED: i64 = -32002;

struct Document {
    version: i64,
    text: String,
}

#[derive(Default)]
pub struct Server {
    documents: HashMap<String, Document>,
    initialized: bool,
}

type Answer = Result<Value, (i64, String)>;

/// LSP positions (line, UTF-16 column) for offsets in UTF-16 units, and back.
struct Lines {
    starts: Vec<usize>,
    length: usize,
}

impl Lines {
    fn new(text: &str) -> Lines {
        let mut starts = vec![0];
        let mut at = 0;
        for c in text.chars() {
            at += c.len_utf16();
            if c == '\n' {
                starts.push(at);
            }
        }
        Lines { starts, length: at }
    }

    fn position(&self, offset: usize) -> Value {
        let line = self.starts.partition_point(|&s| s <= offset).saturating_sub(1);
        json!({ "line": line, "character": offset - self.starts[line] })
    }

    fn offset(&self, position: &Value) -> usize {
        let line = position["line"].as_u64().unwrap_or(0) as usize;
        let character = position["character"].as_u64().unwrap_or(0) as usize;
        self.starts.get(line).map_or(self.length, |s| s + character)
    }

    fn range(&self, span: Span) -> Value {
        json!({ "start": self.position(span.from), "end": self.position(span.to) })
    }
}

fn code(text: String) -> Value {
    json!({ "kind": "application/vnd.playground.code+json", "data": { "language": NAME, "text": text } })
}

fn plain(text: &str) -> Value {
    json!({ "kind": "text/plain", "data": text })
}

fn done(status: &str, items: Vec<Value>) -> Value {
    json!({ "status": status, "items": items })
}

fn failure(lines: &Lines, error: &ParseError) -> Value {
    let diagnostic = json!({ "range": lines.range(error.span), "severity": 1, "message": error.message });
    done("error", vec![json!({
        "kind": "application/vnd.playground.diagnostics+json",
        "data": [diagnostic],
    })])
}

fn tree(t: &Term, lines: &Lines) -> Value {
    let range = lines.range(t.span());
    match t {
        Term::Var { name, .. } => json!({ "label": name, "range": range }),
        Term::Lam { param, body, .. } => {
            json!({ "label": format!("λ{param}"), "range": range, "children": [tree(body, lines)] })
        }
        Term::App { fun, arg, .. } => json!({
            "label": "apply", "range": range, "children": [tree(fun, lines), tree(arg, lines)],
        }),
    }
}

fn graph(t: &Term) -> Value {
    fn walk(t: &Term, nodes: &mut Vec<Value>, edges: &mut Vec<Value>) -> String {
        let id = format!("n{}", nodes.len());
        let (label, kind) = match t {
            Term::Var { name, .. } => (name.clone(), "var"),
            Term::Lam { param, .. } => (format!("λ{param}"), "lam"),
            Term::App { .. } => ("@".to_string(), "app"),
        };
        nodes.push(json!({ "id": id, "label": label, "kind": kind }));
        match t {
            Term::Lam { body, .. } => {
                let to = walk(body, nodes, edges);
                edges.push(json!({ "from": id, "to": to }));
            }
            Term::App { fun, arg, .. } => {
                let to = walk(fun, nodes, edges);
                edges.push(json!({ "from": id, "to": to, "label": "fun" }));
                let to = walk(arg, nodes, edges);
                edges.push(json!({ "from": id, "to": to, "label": "arg" }));
            }
            Term::Var { .. } => {}
        }
        id
    }
    let (mut nodes, mut edges) = (Vec::new(), Vec::new());
    walk(t, &mut nodes, &mut edges);
    json!({ "nodes": nodes, "edges": edges, "layout": "tree" })
}

fn notification(method: &str, params: Value) -> String {
    json!({ "jsonrpc": "2.0", "method": method, "params": params }).to_string()
}

impl Server {
    /// One message in, the messages to send out.
    pub fn handle(&mut self, message: &str) -> Vec<String> {
        let mut out = Vec::new();
        let Ok(message) = serde_json::from_str::<Value>(message) else {
            return out;
        };
        let params = &message["params"];
        match (message["method"].as_str(), message.get("id")) {
            (Some(method), Some(id)) => {
                let answer = match self.request(method, params, id, &mut out) {
                    Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
                    Err((code, text)) => json!({
                        "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": text },
                    }),
                };
                out.push(answer.to_string());
            }
            (Some(method), None) => self.notification(method, params, &mut out),
            // A response: this server sends no requests.
            _ => {}
        }
        out
    }

    fn document(&self, params: &Value) -> Result<&Document, (i64, String)> {
        let uri = params["textDocument"]["uri"].as_str().unwrap_or_default();
        self.documents
            .get(uri)
            .ok_or_else(|| (INVALID_PARAMS, format!("no open document {uri}")))
    }

    fn publish(&self, uri: &str, out: &mut Vec<String>) {
        let Some(document) = self.documents.get(uri) else { return };
        let lines = Lines::new(&document.text);
        let diagnostics: Vec<Value> = match lambda::parse(&document.text) {
            Err(e) => vec![json!({
                "range": lines.range(e.span), "severity": 1, "message": e.message, "source": NAME,
            })],
            Ok(program) => lambda::unbound(&program)
                .into_iter()
                .map(|(name, span)| json!({
                    "range": lines.range(span),
                    "severity": 2,
                    "message": format!("{name} is free: it is not bound or defined"),
                    "source": NAME,
                }))
                .collect(),
        };
        let params = json!({ "uri": uri, "version": document.version, "diagnostics": diagnostics });
        out.push(notification("textDocument/publishDiagnostics", params));
    }

    fn notification(&mut self, method: &str, params: &Value, out: &mut Vec<String>) {
        let document = &params["textDocument"];
        let uri = document["uri"].as_str().unwrap_or_default().to_string();
        match method {
            "textDocument/didOpen" => {
                let text = document["text"].as_str().unwrap_or_default().to_string();
                let version = document["version"].as_i64().unwrap_or(0);
                self.documents.insert(uri.clone(), Document { version, text });
                self.publish(&uri, out);
            }
            // Full sync (`textDocumentSync: 1`): the last change is the whole text.
            "textDocument/didChange" => {
                let text = params["contentChanges"].as_array().and_then(|c| c.last());
                let text = text.and_then(|c| c["text"].as_str());
                let (Some(old), Some(text)) = (self.documents.get_mut(&uri), text) else { return };
                old.version = document["version"].as_i64().unwrap_or(old.version + 1);
                old.text = text.to_string();
                self.publish(&uri, out);
            }
            "textDocument/didClose" => {
                self.documents.remove(&uri);
            }
            _ => {}
        }
    }

    fn request(&mut self, method: &str, params: &Value, id: &Value, out: &mut Vec<String>) -> Answer {
        if method == "initialize" {
            self.initialized = true;
            return Ok(json!({
                "capabilities": {
                    "textDocumentSync": 1,
                    "hoverProvider": true,
                    "completionProvider": {},
                    "experimental": { "playground": { "version": PROTOCOL_VERSION } },
                },
                "serverInfo": { "name": NAME, "version": env!("CARGO_PKG_VERSION") },
            }));
        }
        if !self.initialized {
            return Err((SERVER_NOT_INITIALIZED, "not initialized".into()));
        }
        match method {
            "shutdown" | "playground/reset" => Ok(Value::Null),
            "textDocument/hover" => self.hover(params),
            "textDocument/completion" => self.completion(params),
            "playground/produce" => self.produce(params, id, out),
            _ => Err((METHOD_NOT_FOUND, format!("unknown method {method}"))),
        }
    }

    fn hover(&self, params: &Value) -> Answer {
        let document = self.document(params)?;
        let Ok(program) = lambda::parse(&document.text) else { return Ok(Value::Null) };
        let offset = Lines::new(&document.text).offset(&params["position"]);
        Ok(match program.terms().find_map(|t| lambda::at(t, offset, offset)) {
            Some(sub) => {
                let value = format!("`{}`\n\nde Bruijn: `{}`", lambda::show(sub), lambda::de_bruijn(sub));
                json!({ "contents": { "kind": "markdown", "value": value } })
            }
            None => Value::Null,
        })
    }

    fn completion(&self, params: &Value) -> Answer {
        let document = self.document(params)?;
        let program = lambda::parse(&document.text).unwrap_or_default();
        let mut items: Vec<Value> = program
            .definitions
            .iter()
            .map(|d| json!({ "label": d.name, "kind": 6, "detail": "definition" }))
            .collect();
        // A snippet: the variable is selected, and Tab goes on to the body.
        items.push(json!({
            "label": "λ",
            "kind": 14,
            "detail": "abstraction",
            "insertText": "λ${1:x}. $0",
            "insertTextFormat": 2,
        }));
        Ok(Value::Array(items))
    }

    fn produce(&self, params: &Value, id: &Value, out: &mut Vec<String>) -> Answer {
        let document = self.document(params)?;
        // The text that comes with the run, or the open document's (protocol §5.2).
        let text = params["textDocument"]["text"].as_str().unwrap_or(&document.text);
        let lines = Lines::new(text);
        let program = match lambda::parse(text) {
            Ok(program) => program,
            Err(e) => return Ok(failure(&lines, &e)),
        };
        let output = params["output"].as_str().unwrap_or_default();
        Ok(match output {
            // The page has checked it against `source.json`; one that knows no parameters sends none.
            "run" => run(&program, params["args"]["steps"].as_u64().unwrap_or(LIMIT)),
            "steps" => {
                // Each step is sent as it comes, as `playground/items`.
                let mut emit = |items: Vec<Value>| {
                    out.push(notification("playground/items", json!({ "request": id, "items": items })));
                };
                steps(&program, &mut emit)
            }
            "debruijn" => {
                let items = lambda::expand(&program).map(|t| code(lambda::de_bruijn(&t)));
                done("ok", items.into_iter().collect())
            }
            "tree" => {
                let range = &params["range"];
                let (from, to) = if range.is_object() {
                    (lines.offset(&range["start"]), lines.offset(&range["end"]))
                } else {
                    (0, 0)
                };
                let sub = program.terms().find_map(|t| lambda::at(t, from, to));
                match sub.or(program.main.as_ref()) {
                    Some(t) => done("ok", vec![json!({
                        "kind": "application/vnd.playground.tree+json", "data": tree(t, &lines),
                    })]),
                    None => done("ok", vec![plain("No term here.\n")]),
                }
            }
            "graph" => match lambda::expand(&program) {
                Some(t) => done("ok", vec![json!({
                    "kind": "application/vnd.playground.graph+json", "data": graph(&t),
                })]),
                None => done("ok", vec![plain("No term to draw.\n")]),
            },
            _ => return Err((INVALID_PARAMS, format!("no output {output}"))),
        })
    }
}

fn run(program: &Program, limit: u64) -> Value {
    let Some(mut t) = lambda::expand(program) else {
        return done("ok", vec![plain("No term to evaluate.\n")]);
    };
    for _ in 0..limit {
        match lambda::step(&t) {
            Some(next) => t = next,
            None => return done("ok", vec![code(lambda::show(&t))]),
        }
    }
    done("error", vec![plain(&format!("No normal form within {limit} steps.\n"))])
}

fn steps(program: &Program, emit: &mut dyn FnMut(Vec<Value>)) -> Value {
    let Some(mut t) = lambda::expand(program) else { return json!({ "status": "ok" }) };
    emit(vec![code(lambda::show(&t))]);
    for _ in 0..STEPS {
        match lambda::step(&t) {
            Some(next) => t = next,
            None => return json!({ "status": "ok" }),
        }
        emit(vec![code(format!("→ {}", lambda::show(&t)))]);
    }
    if lambda::step(&t).is_none() {
        return json!({ "status": "ok" });
    }
    done("ok", vec![plain(&format!("… ({STEPS} steps shown)\n"))])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exchange(server: &mut Server, message: Value) -> Vec<Value> {
        let out = server.handle(&message.to_string());
        out.iter().map(|m| serde_json::from_str(m).unwrap()).collect()
    }

    fn started(text: &str) -> Server {
        let mut server = Server::default();
        exchange(&mut server, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }));
        exchange(&mut server, json!({
            "jsonrpc": "2.0", "method": "textDocument/didOpen",
            "params": { "textDocument": { "uri": "a.lam", "languageId": NAME, "version": 1, "text": text } },
        }));
        server
    }

    fn produce(server: &mut Server, output: &str) -> Vec<Value> {
        exchange(server, json!({
            "jsonrpc": "2.0", "id": 2, "method": "playground/produce",
            "params": { "output": output, "textDocument": { "uri": "a.lam" }, "trigger": "run" },
        }))
    }

    #[test]
    fn a_text_that_comes_with_the_run_is_what_runs() {
        let mut server = started("\\x. x");
        let out = exchange(&mut server, json!({
            "jsonrpc": "2.0", "id": 2, "method": "playground/produce",
            "params": {
                "output": "run", "trigger": "run",
                "textDocument": { "uri": "a.lam", "text": "\\y. y y", "firstLine": 0 },
            },
        }));
        assert_eq!(out[0]["result"]["items"][0]["data"]["text"], "λy. y y");
    }

    #[test]
    fn requests_before_initialize_fail() {
        let mut server = Server::default();
        let out = exchange(&mut server, json!({ "jsonrpc": "2.0", "id": 1, "method": "shutdown" }));
        assert_eq!(out[0]["error"]["code"], SERVER_NOT_INITIALIZED);
    }

    #[test]
    fn opening_publishes_diagnostics() {
        let mut server = Server::default();
        exchange(&mut server, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize" }));
        let out = exchange(&mut server, json!({
            "jsonrpc": "2.0", "method": "textDocument/didOpen",
            "params": { "textDocument": { "uri": "a.lam", "version": 3, "text": "\\x x" } },
        }));
        assert_eq!(out[0]["method"], "textDocument/publishDiagnostics");
        assert_eq!(out[0]["params"]["version"], 3);
        let range = &out[0]["params"]["diagnostics"][0]["range"];
        assert_eq!(range["start"], json!({ "line": 0, "character": 3 }));
    }

    #[test]
    fn run_prints_the_normal_form() {
        let mut server = started("id = \\x. x;\ntwo = \\f. \\x. f (f x);\ntwo id");
        let out = produce(&mut server, "run");
        assert_eq!(out[0]["result"]["status"], "ok");
        assert_eq!(out[0]["result"]["items"][0]["data"]["text"], "λx. x");
    }

    #[test]
    fn run_takes_the_limit_that_the_page_sets() {
        let mut server = started("(\\x. x) ((\\x. x) y)");
        let out = exchange(&mut server, json!({
            "jsonrpc": "2.0", "id": 2, "method": "playground/produce",
            "params": {
                "output": "run", "textDocument": { "uri": "a.lam" }, "trigger": "run",
                "args": { "steps": 1 },
            },
        }));
        assert_eq!(out[0]["result"]["items"][0]["data"], "No normal form within 1 steps.\n");
    }

    #[test]
    fn a_change_output_of_a_document_that_does_not_parse_is_an_error() {
        let mut server = started("\\x x");
        let result = &produce(&mut server, "debruijn")[0]["result"];
        assert_eq!(result["status"], "error");
        assert_eq!(result["items"][0]["kind"], "application/vnd.playground.diagnostics+json");
    }

    #[test]
    fn steps_stream_before_the_answer() {
        let mut server = started("(\\x. x) y");
        let out = produce(&mut server, "steps");
        assert_eq!(out.len(), 3);
        assert_eq!(out[0]["method"], "playground/items");
        assert_eq!(out[0]["params"]["request"], 2);
        assert_eq!(out[1]["params"]["items"][0]["data"]["text"], "→ y");
        assert_eq!(out[2]["result"]["status"], "ok");
    }

    #[test]
    fn hover_names_the_subterm() {
        let mut server = started("(\\x. x) y");
        let out = exchange(&mut server, json!({
            "jsonrpc": "2.0", "id": 3, "method": "textDocument/hover",
            "params": { "textDocument": { "uri": "a.lam" }, "position": { "line": 0, "character": 8 } },
        }));
        assert_eq!(out[0]["result"]["contents"]["value"], "`y`\n\nde Bruijn: `y`");
    }

    #[test]
    fn positions_after_astral_characters() {
        let lines = Lines::new("-- 𝕏\nab");
        assert_eq!(lines.position(7), json!({ "line": 1, "character": 1 }));
        assert_eq!(lines.offset(&json!({ "line": 1, "character": 1 })), 7);
    }
}
