/**
 * The first code in a package's worker. The frame builds the worker's
 * script as `"use strict"; (${bootstrap})(${installWorld})` and starts it from
 * a blob: URL, so this function uses nothing from outside its body.
 *
 * It waits for the frame's boot message (the package's files, the entry, a
 * private control port), installs the worker's world (./world.ts), then runs
 * the entry: `importScripts` for a classic worker, `import()` for a module.
 * For a variant that reads an interrupt word (docs/plan.md D165) it makes the
 * word first, where workers share memory, and gives it to the world and, on the
 * control port, to the frame. The worker makes it, not the frame: WebKit's frame
 * cannot post shared memory to a worker that has it.
 * On the control port it says `ready` once the entry ran and every promise
 * it gave `playground.starting` resolved, `unavailable` if it threw or
 * rejected before that, `failed` for an unhandled rejection after, and
 * `refused` for each request the world turned down. A rejection whose event
 * the package's listener prevented is handled, as an error is: the browser
 * hands the frame no error that a listener here prevented. The port is
 * the bootstrap's alone: the package's code cannot reach it, even through a
 * method it replaces, nor (the script is strict) a function here that speaks
 * on it, so it cannot speak for the frame.
 *
 * Where the frame compiles WebAssembly (`compiles`, docs/plan.md D161), the
 * world asks it for the Module of one of the package's files, on the same
 * port: `module` with a number, the compile options, and either the file's
 * path or bytes that may be one (transferred). The frame answers `module`
 * with the number, its Module or `null`, and the bytes given back.
 *
 * A lazy file (docs/plan.md D189) is asked for there too, by its path alone, once
 * while it is on its way: `file` with the path. The frame answers `file` with the
 * path and the Blob, or with a `message` that says why it did not come.
 *
 * The canvas of a run (docs/plan.md D203) comes there: `canvas` with the run's `id` and the
 * `OffscreenCanvas`. The world gives it to whoever asks for that run's, before it came or after, once.
 * Its last picture goes back beside the worker's own messages, `picture` with the `id` and an `ImageBitmap`:
 * on the control port it could come after the run's answer.
 */
import type { installWorld as InstallWorld } from "./world.ts";

export interface Boot {
  type: "boot";
  files: Record<string, Blob>;
  /** The paths of the files that come once they are asked for (D189). */
  lazy?: readonly string[];
  entry: string;
  module: boolean;
  control: MessagePort;
  /** The origins the frame's own policy lists for `connect-src` (D105); none by default. */
  network?: string[];
  /** Whether the frame compiles the package's WebAssembly for the world (D161). */
  compiles?: boolean;
  /** Whether the variant reads an interrupt word (D165). */
  interrupt?: boolean;
}

