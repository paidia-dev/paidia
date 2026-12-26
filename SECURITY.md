# Reporting a security hole

Report it in private, never in a public issue: press
[Report a vulnerability](https://github.com/paidia-dev/paidia/security/advisories/new) on this repository's page on
GitHub. You need a GitHub account. Only the maintainers and you can read the report. A hole in a ready-made language package goes
to [the languages' repository](https://github.com/paidia-dev/languages/security/advisories/new) in the same way; if you are
not sure which it is, report it here.

## What to write

- What a program, a language package, a page's text or a visitor can do that it should not.
- The steps, or a small page or package that shows it.
- The browser or the server, and the version or commit you used.

## What counts

- **A way out of the frame:** a program or a language package reads or changes the page around it, its cookies or its storage,
  or reaches the network where the site did not allow it.
- **A run nobody asked for:** code runs on load, from a link or from stored text, without the reader's press or the site's `autorun`.
- **Text that leaves the browser untold:** what a reader typed goes to a server that no control named.
- **A way around a check:** a changed file from a CDN runs, or output is drawn as markup.
- **On a remote:** a program leaves its jail, reads another session, or uses more than its limits.
- **In the tools:** a package or a page's text makes `paidia` write or run something it should not.

Known and accepted limits are under [Residual risks](docs/sandbox.md#residual-risks). A program that keeps its own worker
busy, or a switch of the `sandbox` setting that does what its text says, is no hole.

## What happens then

The maintainers answer in the report, where you can follow the mend and try it. It is published once a mended version is out, with
your name if you want it there. A mend goes into `main` and the newest release; older releases get none.
