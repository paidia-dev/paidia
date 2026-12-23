// SPDX-License-Identifier: AGPL-3.0-or-later
/** docs/remote.md against the code: its printed tables, its settings files, and its ways to sign a ticket. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { verifyRemoteTicket } from "../protocol/remote.ts";
import { printed } from "./docs-gen.ts";
import type { LogEvent } from "./log.ts";
import { readSettings, settingsFaults } from "./settings.ts";

const document = await readFile(join(import.meta.dirname, "../../docs/remote.md"), "utf8");
/** The document's blocks of code in one language. */
const blocks = (language: string) =>
  [...document.matchAll(new RegExp(`^\`\`\`${language}\\n([^]*?)^\`\`\``, "gm"))].map(
    (match) => match[1] as string,
  );

describe("docs/remote.md", () => {
  it("has the settings, the limits and the commands of the code (docs-gen.ts --write)", () => {
    expect(printed(document)).toBe(document);
  });

  it("shows settings files that are right", () => {
    const [whole, limits] = blocks("json").filter((text) => !text.startsWith('{"event"'));
    expect(settingsFaults(readSettings(JSON.parse(whole as string), "whole"))).toEqual([]);
    expect(readSettings(JSON.parse(limits as string), "limits").limits).toHaveProperty("caps");
  });

  it("names every event of the log", () => {
    const events: Record<LogEvent["event"], true> = {
      start: true,
      refused: true,
      session: true,
      warning: true,
      stop: true,
    };
    for (const event of Object.keys(events)) expect(document).toContain(`| \`${event}\` |`);
  });
});

describe("its tickets", () => {
  const secret = Uint8Array.from({ length: 32 }, (_, i) => i);
  const audience = "wss://example.org/remote/";

  /** Runs one of the document's programs, with a line that prints its ticket for `reader-1`. */
  async function ticketOf(language: string, name: string, more: string, command: string) {
    const dir = await mkdtemp(join(tmpdir(), "ticket-"));
    const code = blocks(language).find((text) => text.includes("TICKET_SECRET_FILE"));
    await writeFile(join(dir, "secret"), `${Buffer.from(secret).toString("hex")}\n`);
    await writeFile(join(dir, name), `${code}\n${more}\n`);
    const env = { ...process.env, TICKET_SECRET_FILE: join(dir, "secret"), REMOTE_URL: audience };
    return execFileSync(command, [join(dir, name)], { encoding: "utf8", env }).trim();
  }
  const good = { ok: true, claims: { exp: expect.any(Number), aud: audience, sub: "reader-1" } };

  it("are good when Node signs them", async () => {
    const ticket = await ticketOf("js", "t.mjs", 'console.log(ticketFor("reader-1"))', "node");
    expect(await verifyRemoteTicket(secret, ticket, { audience })).toEqual(good);
  });

  it.skipIf(spawnSync("python3", ["--version"]).status !== 0)(
    "are good when Python signs them",
    async () => {
      const ticket = await ticketOf("python", "t.py", 'print(ticket_for("reader-1"))', "python3");
      expect(await verifyRemoteTicket(secret, ticket, { audience })).toEqual(good);
    },
  );
});
