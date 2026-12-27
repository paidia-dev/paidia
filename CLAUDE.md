@AGENTS.md

<!-- Claude Code reads CLAUDE.md, and AGENTS.md only when no CLAUDE.md exists; importing it
here is the documented pattern (code.claude.com/docs/en/memory, checked 2026-12-26). Below:
what only Claude Code uses. -->

## Claude Code

- **Rules** in `.claude/rules/` load by themselves when you read or edit a file they cover (AGENTS.md,
  "Rules by area"). An edit through `sed` or a script loads none: read the rule first.
- **Skills**: `new-language` makes a language playable (also usable from a language's own
  project, copied there); `update-framework` moves everything to its newest version and adapts the code.
- **Hooks** (`.claude/settings.json`): each edited file is formatted with treefmt; commands
  that reach outside the machine (push, bookmarks, deploys) ask first; one that could stop
  programs it did not start (`pkill`, a group, a computed list) is refused. The machine adds
  its own jj hooks (snapshot before nix, signing, git-write guard).
- **Memory** is Claude Code's auto memory; its directory is set per machine in
  `.claude/settings.local.json` (not committed).
- **Before you say that the work is done:** `check` passed on it, it is committed in themes, and every text that it
  made wrong is mended. If you stop earlier, say what is not committed or not checked.
