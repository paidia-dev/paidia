// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `worker lsp`: a native language server behind the wire (docs/plan.md D99,
 * docs/remote.md). The worker is a bridge: the host's JSON-RPC on stdio (LSP
 * framing, docs/protocol.md §3.2) goes to the server's stdin, the server's
 * stdout comes back, and the two differ in one thing, the documents' names.
 * The host's are `playground:///<id>/main.ext`; the server wants files, so
 * the bridge keeps each open document as a file in the working directory
 * (`PLAYGROUND_WORK`, the jail's `/work`) and rewrites the URIs of
 * documents and places, in both directions.
 *
 *   worker lsp <package-dir> <worker> [--root <dir>] -- <server command…>
 *
 * Only these URI fields of LSP are rewritten: `uri`, `rootUri`, `targetUri`,
 * `scopeUri`, `oldUri`, `newUri`, and the keys of a workspace edit's `changes`;
 * never text that happens to contain the prefix. A name that would leave the
 * working directory is refused: a request that names one gets a JSON-RPC error
 * for its id (`InvalidParams`), a notification is dropped, and the server goes
 * on. A place outside it that the server names (a library's source) reaches the
 * host as one constant, `playground://outside/`, so none of these fields holds a
 * path of the remote.
 *
 * Everything else the server says passes as it is and can name such a path: its
 * free text; LSP's other URIs (`CodeDescription.href`, `DocumentLink.target`,
 * `RelativePattern.baseUri`, `NotebookCell.document`, the keys of
 * `relatedDocuments`); a URI under another name in `data` or in a command's
 * arguments. The page reads none of these URIs. The package that ships a native
 * language server decides on them (D99).
 *
 * The one message of the playground's own that a host tells every worker, the files beside a document
 * (`playground/documentContext`), stays here: a language server knows no such notification.
 *
 * The server runs in the same jail as the bridge, with the same limits and no
 * network.
 *
 * Commands are data; nothing here names a language. Imports only the protocol
 * layer (D77).
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { applyChanges, encodeFrame, ErrorCodes, FrameDecoder, METHODS } from "../protocol/index.ts";

const HOST_SCHEME = "playground:///";
/**
 * The host's name for every place outside the working directory. No document has it (a document's
 * URI has an empty authority), so the host takes it for another document: it opens nothing there
 * and refuses an edit that touches it.
 */
const OUTSIDE = "playground://outside/";
const MAX_BYTES = 16 * 1024 * 1024;
/** The members of an LSP message whose URI is rewritten. */
const URI_FIELDS = new Set(["uri", "rootUri", "targetUri", "scopeUri", "oldUri", "newUri"]);

/** A host's message that names a place outside the working directory; `id` is its request's. */
export class OutsideName extends Error {
  readonly id: string | number | undefined;
  constructor(id: string | number | undefined) {
    super("a document name that leaves the working directory");
    this.id = id;
  }
}

export interface Bridge {
  /**
   * The host's message, for the server (documents are saved first), or `undefined` for one that is
   * not for it. Rejects with `OutsideName` for one that names a place outside the working directory.
   */
  toServer(text: string): Promise<string | undefined>;
  /** The server's message, for the host. */
  toHost(text: string): string;
}

/** The file URI of a path in `root` (a trailing slash on `root` is not needed). */
const fileBase = (root: string) => `${pathToFileURL(root).href.replace(/\/$/, "")}/`;

/** The path in `root` that a host URI names; undefined for one that leaves `root` or is not the host's. */
export function pathOf(uri: string, root: string): string | undefined {
  if (!uri.startsWith(HOST_SCHEME)) return undefined;
  let name: string;
  try {
    name = decodeURIComponent(uri.slice(HOST_SCHEME.length));
  } catch {
    return undefined;
  }
  if (name === "" || name.includes("\0") || name.split("/").some((s) => s === "." || s === ".."))
    return undefined;
  const path = resolve(root, name);
  return path.startsWith(root + sep) ? path : undefined;
}

/** Thrown inside the bridge for a name that leaves the working directory. */
class Leaves extends Error {}

export function bridge(rootDir: string): Bridge {
  const root = resolve(rootDir);
  const base = fileBase(root);
  const open = new Map<string, string>();

  const toFile = (uri: string): string => {
    // The host's root is the working directory itself.
    if (uri === HOST_SCHEME) return pathToFileURL(root).href;
    const path = pathOf(uri, root);
    if (path === undefined) throw new Leaves();
    return pathToFileURL(path).href;
  };
  const toHostUri = (uri: string): string => {
    let path: string;
    try {
      // Resolves dot segments, encoded ones too, so that the test below sees where the URI leads.
      path = fileURLToPath(uri);
    } catch {
      return OUTSIDE;
    }
    if (path === root) return HOST_SCHEME;
    return path.startsWith(root + sep)
      ? `${HOST_SCHEME}${pathToFileURL(path).href.slice(base.length)}`
      : OUTSIDE;
  };

  /** `value` with each URI field passed through `map`. */
  function rewrite(value: unknown, map: (uri: string) => string, key?: string): unknown {
    if (Array.isArray(value)) return value.map((v) => rewrite(v, map));
    if (typeof value !== "object" || value === null)
      return typeof value === "string" && key !== undefined && URI_FIELDS.has(key)
        ? map(value)
        : value;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "changes" && typeof v === "object" && v !== null && !Array.isArray(v))
        out[k] = Object.fromEntries(
          Object.entries(v).map(([uri, edits]) => [map(uri), rewrite(edits, map)]),
        );
      else out[k] = rewrite(v, map, k);
    }
    return out;
  }

  const save = async (message: { method?: string; params?: Record<string, unknown> }) => {
    const p = message.params as
      | {
          textDocument?: { uri?: string; text?: string; version?: number };
          contentChanges?: Parameters<typeof applyChanges>[1];
        }
      | undefined;
    const uri = p?.textDocument?.uri;
    if (typeof uri !== "string") return;
    const path = pathOf(uri, root);
    if (path === undefined) throw new Leaves();
    if (message.method === "textDocument/didOpen") {
      const text = p?.textDocument?.text ?? "";
      open.set(uri, text);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text);
    } else if (message.method === "textDocument/didChange" && p?.contentChanges) {
      const text = applyChanges(open.get(uri) ?? "", p.contentChanges);
      open.set(uri, text);
      await writeFile(path, text);
    } else if (message.method === "textDocument/didClose") {
      open.delete(uri);
      await rm(path, { force: true });
    }
  };

  return {
    async toServer(text) {
      const message = JSON.parse(text) as {
        id?: unknown;
        method?: string;
        params?: Record<string, unknown>;
      };
      if (message.method === METHODS.documentContext) return undefined;
      const id =
        typeof message.id === "string" || typeof message.id === "number" ? message.id : undefined;
      let out: typeof message;
      try {
        if (message.method?.startsWith("textDocument/did")) await save(message);
        out = rewrite(message, toFile) as typeof message;
      } catch (error) {
        if (error instanceof Leaves) throw new OutsideName(id);
        throw error;
      }
      if (message.method === "initialize" && out.params) {
        // The server is in a process namespace of its own: the host's pid means nothing to it.
        out.params["processId"] = null;
        out.params["rootUri"] ??= null;
        out.params["rootPath"] = undefined;
      }
      return JSON.stringify(out);
    },
    toHost(text) {
      return JSON.stringify(rewrite(JSON.parse(text), toHostUri));
    },
  };
}

