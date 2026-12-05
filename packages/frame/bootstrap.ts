/**
 * The first code in a package's worker. The frame builds the worker's
 * script as `(${bootstrap})(${installWorld})` and starts it from a blob:
 * URL, so this function uses nothing from outside its body.
 *
 * It waits for the frame's boot message (the package's files, the entry, a
 * private control port), installs the worker's world (./world.ts), then runs
 * the entry: `importScripts` for a classic worker, `import()` for a module.
 * On the control port it says `ready` once the entry ran and every promise
 * it gave `playground.starting` resolved, `unavailable` if it threw or
 * rejected before that, `failed` for an unhandled rejection after, and
 * `refused` for each request the world turned down. The port is
 * the bootstrap's alone: the package's code cannot reach it, so it cannot
 * speak for the frame.
 */
import type { installWorld as InstallWorld } from "./world.ts";

export interface Boot {
  type: "boot";
  files: Record<string, Blob>;
  entry: string;
  module: boolean;
  control: MessagePort;
  /** The origins the frame's own policy lists for `connect-src` (D105); none by default. */
  network?: string[];
}

export function bootstrap(install: typeof InstallWorld): void {
  const scope = self as unknown as Parameters<typeof InstallWorld>[0] & {
    importScripts?: (...urls: string[]) => void;
    addEventListener(type: string, listener: (event: MessageEvent) => void): void;
    removeEventListener(type: string, listener: (event: MessageEvent) => void): void;
  };
  const onBoot = (event: MessageEvent) => {
    const boot = event.data as Partial<Boot> | null;
    if (typeof boot !== "object" || boot === null || boot.type !== "boot") return;
    scope.removeEventListener("message", onBoot);
    const { control, entry, module } = boot as Boot;
    const files = new Map(Object.entries((boot as Boot).files));
    const say = (message: object) => control.postMessage(message);
    const reason = (error: unknown) =>
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    let ready = false;

    const native = scope.importScripts?.bind(scope);
    const started = install(scope, {
      files,
      network: (boot as Boot).network ?? [],
      url: (path) => URL.createObjectURL(files.get(path) as Blob),
      ...(native ? { importScripts: (url: string) => native(url) } : {}),
      refused: (what) => say({ type: "refused", what }),
    });
    scope.addEventListener("unhandledrejection", ((event: PromiseRejectionEvent) => {
      say({ type: ready ? "failed" : "unavailable", message: reason(event.reason) });
    }) as unknown as (event: MessageEvent) => void);

    const playground = (scope as { playground?: { url(path: string): string } }).playground;
    const load = (async () => {
      if (module)
        await import(/* @vite-ignore */ (playground as { url(p: string): string }).url(entry));
      else (scope.importScripts as (...urls: string[]) => void)(entry);
      await started();
    })();
    load.then(
      () => {
        ready = true;
        say({ type: "ready" });
      },
      (error: unknown) => say({ type: "unavailable", message: reason(error) }),
    );
  };
  scope.addEventListener("message", onBoot);
}
