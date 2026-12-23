#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
/** `paidia-remote`: the program of ./commands.ts, which the NixOS module runs (docs/remote.md). */
import { run } from "./commands.ts";

// Output that nobody reads any more ends nothing: a remote whose log went with the program that
// started it still lets its sessions finish, and ends their engines.
for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {});

process.exit(
  await run(process.argv.slice(2), {
    out: (text) => process.stdout.write(`${text}\n`),
    err: (text) => process.stderr.write(`${text}\n`),
  }),
);
