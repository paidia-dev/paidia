/**
 * `node tests/test-server.ts <dir> <port> <full|none|site> [base]`: a server of playwright.config.ts, as
 * `paidia test-server` starts one, without what else the command imports, so that a change to a build
 * tool runs no browser test again (modules/dev/e2e.nix).
 */
import { type Mode, startTestServer } from "../packages/testing/serve.ts";

const [dir = "", port, mode, base] = process.argv.slice(2);
await startTestServer({
  dir,
  port: Number(port),
  mode: mode as Mode,
  ...(base === undefined ? {} : { base }),
});