export function bootstrap(install: typeof InstallWorld): void {
  const scope = self as unknown as Parameters<typeof InstallWorld>[0] & {
    importScripts?: (...urls: string[]) => void;
    addEventListener(type: string, listener: (event: MessageEvent) => void, capture?: true): void;
    removeEventListener(type: string, listener: (event: MessageEvent) => void): void;
  };
  const onBoot = (event: MessageEvent) => {
    const boot = event.data as Partial<Boot> | null;
    if (typeof boot !== "object" || boot === null || boot.type !== "boot") return;
    scope.removeEventListener("message", onBoot);
    const { control, entry, module } = boot as Boot;
    const files = new Map(Object.entries((boot as Boot).files));
    // Taken once, before the package runs: a call goes through no method the package can replace
    // (`MessagePort.prototype.postMessage`, `MessageEvent.prototype.data`, `Function.prototype.call`),
    // so none of them is ever handed the port.
    const post = control.postMessage.bind(control) as (m: unknown, t: Transferable[]) => void;
    const dataOf = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data")?.get;
    const apply = Reflect.apply;
    const say = (message: object) => post(message, []);
    const later = setTimeout; // Taken now, as `post` is.
    const send = self.postMessage.bind(self) as (m: unknown, t: Transferable[]) => void;
    const reason = (error: unknown) => {
      const said = String(error);
      const stack = (error instanceof Error && error.stack) || said;
      // Only Chromium's stack begins with what the error says.
      return stack.includes(said) ? stack : `${said}\n${stack}`;
    };
    let ready = false;

    // The world's requests for a Module and the frame's answers, by number (D161).
    let asked = 0;
    type Answer = { module?: WebAssembly.Module; bytes?: ArrayBuffer };
    const answers = new Map<number, (answer: Answer) => void>();
    const Module = (boot as Boot).compiles ? WebAssembly.Module : undefined;
    // The lazy files on their way, by path (D189): the world asks for each once at a time.
    const { lazy = [] } = boot as Boot;
    const coming = new Map<string, { come(file: Blob): void; not(why: Error): void }>();
    // The canvases that nobody asked for yet, and who waits for one, by the run (D203).
    const canvases = new Map<number, OffscreenCanvas>();
    const drawers = new Map<number, (canvas: OffscreenCanvas) => void>();
    control.onmessage = (event: MessageEvent) => {
      const said = (dataOf === undefined ? undefined : apply(dataOf, event, [])) as {
        type?: unknown;
        id?: unknown;
        module?: unknown;
        bytes?: unknown;
        path?: unknown;
        file?: unknown;
        canvas?: unknown;
        message?: unknown;
      };
      if (said?.type === "canvas") {
        const id = said.id as number;
        const drawer = drawers.get(id);
        drawers.delete(id);
        if (drawer) drawer(said.canvas as OffscreenCanvas);
        else canvases.set(id, said.canvas as OffscreenCanvas);
        return;
      }
      if (said?.type === "file") {
        const asker = coming.get(said.path as string);
        coming.delete(said.path as string);
        if (said.file instanceof Blob) asker?.come(said.file);
        else asker?.not(new Error(String(said.message)));
        return;
      }
      const answer = typeof said?.id === "number" ? answers.get(said.id) : undefined;
      if (said?.type !== "module" || answer === undefined) return;
      answers.delete(said.id as number);
      answer({
        ...(Module && said.module instanceof Module ? { module: said.module } : {}),
        ...(said.bytes instanceof ArrayBuffer ? { bytes: said.bytes } : {}),
      });
    };
    const canvas = (request: number) =>
      new Promise<OffscreenCanvas>((resolve) => {
        const came = canvases.get(request);
        canvases.delete(request);
        if (came) resolve(came);
        else drawers.set(request, resolve);
      });
    const picture = (id: number, picture: ImageBitmap) =>
      send({ type: "picture", id, picture }, [picture]);
    const compiled = (
      of: { file: string } | { bytes: ArrayBuffer },
      options: WebAssembly.WebAssemblyCompileOptions | undefined,
    ) => {
      const id = ++asked;
      const answer = new Promise<Answer>((resolve) => answers.set(id, resolve));
      post(
        // The type and the number last: whatever `of` is, this is a module's request.
        { ...of, ...(options === undefined ? {} : { options }), type: "module", id },
        "bytes" in of ? [of.bytes] : [],
      );
      return answer;
    };
    const get = (path: string) =>
      new Promise<Blob>((come, not) => {
        coming.set(path, { come, not });
        post({ type: "file", path }, []);
      });

    /**
     * The classic worker that stands for a module worker: it keeps the messages that come while the
     * module loads and gives them to it in their order, as a module worker's own queue does.
     */
    const bootModule = (url: string) => {
      const early: MessageEvent[] = [];
      const keep = (event: MessageEvent) => {
        event.stopImmediatePropagation();
        early.push(event);
      };
      addEventListener("message", keep);
      import(/* @vite-ignore */ url).then(
        () => {
          removeEventListener("message", keep);
          for (const { data, ports } of early)
            dispatchEvent(new MessageEvent("message", { data, ports: [...ports] }));
        },
        // An error of the worker, as a module that does not load is one.
        (error: unknown) => reportError(error),
      );
    };
    // Measured here, in the worker: a frame's own flag may say no while its workers share (D160).
    const shares = self.crossOriginIsolated === true && typeof SharedArrayBuffer === "function";

    const word =
      shares && (boot as Boot).interrupt ? new Int32Array(new SharedArrayBuffer(8)) : undefined;
    if (word) say({ type: "interrupt", word });

    const native = scope.importScripts?.bind(scope);
    const started = install(scope, {
      files,
      ...(lazy.length > 0 ? { lazy: { paths: lazy, get } } : {}),
      network: (boot as Boot).network ?? [],
      ...(Module ? { compiled } : {}),
      ...(shares ? { threads: bootModule } : {}),
      ...(word ? { interrupt: word } : {}),
      canvas,
      picture,
      url: (path) => URL.createObjectURL(files.get(path) as Blob),
      ...(native ? { importScripts: (url: string) => native(url) } : {}),
      refused: (what) => say({ type: "refused", what }),
    });
    // First, before any listener of the package can stop the event. Whether one prevented it shows in
    // a later task: a microtask would run between two listeners.
    const onRejection = (event: PromiseRejectionEvent) => {
      later(() => {
        if (event.defaultPrevented) return;
        say({ type: ready ? "failed" : "unavailable", message: reason(event.reason) });
      });
    };
    scope.addEventListener(
      "unhandledrejection",
      onRejection as unknown as (event: MessageEvent) => void,
      true,
    );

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
