// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What runs in the frame that shows a program's canvas (docs/plan.md D203): the framework's own code,
 * handed to the renderer frame as a module. It makes the `<canvas>`, hands its `OffscreenCanvas` to
 * the page once, and sends what the reader does on it while it has the focus. It runs nothing of the
 * program, tells the page of no pixel and never takes the focus.
 *
 * - The canvas is in a box, which has the name, the role and the focus, so that these stay when the
 *   canvas is replaced. The box can have the focus only while a program reads it.
 * - Keys and the pointer go out together, at most once for each picture of the page's, a moved pointer
 *   as its last place. Tab moves on as everywhere, and Escape leaves: the page takes the focus. A key
 *   that is part of a composition is none. When the focus goes, or the program is to stand still, what is
 *   down comes up.
 * - Once the program is done, a canvas with its last picture takes the place of the one it draws on. The
 *   picture comes from the worker, through the sandbox frame, on a port that goes with the canvas; without
 *   one the words stand there. The canvas itself is never read: Firefox waits for the worker to give what
 *   is on it, up to ten seconds, and the site's page waits with it. Where the worker ended with the run,
 *   nothing can draw any more, and a browser may take the picture away: the words stand under the canvas.
 *
 * The function is put into the frame as source: it uses nothing from outside its body.
 */
import type { CanvasInput } from "../../protocol/canvas.ts";
import type { CanvasShown } from "../switch.ts";

