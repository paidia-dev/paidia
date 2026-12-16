---
audience: sites
kind: feature
---

A playground takes the option `session`, a name under which an output that keeps a session
continues from run to run; a feature answers a worker's question during a run with
`host.run.serve()`.

The attribute `session="nb"` puts the playgrounds of a page that share the name in one
environment of the language's worker, in the order the reader runs them, for the outputs that
declare `session`. A chip at the end of the toolbar says how many runs the session had, which
run this playground's result is and whether its code changed since, with Reset session. A
timeout or a crash ends the session; the chip says why, with Run all again. With `depends-on`,
the cells of the session that a cell builds on run first. Foreign code (a share link) runs in an
environment of its own. A fence gives `session` only where the site's build allows it
(`allow: ["session"]`); `upgrade()` never reads it. The controls `reset-session` and
`rerun-session` (`command="--reset-session"`, `command="--rerun-session"`),
`feature("session").reset({ rerun? })` and `snapshot.session`. A playground without `session`
no longer sends `playground/reset` on Reset, so it ends no other playground's session. `serve()` of `@paidia/worker` hands a run `ctx.session` and the run's text
as its document, and `reset` and `release` the session names; the echo fixture and the
conformance kit check an output that keeps a session. A page without `session` downloads none
of it.
