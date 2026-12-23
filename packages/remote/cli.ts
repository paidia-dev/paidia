#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `node packages/remote/cli.ts <engines-dir>… --sandbox bubblewrap|unsafe-process
 * --origin <origin>… [--listen <host:port>]`: a remote over directories of
 * engines (`paidia engines`), the process the NixOS module runs
 * (docs/plan.md D71, docs/remote.md). `paidia serve --engines` does the
 * same beside a built directory; this one needs no build package.
 *
 *   --sandbox bubblewrap   the jail: needs `--seccomp <file>`, `--landlock
 *                          <file>` and a delegated cgroup; listens wherever
 *                          `--listen` says
 *   --sandbox unsafe-process   a plain process, for tests: loopback only, a
 *                          ticket secret made at start and printed once on
 *                          stdout (`secret <hex>`), a loopback `Host`
 *   --bwrap <path>  --cgroup <dir>   the program, the cgroup for jails
 *   --landlock <file>   the Landlock launcher (default `$PAIDIA_LANDLOCK`):
 *                          on a kernel without Landlock the remote says so
 *                          once and jails run without it
 *   --ticket-secret-file <file>   the ticket secret: at least 32 bytes as hex (one
 *                          optional newline); tickets are then required
 *                          unless `--tickets optional`
 *   --trusted-proxy <cidr>…   whose `X-Forwarded-For` is believed
 *   --public-url <url>   where readers reach it (a ticket's audience)
 *   --limits-file <file>   `RemoteLimits`' fields as JSON, checked at start
 *                          (./limits.ts, docs/remote.md)
 *   --mount <path>…   where a jail may mount its closure from (default
 *                          the Nix store): absolute, no symlink; checked at start
 *   --control <socket>   the control socket (mode 0600) `paidia remote
 *                          status|drain|resume` talks to
 *   --maintenance   start refusing new sessions (4503 `maintenance`)
 */
import { parseArgs } from "node:util";
import { listen } from "./listen.ts";
import { readLimits, readSecretFile, sandboxFromFlags } from "./sandboxes.ts";

const USAGE =
  "usage: cli.ts <engines-dir>… --sandbox bubblewrap|unsafe-process [--seccomp <file>] [--bwrap <path>] [--cgroup <dir>] [--landlock <file>] [--origin <origin>]… [--listen <host:port>] [--ticket-secret-file <file>] [--tickets required|optional] [--trusted-proxy <cidr>]… [--public-url <url>] [--limits-file <file>] [--mount <path>]… [--control <socket>] [--maintenance]";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    sandbox: { type: "string" },
    "unsafe-process": { type: "boolean" },
    seccomp: { type: "string" },
    bwrap: { type: "string" },
    cgroup: { type: "string" },
    landlock: { type: "string" },
    origin: { type: "string", multiple: true },
    listen: { type: "string" },
    "ticket-secret-file": { type: "string" },
    tickets: { type: "string" },
    "trusted-proxy": { type: "string", multiple: true },
    "public-url": { type: "string" },
    "limits-file": { type: "string" },
    mount: { type: "string", multiple: true },
    control: { type: "string" },
    maintenance: { type: "boolean" },
  },
});
const sandboxName = values.sandbox ?? (values["unsafe-process"] ? "unsafe-process" : undefined);
const at = (values.listen ?? "127.0.0.1:0").match(/^(.*):(\d+)$/);
if (
  positionals.length === 0 ||
  !sandboxName ||
  !at ||
  (values.tickets !== undefined && values.tickets !== "required" && values.tickets !== "optional")
) {
  console.error(USAGE);
  process.exit(2);
}
try {
  const secret = values["ticket-secret-file"]
    ? await readSecretFile(values["ticket-secret-file"])
    : undefined;
  if (values.tickets !== undefined && !secret)
    throw new Error("--tickets needs --ticket-secret-file");
  const listening = await listen({
    engines: positionals,
    origins: values.origin ?? [],
    sandbox: sandboxFromFlags({
      sandbox: sandboxName,
      seccomp: values.seccomp,
      bwrap: values.bwrap,
      cgroup: values.cgroup,
      landlock: values.landlock,
    }),
    host: (at[1] as string).replace(/^\[(.*)\]$/, "$1"),
    port: Number(at[2]),
    ...(secret ? { tickets: { secret, required: values.tickets !== "optional" } } : {}),
    ...(values["public-url"] ? { publicUrl: values["public-url"] } : {}),
    ...(values["trusted-proxy"] ? { trustedProxies: values["trusted-proxy"] } : {}),
    ...(values.mount ? { mounts: values.mount } : {}),
    ...(values.control ? { control: values.control } : {}),
    ...(values.maintenance ? { maintenance: true } : {}),
    ...(values["limits-file"] ? { limits: await readLimits(values["limits-file"]) } : {}),
    log: (event) => console.error(JSON.stringify(event)),
  });
  console.log(`listening ${listening.url}`);
  // Printed once, and only when it was made here.
  if (!secret && listening.secret)
    console.log(`secret ${Buffer.from(listening.secret).toString("hex")}`);
  const stop = () => {
    void listening.remote
      .drain(5000)
      .then(() => listening.close())
      .then(() => process.exit(0));
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
