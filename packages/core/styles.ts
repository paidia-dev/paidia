/**
 * Stylesheets a page adds to the shadow roots of its playgrounds (docs/plan.md
 * D76). Constructed stylesheets only: no `<style>` element and no `style`
 * attribute, so a strict page policy is not involved.
 *
 * Every shadow root a playground makes (an element's, and the editor's, also
 * when a page's own view holds the editor) is given, in this order: the sheet the code needs (`required`), the default look
 * (`defaults`, unless dropped), then the page's sheets in the order they were
 * added. A sheet added later reaches roots that exist already.
 *
 * The state is kept under a global symbol, so that two copies of this module
 * on a page (the elements' bundle and an app's own, say) share it.
 */

/** What a root adopts besides the page's sheets. */
export interface RootSheets {
  /** What function needs: hidden text for screen readers, the editor's layout. */
  required: CSSStyleSheet;
  /** The default look. */
  defaults: CSSStyleSheet;
  /** True for a root whose default look is dropped (the `unstyled` attribute). */
  unstyled?: () => boolean;
}

interface State {
  added: CSSStyleSheet[];
  /** Parts of the default look that load when first used (marks, bands, compare; D90, D140). */
  lazy: CSSStyleSheet[];
  /** The sheet made for each text given to `addDefaultSheet`: a text given twice is one sheet. */
  texts?: Map<string, CSSStyleSheet>;
  defaults: boolean;
  roots: Set<WeakRef<ShadowRoot>>;
  plans: WeakMap<ShadowRoot, RootSheets>;
  /** What each root adopted last, so a later call replaces exactly that. */
  applied: WeakMap<ShadowRoot, CSSStyleSheet[]>;
}

const KEY = Symbol.for("paidia.styles");

function state(): State {
  const g = globalThis as unknown as Record<symbol, State | undefined>;
  g[KEY] ??= {
    added: [],
    lazy: [],
    defaults: true,
    roots: new Set(),
    plans: new WeakMap(),
    applied: new WeakMap(),
  };
  return g[KEY];
}

/** A constructed stylesheet from CSS text. */
export function sheetOf(css: string): CSSStyleSheet {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  return sheet;
}

function apply(root: ShadowRoot): void {
  const s = state();
  const plan = s.plans.get(root);
  if (!plan) return;
  const before = new Set(s.applied.get(root));
  const ours = [
    plan.required,
    ...(s.defaults && !plan.unstyled?.() ? [plan.defaults, ...s.lazy] : []),
    ...s.added,
  ];
  // Sheets that are not ours (CodeMirror's) stay where they are, ahead of ours.
  root.adoptedStyleSheets = [...root.adoptedStyleSheets.filter((x) => !before.has(x)), ...ours];
  s.applied.set(root, ours);
}

/**
 * A slot in an editor's shadow root, kept when the editor goes: what the page draws in the host
 * on the `none` rung (the static code) shows through it then. While an editor is there the host
 * holds nothing else, so the slot shows nothing.
 */
export function keepSlot(root: ShadowRoot): void {
  if (!root.querySelector(":scope > slot")) root.prepend(document.createElement("slot"));
}

/** Gives a shadow root its sheets and keeps them current as the page adds more. */
export function adoptStyles(root: ShadowRoot, sheets: RootSheets): void {
  const s = state();
  const known = s.plans.has(root);
  s.plans.set(root, sheets);
  if (!known) s.roots.add(new WeakRef(root));
  apply(root);
}

/** Whether an element's attribute `unstyled` drops its default look. */
export const isUnstyled = (host: Element): boolean =>
  (host.getAttribute("unstyled") ?? "false") !== "false";

/** Re-applies the sheets to every root: after an `unstyled` attribute changed. */
export function refreshStyles(): void {
  const s = state();
  for (const ref of s.roots) {
    const root = ref.deref();
    if (root) apply(root);
    else s.roots.delete(ref);
  }
}

/**
 * Adds a stylesheet to every playground's shadow roots, present and future,
 * after the default look, so that its rules win at equal specificity. A
 * string is made into a constructed stylesheet. Returns a function that
 * removes it.
 */
export function addStyleSheet(sheet: CSSStyleSheet | string): () => void {
  const s = state();
  const added = typeof sheet === "string" ? sheetOf(sheet) : sheet;
  s.added.push(added);
  refreshStyles();
  return () => {
    const at = s.added.indexOf(added);
    if (at < 0) return;
    s.added.splice(at, 1);
    refreshStyles();
  };
}

/**
 * Adds a part of the default look that a page downloads only when it first needs it: it goes
 * to every root with the default look, right after it, and goes with it when a page drops the
 * look (`unstyled`). A sheet given twice, or the same text twice, is added once.
 */
export function addDefaultSheet(sheet: CSSStyleSheet | string): void {
  const s = state();
  let added: CSSStyleSheet;
  if (typeof sheet === "string") {
    // A state an older copy of this module made has no `texts` yet.
    s.texts ??= new Map();
    added = s.texts.get(sheet) ?? sheetOf(sheet);
    s.texts.set(sheet, added);
  } else added = sheet;
  if (s.lazy.includes(added)) return;
  s.lazy.push(added);
  refreshStyles();
}

/**
 * Turns the default look off (`false`) or back on, for every playground. What
 * function needs stays. An `unstyled` attribute does the same for one element.
 */
export function setDefaultStyles(on: boolean): void {
  state().defaults = on;
  refreshStyles();
}
