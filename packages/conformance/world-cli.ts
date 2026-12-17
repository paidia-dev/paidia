#!/usr/bin/env node
/**
 * `world-cli.ts worker world <package-dir> <worker>`: the hosted world of
 * `paidia worker world` (../build/cli.ts) as a program of its own, with
 * nothing else behind it. A remote's engines name it as the hosted command
 * (`paidia engines --cli`), so that a jail's closure holds this file, the
 * row it reads (../build/worker-commands.ts, ../build/cli-table.ts) and what
 * the row imports, and not the build tools with their npm packages.
 */
import { dispatch } from "../build/cli-table.ts";
import { WORKER_WORLD } from "../build/worker-commands.ts";

process.exit(
  await dispatch([WORKER_WORLD], process.argv.slice(2), {
    out: (text) => console.log(text),
    err: (text) => console.error(text),
  }),
);
