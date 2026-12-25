// SPDX-License-Identifier: AGPL-3.0-or-later
import { spawnSync } from "node:child_process";
import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { ask, control, listenControl } from "./control.ts";
import type { Remote } from "./server.ts";

/** The part of a remote the socket uses; its sessions take `endMs` to end. */
function fake(endMs = 0): Remote {
  let maintenance = false;
  let sessions = 2;
  return {
    status: () => ({ maintenance, sessions }),
    setMaintenance: (on: boolean) => {
      maintenance = on;
    },
    drain: async () => {
      await sleep(endMs);
      sessions = 0;
      return false;
    },
  } as unknown as Remote;
}

/** What a client sends, byte for byte, and what comes back. */
function raw(path: string, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const connection = createConnection(path);
    let received = "";
    connection.setEncoding("utf8");
    connection.on("connect", () => connection.write(text));
    connection.on("data", (chunk: string) => {
      received += chunk;
    });
    connection.on("end", () => resolve(received));
    connection.on("error", reject);
  });
}

describe("the control commands", () => {
  it("turn maintenance on and off, end the sessions, and say the state after it", async () => {
    const remote = fake();
    const answer = (request: object) => control(remote, JSON.stringify(request));
    const state = (maintenance: boolean, sessions: number) => ({
      ok: true,
      status: { maintenance, sessions },
    });
    expect(await answer({ command: "maintenance", on: true })).toEqual(state(true, 2));
    expect(await answer({ command: "status" })).toEqual(state(true, 2));
    expect(await answer({ command: "maintenance", on: false })).toEqual(state(false, 2));
    expect(await answer({ command: "end" })).toEqual(state(false, 0));
  });

  it("refuse what is not a command, changing nothing", async () => {
    const remote = fake();
    for (const line of [
      "not json",
      "{}",
      "null",
      '{"command":"stop"}',
      '{"command":"maintenance"}',
    ])
      expect(await control(remote, line), line).toMatchObject({ ok: false });
    expect(remote.status()).toMatchObject({ maintenance: false, sessions: 2 });
  });
});

describe("the control socket", () => {
  it("is made with mode 0600, answers a line with a line, and is removed at close", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "remote-control-")), "control.sock");
    let remote: Remote | undefined;
    const socket = await listenControl(path, () => remote);
    // Taken before the remote is there (./listen.ts).
    await expect(ask(path, { command: "status" })).rejects.toThrow(/still starting/);
    remote = fake();
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await ask(path, { command: "maintenance", on: true })).toMatchObject({
      maintenance: true,
    });
    await expect(ask(path, { command: "nope" } as never)).rejects.toThrow(/command is status/);
    // A long request with no end of line is refused, not buffered without end.
    expect(JSON.parse(await raw(path, "x".repeat(2000)))).toMatchObject({ ok: false });
    await socket.close();
    await expect(stat(path)).rejects.toThrow();
    await expect(ask(path, { command: "status" })).rejects.toThrow(/no remote listens there/);
  });

  it("cuts a connection that asks nothing, and gives an answer the time the sessions take to end", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "remote-control-")), "control.sock");
    const socket = await listenControl(path, () => fake(200), 50);
    expect(await raw(path, "")).toBe("");
    expect(await ask(path, { command: "end" })).toMatchObject({ sessions: 0 });
    await socket.close();
  });

  it("takes the place of a socket whose remote has ended, and of nothing else", async () => {
    const dir = await mkdtemp(join(tmpdir(), "remote-control-"));
    const path = join(dir, "control.sock");
    const first = await listenControl(path, () => fake());
    // One that is served stays the other's, and is still answered.
    await expect(listenControl(path, () => fake())).rejects.toThrow(
      `${path}: another remote answers`,
    );
    expect(await ask(path, { command: "status" })).toMatchObject({ sessions: 2 });
    await first.close();
    // A program that crashed leaves the file, and nobody behind it.
    const crash = `require("node:net").createServer().listen(${JSON.stringify(path)}, () => process.kill(process.pid, "SIGKILL"))`;
    spawnSync(process.execPath, ["-e", crash]);
    expect((await stat(path)).isSocket()).toBe(true);
    const second = await listenControl(path, () => fake());
    await second.close();
    const file = join(dir, "not-a-socket");
    await writeFile(file, "x");
    await expect(listenControl(file, () => fake())).rejects.toThrow(/not a socket/);
  });
});
