// SPDX-License-Identifier: MIT OR Apache-2.0
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { encodeFrame, FrameDecoder } from "../protocol/index.ts";
import { type Bridge, bridge, OutsideName, pathOf } from "./native-lsp.ts";

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON, read by path.
type Json = any;

/** What the server gets of a host's message. */
const said = async (b: Bridge, message: object): Promise<string> => {
  const text = await b.toServer(JSON.stringify(message));
  if (text === undefined) throw new Error("the server got nothing");
  return text;
};

describe("bridge", () => {
  it("keeps what only a playground's worker knows: the files beside a document", async () => {
    const b = bridge(await mkdtemp(join(tmpdir(), "lsp-")));
    const params = { textDocument: { uri: "playground:///a/main.x", version: 1 }, files: [] };
    const message = { jsonrpc: "2.0", method: "playground/documentContext", params };
    expect(await b.toServer(JSON.stringify(message))).toBeUndefined();
  });

  it("rewrites the URI fields it lists, both ways, and nothing else", async () => {
    const b = bridge(await mkdtemp(join(tmpdir(), "lsp-")));
    const there = JSON.parse(
      await said(b, {
        method: "textDocument/hover",
        params: {
          textDocument: { uri: "playground:///a/main.x" },
          note: "playground:///a/main.x",
          workspaceFolders: [{ uri: "playground:///a", name: "playground:///a" }],
        },
      }),
    ) as { params: Record<string, Json> };
    expect(there.params["textDocument"].uri).toMatch(/^file:\/\/.*\/a\/main\.x$/);
    expect(there.params["note"]).toBe("playground:///a/main.x");
    expect(there.params["workspaceFolders"][0].name).toBe("playground:///a");
    const back = JSON.parse(
      b.toHost(JSON.stringify({ result: { changes: { [there.params["textDocument"].uri]: [] } } })),
    ) as Record<string, Json>;
    expect(Object.keys(back["result"].changes)).toEqual(["playground:///a/main.x"]);
  });

  it("gives the host one name for every place outside the working directory, never its path", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lsp-"));
    const b = bridge(dir);
    const root = pathToFileURL(dir).href;
    const outside = "playground://outside/";
    for (const uri of [
      "file:///elsewhere/lib/y.x",
      `${root}/../elsewhere/y.x`,
      `${root}/%2e%2e/elsewhere/y.x`,
      `${root}/a/..%2f..%2felsewhere/y.x`,
      `${root}-elsewhere/y.x`,
      "jar:file:///elsewhere/y.jar!/y.x",
    ]) {
      const fields = { uri, rootUri: uri, targetUri: uri, scopeUri: uri, oldUri: uri, newUri: uri };
      const text = b.toHost(
        JSON.stringify({ result: [fields], edit: { changes: { [uri]: [{ newText: "z" }] } } }),
      );
      expect(text).not.toMatch(/file:|elsewhere/);
      expect(JSON.parse(text)).toEqual({
        result: [Object.fromEntries(Object.keys(fields).map((field) => [field, outside]))],
        edit: { changes: { [outside]: [{ newText: "z" }] } },
      });
    }
    // The directory itself and what is in it keep the host's names.
    const inside = JSON.parse(
      b.toHost(JSON.stringify([{ uri: root }, { uri: `${root}/a/../b/main%20x` }])),
    );
    expect(inside).toEqual([{ uri: "playground:///" }, { uri: "playground:///b/main%20x" }]);
    expect(pathOf(outside, dir)).toBeUndefined();
  });

  it("keeps an open document as a file, follows its changes and refuses a name that leaves the directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lsp-"));
    const b = bridge(dir);
    const uri = "playground:///d/main.x";
    const open = {
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "x", version: 1, text: "abc" } },
    };
    await b.toServer(JSON.stringify(open));
    expect(await readFile(join(dir, "d/main.x"), "utf8")).toBe("abc");
    await b.toServer(
      JSON.stringify({
        method: "textDocument/didChange",
        params: {
          textDocument: { uri, version: 2 },
          contentChanges: [
            {
              range: { start: { line: 0, character: 1 }, end: { line: 0, character: 2 } },
              text: "XY",
            },
          ],
        },
      }),
    );
    expect(await readFile(join(dir, "d/main.x"), "utf8")).toBe("aXYc");
    for (const bad of ["playground:///../etc/passwd", "playground:///a/../../b", "playground:///"])
      await expect(
        b.toServer(JSON.stringify({ ...open, params: { textDocument: { uri: bad, text: "" } } })),
      ).rejects.toThrow(/leaves the working directory/);
    expect(pathOf("playground:///%2e%2e/x", dir)).toBeUndefined();
    expect(pathOf("file:///etc/passwd", dir)).toBeUndefined();
    // A request that names such a place is refused with its id, for the host's error.
    await expect(
      b.toServer(
        JSON.stringify({
          id: 3,
          method: "codeAction/resolve",
          params: { title: "t", data: { uri: "playground://outside/" } },
        }),
      ),
    ).rejects.toEqual(expect.objectContaining({ constructor: OutsideName, id: 3 }));
  });

  it("sends the server no process id and the file root", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lsp-"));
    const sent = JSON.parse(
      await said(bridge(dir), {
        method: "initialize",
        id: 1,
        params: { processId: 4242, rootUri: "playground:///", rootPath: "/page" },
      }),
    ) as { params: Record<string, unknown> };
    expect(sent.params["processId"]).toBeNull();
    expect(sent.params["rootPath"]).toBeUndefined();
  });
});

