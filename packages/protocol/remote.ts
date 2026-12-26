// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The wire between a host and a remote, the machine a site operates to run
 * engines (docs/plan.md D71, docs/protocol.md §8): pure data and checks, no
 * Node API, so the remote, the page and the conformance kit share one
 * definition. It stays in the protocol layer (MIT OR Apache-2.0), so that another
 * remote or a client in any language owes nothing to `packages/remote` (AGPL).
 *
 * One WebSocket carries one worker. The page sends a `Hello`; the remote
 * answers with `queued` frames while it waits for room, then a `welcome`;
 * after that every text frame either way is one JSON-RPC message, as to a
 * frame's worker.
 */
import {
  array,
  boolean,
  formatIssues,
  type Infer,
  literal,
  number,
  object,
  optional,
  record,
  refine,
  string,
  union,
  validate,
} from "./schema.ts";
import { freeze, own } from "./freeze.ts";
import { identifier } from "./manifest.ts";

/** The wire's first major version; the subprotocol name carries it. */
export const REMOTE_PROTOCOL = 1;
/** The version that adds the page's lowered limits and the maintenance refusal (D93). */
export const REMOTE_PROTOCOL_2 = 2;
/** The WebSocket subprotocol of version 1. */
export const REMOTE_SUBPROTOCOL = `paidia-remote.${REMOTE_PROTOCOL}`;
/** The WebSocket subprotocol of version 2. */
export const REMOTE_SUBPROTOCOL_2 = `paidia-remote.${REMOTE_PROTOCOL_2}`;
/** What a page offers, newest first: a remote that knows only `.1` picks it. */
export const REMOTE_SUBPROTOCOLS = [REMOTE_SUBPROTOCOL_2, REMOTE_SUBPROTOCOL] as const;

/** The version a subprotocol name stands for; undefined for any other name. */
export function remoteVersion(subprotocol: string | false | undefined): 1 | 2 | undefined {
  return subprotocol === REMOTE_SUBPROTOCOL
    ? REMOTE_PROTOCOL
    : subprotocol === REMOTE_SUBPROTOCOL_2
      ? REMOTE_PROTOCOL_2
      : undefined;
}

/** The wire's version in a frame: the one the handshake settled. */
const wireVersion = union([literal(REMOTE_PROTOCOL), literal(REMOTE_PROTOCOL_2)]);

const hexHash = string({ pattern: /^[0-9a-f]{64}$/ });

/**
 * What a page may ask for a worker's jail (wire version 2): at most the
 * operator's cap and the engine's own request, at least the operator's floor
 * (`applyLimit`). A page lowers a limit; it never raises one.
 */
export const pageLimitsSchema = object(
  {
    memoryMiB: optional(number({ integer: true, minimum: 16 })),
    cpuSeconds: optional(number({ integer: true, minimum: 1 })),
    wallSeconds: optional(number({ integer: true, minimum: 1 })),
    idleSeconds: optional(number({ integer: true, minimum: 1 })),
  },
  { strict: true },
);
export type PageLimits = Infer<typeof pageLimitsSchema>;

/**
 * One limit of a jail: `max(floor, min(page, engine, cap))`. An absent `page`
 * or `floor` does not count. The operator's configuration makes sure that a
 * floor is not above its cap.
 */
export function applyLimit(parts: {
  floor?: number | undefined;
  page?: number | undefined;
  engine: number;
  cap: number;
}): number {
  return Math.max(parts.floor ?? 0, Math.min(parts.page ?? Infinity, parts.engine, parts.cap));
}

/** The page's first frame, within 5 s of the open. */
export const helloSchema = object(
  {
    /** The version the handshake settled: `1` or `2`. */
    paidia: wireVersion,
    /** The package's id. */
    package: identifier,
    /** sha256 (hex) of the `manifest.json` the page holds. */
    build: hexHash,
    worker: identifier,
    /** A site-issued ticket (`signRemoteTicket`). */
    ticket: optional(string({ minLength: 1, maxLength: 2048 })),
    /** Reserved for the feature `resume`. */
    resume: optional(
      object(
        { session: string({ maxLength: 128 }), received: number({ integer: true, minimum: 0 }) },
        { strict: true },
      ),
    ),
    /** Lower limits than the engine's own (version 2 only; a version 1 hello with it is refused). */
    limits: optional(pageLimitsSchema),
  },
  { strict: true },
);
export type Hello = Infer<typeof helloSchema>;

