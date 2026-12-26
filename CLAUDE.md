@AGENTS.md

<!-- Claude Code reads CLAUDE.md, and AGENTS.md only when no CLAUDE.md exists; importing it
here is the documented pattern (code.claude.com/docs/en/memory, checked 2026-12-26). Below:
what only Claude Code uses. -->

## Claude Code

- **Rules** in `.claude/rules/` load when you read or edit a matching file: `writing.md`
  (every Markdown file), `printed.md` (what a command prints, and its sources), `nix.md`,
  `typescript.md`, `protocol.md`, `sandbox.md`, `tests.md`, `claude-infra.md` (this setup).
- **Skills**: `new-language` makes a language playable (also usable from a language's own
  project, copied there).
- **Hooks** (`.claude/settings.json`): each edited file is formatted with treefmt; commands
  that reach outside the machine (push, bookmarks, deploys) ask first; one that could stop
  programs it did not start (`pkill`, a group, a computed list) is refused. The machine adds
  its own jj hooks (snapshot before nix, signing, git-write guard).
- **Memory** is Claude Code's auto memory; its directory is set per machine in
  `.claude/settings.local.json` (not committed).
- **Before ending a turn with changes:** `check` passed, the work committed in themes, and
  every text the change made wrong updated.
