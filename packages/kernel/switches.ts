/**
 * The page's side of the security switches (docs/plan.md D119, D134). Each place where a switch may
 * act is a member of `PageHooks`, and a function here asks for it: the page side of the switch
 * that gives that hook, a chunk loaded through the loader's guard when the switch says that the
 * page's value needs it (`loads`), once per switch and value. A value that needs none has no hook, so a
 * default page loads only autorun's, for the first playground that carries the mark (D123), and
 * threads', for the first engine with a variant that needs them (D160). Whether a program has a canvas
 * is answered without the chunk (`canvasAllowed`, D203), which comes with the first one that asks.
 *
 * A switch of an engine's start (`at: "engine"`) loads before the engine: `networkHooks` waits for
 * all of them. A chunk that fails to load, or whose answer has no usable hook for its switch, fails
 * what asked for it, never a start without the switch. Foreign code runs at the default and asks
 * for none (D115).
 *
 * The list of the switches, and the values they are asked for, are last parameters: a test gives a
 * switch more.
 */
import { PlaygroundError } from "../protocol/error.ts";
import { own } from "../protocol/freeze.ts";
import type { Policy } from "../protocol/manifest.ts";
import { SWITCHES } from "../sandbox/index.ts";
import { needsHook, type SwitchValues, switchValue } from "../sandbox/rules.ts";
import type {
  Autorun,
  CanvasFrame,
  FrameVariant,
  Hook,
  HookHosts,
  Launcher,
  MarkupText,
  PageHooks,
  PageHost,
  Switch,
} from "../sandbox/switch.ts";
import { sandboxSettings } from "./config.ts";
import { whyNotLoaded } from "../data/not-loaded.ts";

/** Any list of switches: the kernel's, or a test's. */
type AnySwitches = readonly Switch<unknown>[];

/** No hook. Nothing is inherited either: what a page's script put on `Object.prototype` is no hook. */
const none: PageHooks = Object.freeze(own({}));

/**
 * What loaded, by the switch itself and then its value: a switch of another list never answers for
 * the kernel's, whatever its id.
 */
const loaded = new WeakMap<Switch<unknown>, Map<string, Promise<PageHooks>>>();

/** Whether the kernel can ask `hook`: a function, or an object whose own members are functions (`PageHooks`). */
function usable(hook: unknown): boolean {
  const parts = typeof hook === "function" ? [hook] : Object.values(hook ?? {});
  return parts.length > 0 && parts.every((part) => typeof part === "function");
}

/** One switch's hooks for its value, loaded once per value; a failed load is not remembered, and is the start's error. */
function load(s: Switch<unknown>, host: HookHosts[Hook], values: SwitchValues): Promise<PageHooks> {
  const { rules } = s;
  const value = switchValue(values, rules);
  if (!rules.loads(value)) return Promise.resolve(none);
  const answers = loaded.get(s) ?? new Map<string, Promise<PageHooks>>();
  loaded.set(s, answers);
  const key = JSON.stringify(value);
  const known = answers.get(key);
  if (known) return known;
  const made = s
    .load()
    .catch(async (cause: unknown) => {
      throw await whyNotLoaded(`the sandbox switch "${rules.id}"`, cause);
    })
    .then((side) => side.page(value, host))
    .then((answer) => {
      const hooks = own(answer);
      // Without its hook the kernel would do what the switch is there to change.
      if (!usable(hooks[rules.hook]))
        throw new Error(`its page side gives no usable "${rules.hook}"`);
      return hooks;
    })
    .catch((cause: unknown) => {
      answers.delete(key);
      if (cause instanceof PlaygroundError) throw cause;
      throw new PlaygroundError(
        "package-invalid",
        `the sandbox switch "${rules.id}" does not work, so no engine starts: ${cause instanceof Error ? cause.message : String(cause)}`,
        {},
        { cause },
      );
    });
  answers.set(key, made);
  return made;
}

/** The hooks of the one switch that gives `hook`, for its value. */
async function ask<H extends Hook>(
  hook: H,
  host: HookHosts[H],
  switches: AnySwitches = SWITCHES,
  values: SwitchValues = sandboxSettings(),
): Promise<PageHooks> {
  const s = switches.find((s) => s.rules.hook === hook);
  return s ? load(s, host, values) : none;
}

