// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The threads switch on the page (docs/plan.md D109 row 31, D160): opens a frame whose workers
 * share memory, for a site package's variant that needs threads. The document is the build's copy of the
 * default's (`frame/threads/<policy>/`), opened as every other: `sandbox="allow-scripts"`, an opaque
 * origin, the same reported policy. Only its response differs (`./build.ts`).
 *
 * Whether its workers share memory is measured in a worker of that frame, before anything of a
 * package runs in it, and never read from the frame's own `crossOriginIsolated` (WebKit's frame says
 * no while its workers share) or from the browser's name. So it also holds on a page that its
 * site isolates whole, and fails where the browser has no `Document-Isolation-Policy` or the host
 * sends no header. A page loads this file only for the first engine whose package has such a variant.
 */
import type { FrameVariant, Launcher, PageHooks, PageHost } from "../switch.ts";
import type { Threads } from "./validate.ts";

/** The documents the build made for a directory with a threaded package. */
export const frameVariant: FrameVariant = Object.freeze<FrameVariant>({
  directory: "threads",
  isolated: true,
  listed: (index, kind) => index.isolatedFrames?.[kind],
  missing: "threads: it was built from packages that need none",
  text: () => {
    throw new Error(
      "an inline frame has no response header to isolate it: serve the frame documents from the page's origin",
    );
  },
});

/** How long the frame's workers have to show that they share memory, in ms. */
const PROBE_MS = 10_000;

/**
 * The probe, as the entry of a worker in the frame's world: shares four bytes with a worker of its own,
 * which writes to them. It waits for a message, never in `Atomics.wait`: a worker that blocks
 * cannot start another.
 */
const PROBE = `playground.starting(new Promise(function (resolve, reject) {
  if (self.crossOriginIsolated !== true || typeof SharedArrayBuffer !== "function")
    return reject(new Error("its workers are not cross-origin isolated"));
  var shared = new Int32Array(new SharedArrayBuffer(4));
  var other = new Worker(URL.createObjectURL(new Blob(
    ["onmessage = function (e) { Atomics.store(e.data, 0, 1); postMessage(0); }"],
    { type: "text/javascript" })));
  other.onerror = function () { reject(new Error("a worker in it starts no other")); };
  other.onmessage = function () {
    other.terminate();
    if (Atomics.load(shared, 0) === 1) resolve();
    else reject(new Error("its workers share no memory"));
  };
  other.postMessage(shared);
}));`;

/** Resolves once a worker in the frame has shared memory with another; rejects if none does. */
async function sharesMemory(launcher: Launcher): Promise<void> {
  const files = { "probe.js": new Blob([PROBE], { type: "text/javascript" }) };
  const probe = launcher.start("probe", "probe.js", false, files);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("its workers did not answer")), PROBE_MS);
  });
  try {
    await Promise.race([probe.ready, late]);
  } finally {
    clearTimeout(timer);
    probe.stop();
  }
}

/** Why the frame at `url` gives no shared memory, for the site's developer: its host's headers, or the browser. */
async function reason(url: string): Promise<string> {
  const headers = await fetch(url).then(
    (response) => response.headers,
    () => undefined,
  );
  // By its value: `none` is as no header.
  if (headers && !/^\s*isolate-and-/.test(headers.get("Document-Isolation-Policy") ?? ""))
    return "the host sends no Document-Isolation-Policy header that isolates the frame documents (docs/hosts.md)";
  if (!isSecureContext) return "the page is not served over https";
  return "this browser isolates no frame by Document-Isolation-Policy, and the page is not cross-origin isolated, or the frame's workers failed";
}

export function page(_: Threads, host: PageHost): PageHooks {
  return {
    isolated: async (policy) => {
      const source = await host.frameSource(policy, frameVariant);
      const { url } = source as { url: string };
      const launcher = await host.openFrame(url, { policy });
      try {
        await sharesMemory(launcher);
      } catch (cause) {
        launcher.close();
        const found = cause instanceof Error ? cause.message : String(cause);
        throw new Error(`${await reason(url)} (${found})`, { cause });
      }
      return launcher;
    },
  };
}