/** What the remote says while a worker waits for room: its place in the line, 1 for the next one in. */
export const queuedSchema = object(
  { paidia: wireVersion, queued: number({ integer: true, minimum: 1 }) },
  { strict: true },
);
export type Queued = Infer<typeof queuedSchema>;

/** The remote's last frame before the worker's own. */
export const welcomeSchema = object(
  {
    paidia: wireVersion,
    session: string({ minLength: 1, maxLength: 128 }),
    resumed: boolean(),
    /** Frames the remote received after the previous welcome (for `resume`). */
    received: number({ integer: true, minimum: 0 }),
    limits: object(
      {
        /** The largest frame the page may send, in bytes. */
        upBytes: number({ integer: true, minimum: 1 }),
        /** The largest frame the remote sends, in bytes. */
        downBytes: number({ integer: true, minimum: 1 }),
        /** How long the session may last, and how long with no frame either way. */
        wallSeconds: number({ integer: true, minimum: 1 }),
        idleSeconds: number({ integer: true, minimum: 1 }),
        /** How long a closed session may be resumed (for `resume`); 0 for not at all. */
        resumeSeconds: number({ integer: true, minimum: 0 }),
        /**
         * What else applies to the jail (version 2), in the words the page asks in
         * (`pageLimitsSchema`): after its request, the floors and the caps.
         */
        memoryMiB: optional(number({ integer: true, minimum: 1 })),
        cpuSeconds: optional(number({ integer: true, minimum: 1 })),
      },
      { strict: true },
    ),
    /** What the remote adds within version 1 (`resume`, `proof`); a side sends only what the other announced. */
    features: array(string({ maxLength: 32 }), { maxItems: 16 }),
    /** Where the remote's source is: the AGPL's duty to its users. */
    source: optional(string({ maxLength: 512 })),
  },
  { strict: true },
);
export type Welcome = Infer<typeof welcomeSchema>;

/** A frame the remote sends before the worker's own. */
export const beforeSchema = union([queuedSchema, welcomeSchema]);
export type Before = Queued | Welcome;

/** A frame of the remote's before its welcome, from its text; undefined for text that is none. */
export function readBefore(text: string): Before | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  const checked = validate(beforeSchema, parsed);
  return checked.ok ? checked.value : undefined;
}

/** `GET <url>info`: what an operator or `paidia verify --remote` reads. A page never asks. */
export const infoSchema = object(
  {
    "paidia-remote": literal(REMOTE_PROTOCOL),
    version: string({ maxLength: 64 }),
    engines: array(object({ id: identifier, build: hexHash }, { strict: true }), {
      maxItems: 4096,
    }),
    source: optional(string({ maxLength: 512 })),
    /** True while the remote refuses new sessions (maintenance, D93); running ones finish. */
    maintenance: optional(boolean()),
  },
  { strict: true },
);
export type Info = Infer<typeof infoSchema>;

/**
 * Close codes. 1000 is the page ending the worker; 1001, 1003, 1009 and 1011 are
 * the standard ones; 4000 to 4999 are private (RFC 6455 §7.4).
 */
export const CloseCodes = {
  normal: 1000,
  goingAway: 1001,
  unsupported: 1003,
  tooBig: 1009,
  /** The remote's own program failed over a message. */
  internalError: 1011,
  /** The page is hidden (it may enter the back/forward cache). */
  hidden: 4001,
  /** A bad or late hello, an unknown protocol. */
  badHello: 4400,
  /** The ticket is missing, expired or wrong. */
  badTicket: 4401,
  /** The page's origin is not allowed. */
  badOrigin: 4403,
  /** The remote holds no such build or worker. */
  notFound: 4404,
  /** This client's caps. */
  clientLimit: 4429,
  /** The process could not start, or exited. */
  processEnded: 4500,
  /** The queue is full, the wait was too long, or the remote is in maintenance. */
  full: 4503,
  /** A limit ended the jail. */
  limit: 4507,
  /** The remote is draining for a deploy. */
  draining: 4512,
} as const;

/**
 * The words a close reason may be, by code: a fixed list, so that a reason
 * never holds a program's text, a ticket or a path.
 */
