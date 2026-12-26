import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import { startEngineServer } from "@paidia/remote/testing";

const [dir, engines] = process.argv.slice(2); // the built package, and what `paidia engines` wrote
const server = await startEngineServer({ engines: [engines] });
const pkg = await startPackage(dir, { remote: { url: server.url, ticket: () => server.ticket() } });
try {
  assert.equal((await pkg.run("1\n2")).stdout, "3\n");
} finally {
  await pkg.close();
  await server.close();
}
