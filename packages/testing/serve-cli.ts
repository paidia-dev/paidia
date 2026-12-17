#!/usr/bin/env node
/**
 * The bin `paidia-test-server` of `@paidia/core`: `serve.ts`'s command in a file of its own,
 * which no module imports, so the build keeps its first line.
 *
 *   paidia-test-server <dir> <port> <full|none|site> [base]
 */
import { serveCommand } from "./serve.ts";

// Run, not imported: the guard keeps the module free of effects on import (`side-effects.ts`).
if (import.meta.main) await serveCommand(process.argv.slice(2));