export const CLOSE_WORDS = {
  4400: ["bad-hello", "late-hello", "protocol"],
  4401: ["ticket"],
  4403: ["origin"],
  4404: ["unknown-build", "unknown-worker", "no-runtime"],
  4429: ["client-limit", "rate", "busy-sockets"],
  4500: ["start", "exited"],
  4503: ["queue-full", "queue-timeout", "maintenance"],
  4507: ["memory", "cpu", "processes", "output", "time", "idle"],
  4512: ["draining"],
} as const satisfies Record<number, readonly string[]>;

export type CloseWord = (typeof CLOSE_WORDS)[keyof typeof CLOSE_WORDS][number];

/** A close reason: `<word>`, or `<word>; retry=<seconds>`. */
export function closeReason(word: CloseWord, retrySeconds?: number): string {
  return retrySeconds === undefined
    ? word
    : `${word}; retry=${Math.max(1, Math.ceil(retrySeconds))}`;
}

/** The word and the retry time of a reason; undefined if it is not one the remote may send. */
export function parseCloseReason(
  code: number,
  reason: string,
): { word: CloseWord; retrySeconds?: number } | undefined {
  const match = /^([a-z-]+)(?:; retry=(\d{1,6}))?$/.exec(reason);
  const words = (CLOSE_WORDS as Record<number, readonly string[] | undefined>)[code];
  if (!match || !words?.includes(match[1] as string)) return undefined;
  return {
    word: match[1] as CloseWord,
    ...(match[2] === undefined ? {} : { retrySeconds: Number(match[2]) }),
  };
}

const NO_NUL = /^[^\0]*$/;
const STORE_PATH = /^\/nix\/store\/[0-9a-z]{32}-[A-Za-z0-9+._?=-]+$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The processes and threads a jail may hold (`pids`), each counted. At least 8: bubblewrap's
 * monitor and init and a runtime's own threads come before a worker's first. At most 2^22, the
 * kernel's `PID_MAX_LIMIT` on a 64-bit machine: the most a cgroup's `pids.max` takes, and the
 * most tasks there can be.
 */
export const JAIL_PIDS = { minimum: 8, maximum: 2 ** 22 } as const;

/** What a worker asks of its jail; the operator's caps win. */
export const limitsSchema = object({
  memoryMiB: optional(number({ integer: true, minimum: 16 })),
  cpuSeconds: optional(number({ integer: true, minimum: 1 })),
  wallSeconds: optional(number({ integer: true, minimum: 1 })),
  idleSeconds: optional(number({ integer: true, minimum: 1 })),
  /** A jail with more than half a CPU busy this long and no frame sent is ended. */
  busySeconds: optional(number({ integer: true, minimum: 1 })),
  /**
   * The processes and threads the worker needs. A remote whose cap is lower refuses the session
   * (4507 `processes`): fewer would fail inside the jail.
   */
  pids: optional(number({ integer: true, ...JAIL_PIDS })),
  /**
   * The size of the worker's directory (`PAIDIA_WORK`), and the largest file in it. What is
   * written there counts as memory.
   */
  diskMiB: optional(number({ integer: true, minimum: 1 })),
});
export type LimitsDecl = Infer<typeof limitsSchema>;

export const remoteWorkerSchema = refine(
  object({
    /**
     * The argv of the worker's process. `{engine}` in an argument stands for
     * the build's directory (a hosted worker's package files are there).
     */
    command: array(string({ minLength: 1, maxLength: 4096, pattern: NO_NUL }), { maxItems: 256 }),
    /** Names are shell-style identifiers; no value holds a NUL (a jail's arguments are NUL-separated). */
    env: optional(record(string({ maxLength: 4096, pattern: NO_NUL }))),
    /**
     * Store paths bound read-only into a jail: a `<hash>-<name>` entry directly in the Nix store,
     * never the root or a path above or beside the store (D99).
     */
    closure: array(string({ minLength: 1, maxLength: 4096, pattern: STORE_PATH }), {
      maxItems: 65536,
    }),
    /** What it asks for; the operator's caps win. */
    limits: optional(limitsSchema),
  }),
  (worker) => {
    for (const name of Object.keys(worker.env ?? {}))
      if (!ENV_NAME.test(name)) return `env: ${JSON.stringify(name)} is not a variable name`;
    return undefined;
  },
);
export type RemoteWorker = Infer<typeof remoteWorkerSchema>;

/** A native worker's entry as its author writes it: without `closure` it names no store path. */
export type NativeEntry = Omit<RemoteWorker, "closure"> & Partial<Pick<RemoteWorker, "closure">>;