describe("worker lsp", () => {
  it("runs a server behind the bridge: a request in, a response with the host's names out, an outside name refused", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lsp-run-"));
    // A server that answers any request with the document URI it was given, and a diagnostic for it.
    await writeFile(
      join(dir, "server.cjs"),
      `const fs = require("fs");
let buf = Buffer.alloc(0);
const send = (m) => { const b = JSON.stringify(m); process.stdout.write("Content-Length: " + Buffer.byteLength(b) + "\\r\\n\\r\\n" + b); };
process.stdin.on("data", (c) => {
  buf = Buffer.concat([buf, c]);
  for (;;) {
    const end = buf.indexOf("\\r\\n\\r\\n");
    if (end < 0) return;
    const n = Number(/Content-Length: (\\d+)/.exec(buf.subarray(0, end).toString())[1]);
    if (buf.length < end + 4 + n) return;
    const m = JSON.parse(buf.subarray(end + 4, end + 4 + n).toString());
    buf = buf.subarray(end + 4 + n);
    if (m.method === "textDocument/hover") {
      const path = new URL(m.params.textDocument.uri).pathname;
      send({ jsonrpc: "2.0", id: m.id, result: { contents: fs.readFileSync(path, "utf8"), uri: m.params.textDocument.uri } });
    }
  }
});
`,
    );
    const cli = join(import.meta.dirname, "native-cli.ts");
    const child = spawn(
      process.execPath,
      [
        cli,
        "worker",
        "lsp",
        dir,
        "w",
        "--root",
        dir,
        "--",
        process.execPath,
        join(dir, "server.cjs"),
      ],
      { stdio: ["pipe", "pipe", "inherit"] },
    );
    const decoder = new FrameDecoder(1 << 20);
    const replies: Record<string, Json>[] = [];
    const answers = new Promise<Record<string, Json>[]>((resolve) =>
      child.stdout.on("data", (c: Uint8Array) => {
        for (const text of decoder.push(c)) replies.push(JSON.parse(text));
        if (replies.length === 2) resolve(replies);
      }),
    );
    const uri = "playground:///s/main.x";
    child.stdin.write(
      encodeFrame(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "textDocument/didOpen",
          params: { textDocument: { uri, languageId: "x", version: 1, text: "from the page" } },
        }),
      ),
    );
    // A request that names a place outside the working directory: an error, and the server lives.
    child.stdin.write(
      encodeFrame(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 5,
          method: "codeAction/resolve",
          params: { title: "t", data: { uri: "playground://outside/" } },
        }),
      ),
    );
    child.stdin.write(
      encodeFrame(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 7,
          method: "textDocument/hover",
          params: { textDocument: { uri }, position: { line: 0, character: 0 } },
        }),
      ),
    );
    const [refused, reply = {}] = await answers;
    child.kill();
    expect(refused).toEqual({
      jsonrpc: "2.0",
      id: 5,
      error: { code: -32602, message: "a document name that leaves the working directory" },
    });
    expect(reply["id"]).toBe(7);
    // The server read the file the bridge wrote, and the host sees its own name again.
    expect(reply["result"]).toEqual({ contents: "from the page", uri });
  });
});