/** `box`: the element that the renderer frame gives a module, in the page's language. */
function render({ port, ...first }: CanvasShown & { port: MessagePort }, box: HTMLElement): void {
  const root = document.documentElement;
  let state: CanvasShown = first;
  /** The program's canvas: it draws on it from its worker. */
  const live = document.createElement("canvas");
  live.width = live.height = 1;
  live.ariaHidden = "true";
  const hint = document.createElement("p");
  hint.hidden = true;
  hint.id = "hint";
  /** The words, seen where there is no picture, or where it may be gone. */
  const words = document.createElement("p");
  /** What is in the box: the program's canvas, its last picture, or the words. */
  let holds: "live" | "picture" | "words" = "live";
  words.ariaHidden = "true";
  const style = document.createElement("style");
  document.head.append(style);
  box.replaceChildren(live);
  box.after(words, hint);

  const quiet = () => state.held || state.over !== undefined;
  /** What the reader did since the last message. */
  let queue: CanvasInput[] = [];
  let due = 0;
  const flush = () => {
    cancelAnimationFrame(due);
    due = 0;
    if (queue.length > 0) port.postMessage({ type: "input", events: queue });
    queue = [];
  };
  const say = (event: CanvasInput) => {
    const last = queue.at(-1);
    if (event.type === "pointer" && last?.type === "pointer" && last.buttons === event.buttons)
      queue.pop();
    queue.push(event);
    if (queue.length === 64) flush();
    else due ||= requestAnimationFrame(flush);
  };

  /** The keys that are down, as they went down, and the pointer. */
  const down = new Map<string, CanvasInput & { type: "key" }>();
  let pointer: (CanvasInput & { type: "pointer" }) | undefined;
  const release = () => {
    for (const key of down.values()) say({ ...key, down: false, repeat: false });
    down.clear();
    if (pointer?.buttons) say({ ...pointer, buttons: 0 });
    pointer = undefined;
    flush();
  };
  const has = () => document.activeElement === box;

  const onKey = (event: KeyboardEvent) => {
    const { key, code, repeat, shiftKey: shift, ctrlKey: ctrl, altKey: alt, metaKey: meta } = event;
    if (key === "Tab" || key === "Escape" || !state.keys || quiet()) return;
    if (event.isComposing || /^(Dead|Process|Compose|Unidentified)$/.test(key)) return;
    const pressed = event.type === "keydown";
    // What would scroll the page, search in it or go back in it; a shortcut stays the browser's.
    if (!ctrl && !alt && !meta && !/^F\d/.test(key)) event.preventDefault();
    if (!pressed && !down.has(code)) return;
    const said = { type: "key" as const, key: key.slice(0, 32), code: code.slice(0, 32) };
    const all = { ...said, down: pressed, repeat, shift, ctrl, alt, meta };
    if (pressed) down.set(code, all);
    else down.delete(code);
    say(all);
  };
  box.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return onKey(event);
    event.preventDefault();
    box.blur();
    port.postMessage({ type: "leave" });
  });
  box.addEventListener("keyup", onKey);
  box.addEventListener("blur", () => {
    release();
    if (state.over) dress();
  });

  const onPointer = (event: PointerEvent) => {
    if (!state.pointer || quiet() || !event.isPrimary) return;
    const { left, top, width, height } = box.getBoundingClientRect();
    const at = (place: number, size: number, units: number) =>
      Math.min(Math.max((place / size) * units, 0), units);
    pointer = {
      type: "pointer",
      x: at(event.clientX - left, width, state.width),
      y: at(event.clientY - top, height, state.height),
      buttons: event.buttons & 31,
    };
    if (event.type === "pointerdown") box.setPointerCapture(event.pointerId);
    if (has()) say(pointer);
  };
  for (const name of ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const)
    box.addEventListener(name, onPointer);
  // The press that gives the canvas the focus counts, once it has it.
  box.addEventListener("focus", () => {
    if (pointer?.buttons) say(pointer);
  });

  /** Puts the last picture in the place of the canvas, or the words where there is none. */
  const keep = (picture: unknown) => {
    const kept = document.createElement("canvas");
    const context = picture instanceof ImageBitmap ? kept.getContext("2d") : null;
    if (context) {
      const { width, height, ratio } = state;
      kept.width = Math.max(1, Math.round(width * ratio));
      kept.height = Math.max(1, Math.round(height * ratio));
      kept.ariaHidden = "true";
      context.drawImage(picture as ImageBitmap, 0, 0, kept.width, kept.height);
    }
    if (picture instanceof ImageBitmap) picture.close();
    holds = context ? "picture" : "words";
    box.replaceChildren(context ? kept : words);
    dress();
  };

  /** Gives the box and the document what the state says. */
  function dress(): void {
    const { width, height, alt, keys, pointer, over, scheme, ground, accent, ring } = state;
    // While the focus is on it, a box stays one that can have it.
    const takes = (keys || pointer) && (!over || has());
    box.setAttribute("role", takes && !over ? "application" : "img");
    box.setAttribute("aria-label", alt);
    if (takes) box.tabIndex = 0;
    else box.removeAttribute("tabindex");
    hint.textContent = state.hint;
    words.textContent = alt;
    words.hidden = holds === "picture" || (holds === "live" && over !== "cut");
    if (takes && !over) box.setAttribute("aria-describedby", hint.id);
    else box.removeAttribute("aria-describedby");
    // As for a drawn page, a dark document in the light one around it is given the page's colour.
    const dark = scheme === "dark" ? `;background:${ground ?? "Canvas"}` : "";
    const shape = holds === "words" ? "" : `;aspect-ratio:${width}/${height}`;
    const text = `:root{color-scheme:${scheme}${dark}}
body{margin:0;padding:${ring}px}
div{width:${width}px;max-width:100%${shape};outline:0}
div:focus{outline:2px solid ${accent || "Highlight"}${pointer ? ";touch-action:pinch-zoom" : ""}}
canvas{display:block;width:100%;height:100%}
p{margin:${ring}px 0 0}`;
    if (style.textContent !== text) style.textContent = text;
  }

  function show(next: CanvasShown): void {
    const { over, held } = state;
    state = next;
    if (quiet() && !held && !over) release();
    dress();
  }
  root.style.overflow = "hidden";
  port.onmessage = (event: MessageEvent) => show(event.data as CanvasShown);
  show(first);
  const canvas = live.transferControlToOffscreen();
  const { port1, port2: last } = new MessageChannel();
  // The first message alone: one that was on its way when the port closed is none.
  port1.onmessage = ({ data }: MessageEvent) => {
    port1.onmessage = null;
    port1.close();
    keep(data);
  };
  port.postMessage({ type: "canvas", canvas, last }, [canvas, last]);
}

/** The module's source. */
export const CANVAS_RENDERER = `export const render = ${render.toString()};`;