const ENTRY_KEYS = ["command", "env", "closure", "limits"];

/**
 * The entries of the workers that declare `remote`, by worker id, as `paidia package` and `paidia engines` take
 * them (`--native`): each whole, so that both give it the same hash. Throws, naming the entry, for one that
 * does not fit, one of a worker that the package lacks or that declares no `remote`, and a key it does not know.
 */
export function nativeEntries(
  given: unknown,
  workers: readonly { id: string; remote?: unknown }[],
): Record<string, RemoteWorker> {
  if (typeof given !== "object" || given === null || Array.isArray(given))
    throw new Error("the native entries are no object of entries by worker id");
  const problems: string[] = [];
  const entries = Object.entries(given).flatMap(([id, entry]): [string, RemoteWorker][] => {
    const worker = workers.find((w) => w.id === id);
    const at = `the native entry ${JSON.stringify(id)}`;
    if (!worker?.remote) {
      const names = workers.flatMap((w) => (w.remote ? [w.id] : [])).join(", ") || "none";
      problems.push(`${at} is of no worker that declares \`remote\` (the package's: ${names})`);
      return [];
    }
    const read = validate(remoteWorkerSchema, { closure: [], ...Object(entry) });
    const unknown = Object.keys(Object(entry)).filter((key) => !ENTRY_KEYS.includes(key));
    if (unknown.length > 0) problems.push(`${at}: unknown: ${unknown.join(", ")}`);
    if (!read.ok) problems.push(`${at}: ${formatIssues(read.issues)}`);
    return read.ok ? [[id, read.value]] : [];
  });
  if (problems.length > 0) throw new Error(problems.join("\n"));
  // Without a prototype: a worker named `constructor` has no entry that nobody gave.
  return own(Object.fromEntries(entries));
}

/**
 * What a remote holds for one build of a package: `<engines>/<id>.<build>/remote.json`
 * next to the package's own files (docs/protocol.md §8.2). `build` is the
 * sha256 of the directory's `manifest.json`.
 */
export const remoteSpecSchema = refine(
  object({
    remote: literal(1),
    id: identifier,
    build: hexHash,
    workers: record(remoteWorkerSchema),
  }),
  (s) => {
    for (const id of Object.keys(s.workers))
      if (!validate(identifier, id).ok) return `${JSON.stringify(id)} is not a worker id`;
    return undefined;
  },
);
export type RemoteSpec = Infer<typeof remoteSpecSchema>;

/** JSON with sorted keys and no whitespace: the form whose hash names a worker's entry. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null)
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

const encoder = new TextEncoder();

/** The sha256 of bytes or text, as hex (Web Crypto: the page can use it too). */
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A worker's `remote.build`: the sha256 of its own entry in `remote.json`,
 * not of the file, so that the manifest's hash (which holds this one) and
 * `remote.json`'s `build` (which is the manifest's) are not circular.
 */
export const workerBuild = (entry: RemoteWorker): Promise<string> =>
  sha256Hex(canonicalJson(entry));

/**
 * What is wrong between a manifest, its bytes' hash and a `remote.json`
 * (D71): the spec is for this build and package, holds an entry for
 * each worker that declares `remote`, with the hash the manifest lists.
 * Each worker with variants but no `remote` is hosted: it may have an entry
 * too, or the operator's `worker world` command is written by the builder.
 */
export async function checkRemoteSpec(
  manifest: {
    id: string;
    workers: readonly { id: string; remote?: { build: string } | undefined }[];
  },
  manifestBuild: string | undefined,
  spec: RemoteSpec,
): Promise<string[]> {
  const problems: string[] = [];
  if (spec.id !== manifest.id) problems.push(`remote.json is for ${spec.id}, not ${manifest.id}`);
  if (manifestBuild !== undefined && spec.build !== manifestBuild)
    problems.push("remote.json's build is not the sha256 of manifest.json");
  const ids = new Set(manifest.workers.map((w) => w.id));
  for (const id of Object.keys(spec.workers))
    if (!ids.has(id)) problems.push(`remote.json has a worker ${id} that the manifest lacks`);
  for (const worker of manifest.workers) {
    const entry = spec.workers[worker.id];
    if (worker.remote) {
      if (!entry) problems.push(`worker ${worker.id}: remote.json has no entry`);
      else if ((await workerBuild(entry)) !== worker.remote.build)
        problems.push(`worker ${worker.id}: remote.build differs from the sha256 of its entry`);
    }
  }
  return problems;
}