/** The server's command line, and the working directory if not `$PLAYGROUND_WORK`. */
export interface LspCommand {
  file: string;
  argv: string[];
  root?: string;
}

/** Runs the bridge on the process's stdio until either side ends; the exit code. */
export async function runLsp(server: LspCommand): Promise<number> {
  const { file, argv, root } = server;
  const work = resolve(root ?? process.env["PLAYGROUND_WORK"] ?? process.cwd());
  await mkdir(work, { recursive: true });
  const b = bridge(work);
  let child: ChildProcess;
  try {
    child = spawn(file, argv, { cwd: work, env: process.env, stdio: ["pipe", "pipe", "inherit"] });
    await new Promise<void>((ok, fail) => {
      child.once("spawn", ok);
      child.once("error", fail);
    });
  } catch (error) {
    console.error(`the server did not start: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
  child.stdin?.on("error", () => {});
  const fromHost = new FrameDecoder(MAX_BYTES);
  const fromServer = new FrameDecoder(MAX_BYTES);
  // The host's messages in order: a document is saved before the request that follows it.
  let queue: Promise<void> = Promise.resolve();
  process.stdin.on("data", (chunk: Uint8Array) => {
    try {
      for (const text of fromHost.push(chunk))
        queue = queue.then(async () => {
          try {
            const message = await b.toServer(text);
            if (message !== undefined) child.stdin?.write(encodeFrame(message));
          } catch (error) {
            if (!(error instanceof OutsideName)) throw error;
            // The host gets the error in the server's place; a notification gets nothing.
            if (error.id !== undefined)
              process.stdout.write(
                encodeFrame(
                  JSON.stringify({
                    jsonrpc: "2.0",
                    id: error.id,
                    error: { code: ErrorCodes.InvalidParams, message: error.message },
                  }),
                ),
              );
          }
        });
      queue = queue.catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        child.kill("SIGKILL");
      });
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      child.kill("SIGKILL");
    }
  });
  process.stdin.on("end", () => child.kill("SIGTERM"));
  child.stdout?.on("data", (chunk: Uint8Array) => {
    try {
      for (const text of fromServer.push(chunk)) process.stdout.write(encodeFrame(b.toHost(text)));
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      child.kill("SIGKILL");
    }
  });
  return new Promise<number>((done) => {
    child.once("close", (code) => done(code ?? 1));
  });
}
