#!/usr/bin/env node
// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `native-cli.ts worker exec|lsp …`: the native workers of `paidia worker`
 * (./cli.ts) as a program of their own, with nothing else behind it. A remote's
 * engines name it as the worker's command, so that a jail's closure holds this
 * file and what it imports (the protocol layer and the worker library), not
 * the build tools. docs/plan.md D99.
 */
import { runExec } from "./native-exec.ts";
import { runLsp } from "./native-lsp.ts";

const [, , kind, which, ...rest] = process.argv;
if (kind === "worker" && which === "exec") process.exit(await runExec(rest));
else if (kind === "worker" && which === "lsp") process.exit(await runLsp(rest));
console.error("usage: native-cli.ts worker exec|lsp <package-dir> <worker> …");
process.exit(2);
