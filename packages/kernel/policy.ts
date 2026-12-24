/**
 * What the page's own Content-Security-Policy refuses of what the kernel asks for (docs/plan.md D226).
 * A browser says of a refused request only that it failed, and of a refused frame nothing; it names the
 * directive in an event of its own (`securitypolicyviolation`), which this module hears while a request
 * or a frame is on its way.
 */

/** The directives that let the kernel's requests and frames through. */
export type Directive = "connect-src" | "frame-src";

/** One request or frame, watched from before it starts. */
export interface PolicyWatch {
  /** What to change in the policy, if it refused this: said now, or within a moment, for the event may come late. */
  refused(): Promise<string | undefined>;
  end(): void;
}

/** How long after a failure the browser may still say that the policy was the cause, in ms. */
const LATE_MS = 100;

/** Whether an event's `blockedURI` means `url`: the address, or what a browser leaves of it (its origin, or a scheme). */
const means = (blocked: string, url: URL): boolean =>
  blocked === url.href.split("#")[0] ||
  blocked === url.origin ||
  `${blocked.replace(/:$/, "")}:` === url.protocol;

/** Watches for a refusal of `url` under `directive`; `heard` is told at once. */
export function watchPolicy(
  directive: Directive,
  url: URL,
  heard: (advice: string) => void = () => {},
): PolicyWatch {
  let advice: string | undefined;
  let told = (_: string): void => {};
  const hear = (event: Event): void => {
    const { effectiveDirective, blockedURI, disposition } = event as SecurityPolicyViolationEvent;
    // A policy that only reports refuses nothing.
    if (disposition === "report" || effectiveDirective !== directive) return;
    if (advice !== undefined || !means(blockedURI, url)) return;
    const source = url.origin === globalThis.location?.origin ? "'self'" : url.origin;
    advice = `this page's Content-Security-Policy refuses it: add ${source} to its ${directive}`;
    heard(advice);
    told(advice);
  };
  // Not in Node, which has no policy. Heard on its way down: no page script can stop it before.
  globalThis.addEventListener?.("securitypolicyviolation", hear, true);
  return {
    refused: () =>
      advice !== undefined || !globalThis.addEventListener
        ? Promise.resolve(advice)
        : new Promise((resolve) => {
            told = resolve;
            setTimeout(() => resolve(advice), LATE_MS);
          }),
    end: () => globalThis.removeEventListener?.("securitypolicyviolation", hear, true),
  };
}
