import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "./cli.ts";
import { describeStatus, remoteControl } from "./remote-control.ts";

/** A socket that answers each request line with `answer(command)`. */
async function socketThatAnswers(answer: (command: string) => object) {
  const dir = await mkdtemp(join(tmpdir(), "remote-client-"));
  const path = join(dir, "control.sock");
  const server = createServer((connection) => {
    connection.setEncoding("utf8");
    connection.on("data", (line: string) => {
      const { command } = JSON.parse(line) as { command: string };
      connection.end(`${JSON.stringify(answer(command))}\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(path, resolve));
  return { path, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

describe("paidia remote", () => {
  it("sends the command and reports the state in a line", async () => {
    let maintenance = false;
    const socket = await socketThatAnswers((command) => {
      if (command === "drain") maintenance = true;
      if (command === "resume") maintenance = false;
      return { ok: true, maintenance, sessions: 1 };
    });
    expect(await remoteControl(socket.path, "status")).toEqual({ maintenance: false, sessions: 1 });
    const lines: string[] = [];
    const io = { out: (t: string) => lines.push(t), err: (t: string) => lines.push(`ERR ${t}`) };
    expect(await run(["remote", "drain", "--socket", socket.path], io)).toBe(0);
    expect(await run(["remote", "status", "--socket", socket.path], io)).toBe(0);
    expect(await run(["remote", "resume", "--socket", socket.path], io)).toBe(0);
    expect(lines).toEqual([
      "maintenance (new sessions are refused), 1 session",
      "maintenance (new sessions are refused), 1 session",
      "serving, 1 session",
    ]);
    await socket.close();
  });

  it("says what is wrong: no remote, a refusal, an unknown command", async () => {
    const lines: string[] = [];
    const io = { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) };
    expect(await run(["remote", "status", "--socket", "/nonexistent/control.sock"], io)).toBe(1);
    expect(lines.join("\n")).toMatch(/no remote is listening/);
    const refusing = await socketThatAnswers(() => ({ ok: false, error: "nope" }));
    await expect(remoteControl(refusing.path, "status")).rejects.toThrow(/nope/);
    await refusing.close();
    lines.length = 0;
    expect(await run(["remote", "stop"], io)).toBe(2);
    expect(lines.join("\n")).toMatch(/remote takes status, drain or resume/);
  });

  it("describes the state for a person", () => {
    expect(describeStatus({ maintenance: false, sessions: 3 })).toBe("serving, 3 sessions");
  });
});