/** What a ticket says. */
export interface TicketClaims {
  /** Unix seconds. */
  exp: number;
  /** The remote's own URL (`wss://run.example.org/`): a ticket for another remote is refused. */
  aud: string;
  /** An opaque subject: the remote's limits count per `sub`. */
  sub?: string;
}

const claims = object(
  {
    exp: number({ integer: true, minimum: 0 }),
    aud: string({ minLength: 1, maxLength: 512 }),
    sub: optional(string({ minLength: 1, maxLength: 256 })),
  },
  { strict: true },
);

/** The longest a ticket may live, in seconds. */
export const MAX_TICKET_SECONDS = 300;
const TICKET_VERSION = "v1";
/** The shortest ticket secret `signRemoteTicket` and `verifyRemoteTicket` take, in bytes. */
export const MIN_SECRET_BYTES = 16;

const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

function fromBase64Url(text: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return undefined;
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

const hmacKey = (secret: Uint8Array, usage: "sign" | "verify") =>
  crypto.subtle.importKey("raw", secret as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, [
    usage,
  ]);

/**
 * A ticket: `v1.<base64url claims>.<base64url HMAC-SHA-256(secret, "v1.<claims>")>`.
 * One algorithm, no `alg` field: there is nothing for a forger to choose. A
 * site's backend mints it after its own login; the page sends it in the
 * hello, never in a URL.
 */
export async function signRemoteTicket(
  secret: Uint8Array,
  options: { ttlSeconds: number; audience: string; subject?: string; now?: number },
): Promise<string> {
  if (!(options.ttlSeconds > 0 && options.ttlSeconds <= MAX_TICKET_SECONDS))
    throw new RangeError(`a ticket lives at most ${MAX_TICKET_SECONDS} s`);
  if (secret.byteLength < MIN_SECRET_BYTES)
    throw new RangeError(`the secret is shorter than ${MIN_SECRET_BYTES} bytes`);
  const payload: TicketClaims = {
    exp: Math.floor((options.now ?? Date.now()) / 1000) + Math.ceil(options.ttlSeconds),
    aud: options.audience,
    ...(options.subject === undefined ? {} : { sub: options.subject }),
  };
  const body = `${TICKET_VERSION}.${toBase64Url(encoder.encode(JSON.stringify(payload)))}`;
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(secret, "sign"), encoder.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(mac))}`;
}

export type TicketResult =
  | { ok: true; claims: TicketClaims }
  | { ok: false; reason: "malformed" | "signature" | "expired" | "audience" };

/**
 * Checks a ticket. The MAC is compared by Web Crypto's `verify`, which is
 * constant-time; only then is the payload read. A ticket that lives longer
 * than `MAX_TICKET_SECONDS` from now is refused too.
 */
export async function verifyRemoteTicket(
  secret: Uint8Array,
  ticket: string,
  options: { audience: string; now?: number },
): Promise<TicketResult> {
  if (secret.byteLength < MIN_SECRET_BYTES) return { ok: false, reason: "signature" };
  const parts = ticket.split(".");
  if (parts.length !== 3 || parts[0] !== TICKET_VERSION) return { ok: false, reason: "malformed" };
  const [version, payload, mac] = parts as [string, string, string];
  const macBytes = fromBase64Url(mac);
  const payloadBytes = fromBase64Url(payload);
  if (!macBytes || !payloadBytes) return { ok: false, reason: "malformed" };
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret, "verify"),
    macBytes as BufferSource,
    encoder.encode(`${version}.${payload}`),
  );
  if (!valid) return { ok: false, reason: "signature" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const result = validate(claims, parsed);
  if (!result.ok) return { ok: false, reason: "malformed" };
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  if (result.value.exp <= now || result.value.exp > now + MAX_TICKET_SECONDS)
    return { ok: false, reason: "expired" };
  if (result.value.aud !== options.audience) return { ok: false, reason: "audience" };
  return { ok: true, claims: result.value };
}

/** Whether `code` is one the remote sends to end a worker for a reason of the fixed list. */
export const isRemoteCloseCode = (code: number): boolean => Object.hasOwn(CLOSE_WORDS, code);

// What the page checks a remote's close reasons and subprotocols with: no script of the page may
// change it. The schemas are frozen as they are made.
freeze([CLOSE_WORDS, REMOTE_SUBPROTOCOLS, JAIL_PIDS]);
