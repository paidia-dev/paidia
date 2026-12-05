// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { control, listenControl } from "./control.ts";
import type { Remote } from "./server.ts";

/** The part of a remote the socket uses. */
function fake(): Remote {
  let maintenance = false;
  return {
    sessions: () => 2,
    maintenance: () => maintenance,
    setMaintenance: (on: boolean) => {
      maintenance = on;
    },
  } as unknown as Remote;
}

/** What a client sends, byte for byte, and what comes back. */
function ask(path: string, text: string): Promise<string> {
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
  it("drain turns maintenance on, resume off, status only reads", () => {
    const remote = fake();
    const answer = (command: string) => control(remote, JSON.stringify({ command }));
    expect(answer("status")).toEqual({ ok: true, maintenance: false, sessions: 2 });
    expect(answer("drain")).toEqual({ ok: true, maintenance: true, sessions: 2 });
    expect(answer("status")).toEqual({ ok: true, maintenance: true, sessions: 2 });
    expect(answer("resume")).toEqual({ ok: true, maintenance: false, sessions: 2 });
  });

  it("refuses what is not a command, changing nothing", () => {
    const remote = fake();
    expect(control(remote, "not json")).toMatchObject({ ok: false });
    expect(control(remote, "{}")).toMatchObject({ ok: false });
    expect(control(remote, '{"command":"stop"}')).toMatchObject({ ok: false });
    expect(control(remote, "null")).toMatchObject({ ok: false });
    expect(remote.maintenance()).toBe(false);
  });
});

describe("the control socket", () => {
  it("is made with mode 0600, answers a line with a line, and is removed at close", async () => {
    const dir = await mkdtemp(join(tmpdir(), "remote-control-"));
    const path = join(dir, "control.sock");
    const remote = fake();
    const socket = await listenControl(path, remote);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await ask(path, '{"command":"drain"}\n'))).toEqual({
      ok: true,
      maintenance: true,
      sessions: 2,
    });
    expect(remote.maintenance()).toBe(true);
    expect(JSON.parse(await ask(path, '{"command":"nope"}\n'))).toMatchObject({ ok: false });
    // A long request with no end of line is refused, not buffered without end.
    expect(JSON.parse(await ask(path, "x".repeat(2000)))).toMatchObject({ ok: false });
    await socket.close();
    await expect(stat(path)).rejects.toThrow();
  });

  it("takes over the socket a crashed predecessor left, and never removes another kind of file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "remote-control-"));
    const path = join(dir, "control.sock");
    const first = await listenControl(path, fake());
    // The first one "crashes": its file stays, its server is gone.
    await new Promise<void>((resolve) => {
      const probe = createConnection(path);
      probe.on("connect", () => {
        probe.destroy();
        resolve();
      });
    });
    const second = await listenControl(path, fake());
    await second.close();
    await first.close().catch(() => {});
    const file = join(dir, "not-a-socket");
    await writeFile(file, "x");
    await expect(listenControl(file, fake())).rejects.toThrow(/not a socket/);
  });
});
