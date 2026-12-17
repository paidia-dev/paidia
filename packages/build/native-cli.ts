#!/usr/bin/env node
// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `native-cli.ts worker exec|lsp …`: the native workers of `paidia worker`
 * (./cli.ts) as a program of their own, with nothing else behind it. A remote's
 * engines name it as the worker's command, so that a jail's closure holds this
 * file and what it imports (the two rows, the table's reader, the protocol layer
 * and the worker library), not the build tools. docs/plan.md D99.
 */
import { dispatch } from "./cli-table.ts";
import { WORKER_EXEC, WORKER_LSP } from "./worker-commands.ts";

process.exit(
  await dispatch([WORKER_EXEC, WORKER_LSP], process.argv.slice(2), {
    out: (text) => console.log(text),
    err: (text) => console.error(text),
  }),
);