/**
 * How this page's worker frames are opened, when a switch changes it (D105), else nothing; `host`
 * is what the registry lends. Every switch of an engine's start is loaded first.
 */
export async function networkHooks(
  host: PageHost,
  switches: AnySwitches = SWITCHES,
  values: SwitchValues = sandboxSettings(),
): Promise<PageHooks> {
  const atStart = switches.filter((s) => s.rules.at === "engine");
  await Promise.all(atStart.map((s) => load(s, host, values)));
  return ask("launcher", host, switches, values);
}

/** A switch and the page's value, for a message to a developer. */
const said = ({ rules }: Switch<unknown>, values: SwitchValues): string =>
  `the page's sandbox.${rules.id} is ${rules.describe(switchValue(values, rules))}`;

/** The switch whose value opens this page's worker frames in place of the default's, if one is set (D105). */
const opener = (switches: AnySwitches, values: SwitchValues) =>
  switches.find(
    ({ rules }) => rules.hook === "launcher" && rules.loads(switchValue(values, rules)),
  );

/** Whether a program in this page's worker frames may reach outside them: a switch opens the frames. */
export const framesReachOut = (
  switches: AnySwitches = SWITCHES,
  values: SwitchValues = sandboxSettings(),
): boolean => opener(switches, values) !== undefined;

/**
 * Why the page's settings let no engine have an isolated frame (D160), if they do: the switch that
 * opens one is off, or another switch has worker frames of its own, and the build makes no document
 * for both.
 */
export function isolationRefused(
  switches: AnySwitches = SWITCHES,
  values: SwitchValues = sandboxSettings(),
): string | undefined {
  const own = switches.find((s) => s.rules.hook === "isolated");
  if (own && !own.rules.loads(switchValue(values, own.rules))) return said(own, values);
  const other = opener(switches, values);
  return other && `${said(other, values)}, and no frame is built for it that is isolated too`;
}

/**
 * Opens an isolated frame (D160), through the page side of the switch that gives one. Rejects where
 * `isolationRefused` says why there is none, and where the frame's workers share no memory.
 */
export async function openIsolated(
  host: PageHost,
  policy: Policy,
  switches: AnySwitches = SWITCHES,
  values: SwitchValues = sandboxSettings(),
): Promise<Launcher> {
  const refused = isolationRefused(switches, values);
  const open =
    refused === undefined ? (await ask("isolated", host, switches, values)).isolated : undefined;
  if (!open) throw new Error(refused ?? "no switch gives an isolated frame");
  return open(policy);
}

/** Whose own renderers may run, when a switch lets any, else nothing. */
export const rendererHooks = (): Promise<PageHooks> => ask("renderer", undefined);

/** Whether the page lets a site package's own renderers run. */
export async function rendererAllowed(id: string): Promise<boolean> {
  return (await rendererHooks()).renderer?.allows(id) === true;
}

/** The frame for a package's renderer that compiles WebAssembly (D273); none where no package's own renderer runs. */
export async function wasmRendererFrame(): Promise<FrameVariant | undefined> {
  return (await rendererHooks()).renderer?.wasmFrame();
}

/** How Markdown is shown as text, when a switch says so (D122); none when it is made into nodes. */
export async function markupText(): Promise<MarkupText | undefined> {
  return (await ask("markup", undefined)).markup;
}

/** Whether a program of the site's own code may have a canvas (D203): the switch that shows one says so. */
export const canvasAllowed = (): boolean => needsHook(sandboxSettings(), "canvas");

/** What shows a program's canvas and reads what its frame says (D203); none while the switch is off. */
export async function canvasFrame(): Promise<CanvasFrame | undefined> {
  return (await ask("canvas", undefined)).canvas;
}

/**
 * Why the page starts nothing that the reader did not ask for (D109 row 4, D175), if it says so:
 * the switch of what runs by itself is off.
 */
export function unaskedRefused(
  switches: AnySwitches = SWITCHES,
  values: SwitchValues = sandboxSettings(),
): string | undefined {
  const s = switches.find((s) => s.rules.hook === "autorun");
  return s && !s.rules.loads(switchValue(values, s.rules)) ? said(s, values) : undefined;
}

/** The rules of when a marked playground runs (D123), loaded for the first one; none when the site refuses every mark. */
export async function autorunGate(host: PageHost): Promise<Autorun | undefined> {
  return (await ask("autorun", host)).autorun;
}
