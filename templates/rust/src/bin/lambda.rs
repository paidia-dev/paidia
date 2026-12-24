// SPDX-License-Identifier: 0BSD
//! `lambda`, the λ-calculus as a command-line tool: what a site wraps when it
//! has a compiler it cannot port to a browser. The native template
//! (Paidia's native template) runs it on a remote with `paidia worker exec`.
//!
//! ```text
//! lambda check main.lam            # prints diagnostics, exits 1 on an error
//! lambda run main.lam [term…]      # prints the normal form
//! ```
//!
//! Diagnostics are `file:line:column: severity: message`, the shape every
//! compiler prints, with the line and column from 1 and the column in UTF-16
//! units, as an editor counts. `run` applies the program to each `term` given
//! as an argument, then to the text on standard input if there is any.

use std::io::{IsTerminal, Read};
use std::process::ExitCode;

use lambda::lambda::{self as calc, Span, Term};

/// Steps `run` takes before it gives up.
const LIMIT: usize = 1000;

/// Line and column (both from 1, the column in UTF-16 units) of an offset in UTF-16 units.
fn position(source: &str, offset: usize) -> (usize, usize) {
    let (mut line, mut column, mut at) = (1, 1, 0);
    for c in source.chars() {
        if at >= offset {
            break;
        }
        at += c.len_utf16();
        if c == '\n' {
            line += 1;
            column = 1;
        } else {
            column += c.len_utf16();
        }
    }
    (line, column)
}

fn report(file: &str, source: &str, span: Span, severity: &str, message: &str) {
    let (line, column) = position(source, span.from);
    eprintln!("{file}:{line}:{column}: {severity}: {message}");
}

/// The program, or `None` after its error was printed.
fn load(name: &str, source: &str) -> Option<calc::Program> {
    match calc::parse(source) {
        Ok(program) => Some(program),
        Err(e) => {
            report(name, source, e.span, "error", &e.message);
            None
        }
    }
}

fn check(file: &str) -> Result<bool, String> {
    let source = std::fs::read_to_string(file).map_err(|e| format!("{file}: {e}"))?;
    let Some(program) = load(file, &source) else { return Ok(false) };
    for (name, span) in calc::unbound(&program) {
        report(file, &source, span, "warning", &format!("{name} is free: it is not bound or defined"));
    }
    Ok(true)
}

fn run(file: &str, terms: &[String]) -> Result<bool, String> {
    let source = std::fs::read_to_string(file).map_err(|e| format!("{file}: {e}"))?;
    let Some(program) = load(file, &source) else { return Ok(false) };
    let Some(mut t) = calc::expand(&program) else {
        println!("No term to evaluate.");
        return Ok(true);
    };
    let mut inputs: Vec<(String, String)> =
        terms.iter().enumerate().map(|(i, s)| (format!("argument {}", i + 1), s.clone())).collect();
    if !std::io::stdin().is_terminal() {
        let mut text = String::new();
        std::io::stdin().read_to_string(&mut text).map_err(|e| format!("stdin: {e}"))?;
        if !text.trim().is_empty() {
            inputs.push(("stdin".into(), text));
        }
    }
    for (name, text) in inputs {
        let Some(argument) = load(&name, &text).and_then(|p| calc::expand(&p)) else {
            return Ok(false);
        };
        t = Term::App { fun: Box::new(t), arg: Box::new(argument), span: Span { from: 0, to: 0 } };
    }
    for _ in 0..LIMIT {
        match calc::step(&t) {
            Some(next) => t = next,
            None => {
                println!("{}", calc::show(&t));
                return Ok(true);
            }
        }
    }
    eprintln!("{file}: error: no normal form within {LIMIT} steps");
    Ok(false)
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.as_slice() {
        [command, file] if command == "check" => check(file),
        [command, file, terms @ ..] if command == "run" => run(file, terms),
        _ => {
            eprintln!("usage: lambda check <file> | lambda run <file> [term…]");
            return ExitCode::from(2);
        }
    };
    match result {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::from(1),
        Err(message) => {
            eprintln!("lambda: {message}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn positions_count_lines_and_utf16_units() {
        assert_eq!(position("id = \\x. x;\nid y", 15), (2, 4));
        // 𝕏 is two UTF-16 units.
        assert_eq!(position("𝕏 y", 3), (1, 4));
        assert_eq!(position("", 0), (1, 1));
    }
}
