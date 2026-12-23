#!/usr/bin/env python3
"""PreToolUse(Bash, Write): refuse a command that could stop programs it did not start.

`kill -- -$(ps -o pgid= $(cat server.pid))` looks like it stops one server.
With no such file `ps` lists every process of the user that has no terminal,
each number becomes a target, and the desktop ends with everything unsaved.
So a command names what it stops by one number that it kept, and this hook
denies the rest:

- `pkill`, `killall` and `skill`: they stop whatever matches;
- `kill` of a process group or of everything (`-1`, `0`, `-<number>`);
- `kill` of what a command works out (`kill $(...)` without quotes, backticks,
  `xargs kill`), or of a variable filled by a search (`P=$(pgrep x)`).

What passes: a number, a job (`%1`, `$!`, `$(jobs -p)`), a variable, and
`"$(cat server.pid)"` in double quotes, which is one word: an empty or a long
one is an error, not a list of targets. `kill -0` and `kill -l` stop nothing.

It judges what a line runs (with the resolver outward-guard.py uses), a
`trap`, and a shell script written by a heredoc or by Write; not a program
that sends signals itself. Without a resolver, or on a line that cannot be
parsed, a coarse scan decides. It exits 0 always; an unreadable payload
passes. test_hooks.py beside it pins the cases.
"""

import importlib.util
import json
import pathlib
import re
import sys

sys.dont_write_bytecode = True

BY_NAME = {"pkill", "killall", "skill"}
SEARCHES = r"(?:ps|pgrep|pidof|lsof|fuser|ss|netstat|rg|grep|awk)\b"
# One target that is one process, or nothing.
ONE = re.compile(r'(?:[1-9]\d+|%\S+|\$!|\$\w+|\$\{\w+\}|\$\((?:cat|<) ?[^\s()|;&]+\))')
HEREDOC = re.compile(r"([^\n]*)<<-?\s*(['\"]?)(\w+)\2([^\n]*)\n(.*?)\n[ \t]*\3[ \t]*(?=\n|$)", re.S)
SHELL_LINE = re.compile(r"(?:^|[\s;&|/])(?:ba|z|da)?sh\b|\.(?:ba|z)?sh\b")
SHEBANG = re.compile(r"#![^\n]*\b(?:ba|z|da)?sh\b")
COARSE = re.compile(r"(?:^|[\n;&|(])\s*(?:pkill|killall|skill|kill\s[^\n;]*(?:\$\((?!cat\b)|`|\s-1\b|--\s+-))")

ADVICE = (
    "Stop only what you started, by the number you kept: `server & echo $! > server.pid`, "
    'then `kill "$(cat server.pid)"`, with the quotes; or give it an end with `timeout`'
)


def load_resolver():
    """outward-guard.py's resolver, which is the machine's git guard."""
    path = pathlib.Path(__file__).resolve().parent / "outward-guard.py"
    spec = importlib.util.spec_from_file_location("outward_guard", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.load_resolver()


def targets_of(args):
    """The targets of `kill`, or None when it stops nothing (`-0`, `-l`)."""
    j = 0
    while j < len(args):
        token = args[j]
        if token == "--":
            j += 1
            break
        if token in ("-l", "-L", "-V", "--list", "--table", "--version", "--help", "-0"):
            return None
        if token in ("-s", "-n", "--signal"):
            if args[j + 1 : j + 2] == ["0"]:
                return None
            j += 2
            continue
        # The first `-9` or `-TERM` is the signal, a later one a group.
        if j == 0 and re.fullmatch(r"-(?:\d+|[A-Z][A-Z0-9+-]*|[a-z]{3,})", token) and len(args) > 1:
            j += 1
            continue
        break
    return args[j:]


def kill_reason(args, text):
    targets = targets_of(args)
    if targets is None:
        return None
    if not targets:
        return "this `kill` takes its targets from another command's output"
    for target, following in zip(targets, [*targets[1:], ""]):
        if re.match(r"\d*>|[<>]", target) or (target.isdigit() and following.startswith(">")):
            break  # a redirection, `2>` as two words: the targets are over
        if target.startswith("-") or target in ("0", "1"):
            return f"`kill {target}` stops a whole group, or everything"
        if not ONE.fullmatch(target):
            return f"what `kill {target}` stops is worked out by a command, and may be many programs"
        name = re.fullmatch(r"\$\{?(\w+)\}?", target)
        if name and re.search(
            rf"(?:\b{name[1]}=[\"']?[$`]|\bfor\s+{name[1]}\s+in\b)[^\n;]*?(?<![\w/.-]){SEARCHES}|\bread\s+(?:-r\s+)?{name[1]}\b", text
        ):
            return f"`{target}` comes from a search, and may be somebody else's program"
    return None


def verdict(text, guard, depth=0):
    # The shell's own jobs, which `kill` may have as they are.
    text = re.sub(r"\"?\$\(jobs -p\)\"?", "%1", text)
    for before, _, _, after, body in HEREDOC.findall(text) if depth < 4 else ():
        if SHELL_LINE.search(before + after) or SHEBANG.match(body.lstrip()):
            reason = verdict(body, guard, depth + 1)
            if reason:
                return reason
    found = guard.commands(text) if guard else None
    if found is None:
        found_coarse = COARSE.search(HEREDOC.sub(r"\1", text))
        return "it seems to stop programs by a name or a list (it could not be parsed)" if found_coarse else None
    for program, args in found:
        if program == "trap" and args and depth < 4:
            reason = verdict(args[0], guard, depth + 1)
            if reason:
                return reason
        if program.endswith(".sh"):
            # A wrapper that runs its arguments.
            at = next((i for i, a in enumerate(args) if a in BY_NAME or a == "kill"), None)
            if at is not None:
                program, args = args[at], args[at + 1 :]
        if program in BY_NAME:
            return f"`{program}` stops every program that matches, also ones you did not start"
        reason = kill_reason(args, text) if program == "kill" else None
        if reason:
            return reason
    return None


def script_of(payload):
    """The shell text a tool call runs or writes, or None."""
    tool, given = payload.get("tool_name"), payload.get("tool_input", {})
    if tool == "Bash":
        return given.get("command")
    if tool == "Write":
        path, content = given.get("file_path"), given.get("content")
        if isinstance(path, str) and isinstance(content, str) and (path.endswith(".sh") or SHEBANG.match(content)):
            return content
    return None


def main():
    try:
        text = script_of(json.load(sys.stdin))
    except Exception:
        return 0
    if not isinstance(text, str) or "kill" not in text:
        return 0
    try:
        guard = load_resolver()
    except Exception:
        guard = None
    try:
        reason = verdict(text, guard)
    except Exception as error:
        reason = f"stop-guard.py could not check this command ({type(error).__name__}: {error})"
    if not reason:
        return 0
    json.dump(
        {
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": f"{reason}. {ADVICE} (stop-guard.py).",
            }
        },
        sys.stdout,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
