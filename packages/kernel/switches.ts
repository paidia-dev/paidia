/**
 * The page's side of the security switches (docs/plan.md D119, D134). Each place where a switch may
 * act is a member of `PageHooks`, and a function here asks for it: the page side of the switch
 * that gives that hook, a chunk loaded through the loader's guard when the switch says that the
 * page's value needs it (`loads`), once per switch and value. A value that needs none has no hook, so a
 * default page loads only autorun's, for the first playground that carries the mark (D123).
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
import { SWITCHES } from "../sandbox/index.ts";
import { type SwitchValues, switchValue } from "../sandbox/rules.ts";
import type {
  Autorun,
  Hook,
  HookHosts,
  MarkupText,
  PageHooks,
  PageHost,
  Switch,
} from "../sandbox/switch.ts";
import { sandboxSettings } from "./config.ts";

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
      throw new PlaygroundError(
        "package-invalid",
        `the sandbox switch "${rules.id}" did not load, so no engine starts: ${cause instanceof Error ? cause.message : String(cause)}`,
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

/** Whose own renderers may run, when a switch lets any, else nothing. */
export const rendererHooks = (): Promise<PageHooks> => ask("renderer", undefined);

/** Whether the page lets a site package's own renderers run. */
export async function rendererAllowed(id: string): Promise<boolean> {
  return (await rendererHooks()).renderer?.(id) === true;
}

/** How Markdown is shown as text, when a switch says so (D122); none when it is made into nodes. */
export async function markupText(): Promise<MarkupText | undefined> {
  return (await ask("markup", undefined)).markup;
}

/** The rules of when a marked playground runs (D123), loaded for the first one; none when the site refuses every mark. */
export async function autorunGate(host: PageHost): Promise<Autorun | undefined> {
  return (await ask("autorun", host)).autorun;
}
