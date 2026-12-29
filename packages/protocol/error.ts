// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The errors a playground reports (docs/plan.md D67), in a module of their own so
 * that the page's configuration can raise one without loading the validators.
 */
import type { Probe } from "./manifest.ts";

/** Every code a `PlaygroundError` has. */
export const ERROR_CODES = [
  "package-not-found",
  "package-invalid",
  "network",
  "file-not-found",
  "integrity",
  "integrity-required",
  "frame-headers",
  "frame-blocked",
  "frame-silent",
  "frame-policy",
  "worker-failed",
  "engine-restarted",
  "timeout",
  "cancelled",
  "protocol",
  "output-too-long",
  "foreign-code",
  "foreign-engine",
  "sandbox-frozen",
  "sandbox-mismatch",
  "two-copies",
  "dependency-cycle",
  "dependency-language",
  "dependency-missing",
  "dependency-failed",
  "remote-unknown",
  "remote-unavailable",
  "remote-consent",
  "remote-refused",
  "remote-failed",
  "no-variant",
  "no-webassembly",
  "code-too-long",
  "browser-too-old",
] as const;
export type PlaygroundErrorCode = (typeof ERROR_CODES)[number];

export interface PlaygroundErrorDetails {
  url?: string;
  output?: string;
  step?: string;
  ms?: number;
  probes?: Probe[];
  /** `no-variant`: the requirements no variant could meet here (D160). */
  requires?: string[];
}

/**
 * What a playground's promises reject with. `toJSON()` gives plain data a
 * host may log, send or store.
 */
export class PlaygroundError extends Error {
  readonly code: PlaygroundErrorCode;
  readonly url?: string;
  readonly output?: string;
  readonly step?: string;
  readonly ms?: number;
  readonly probes?: Probe[];
  readonly requires?: string[];

  constructor(
    code: PlaygroundErrorCode,
    message: string,
    details: PlaygroundErrorDetails = {},
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "PlaygroundError";
    this.code = code;
    if (details.url !== undefined) this.url = details.url;
    if (details.output !== undefined) this.output = details.output;
    if (details.step !== undefined) this.step = details.step;
    if (details.ms !== undefined) this.ms = details.ms;
    if (details.probes !== undefined) this.probes = details.probes;
    if (details.requires !== undefined) this.requires = details.requires;
  }

  toJSON(): { code: PlaygroundErrorCode; message: string } & PlaygroundErrorDetails {
    return {
      code: this.code,
      message: this.message,
      ...(this.url === undefined ? {} : { url: this.url }),
      ...(this.output === undefined ? {} : { output: this.output }),
      ...(this.step === undefined ? {} : { step: this.step }),
      ...(this.ms === undefined ? {} : { ms: this.ms }),
      ...(this.probes === undefined ? {} : { probes: this.probes }),
      ...(this.requires === undefined ? {} : { requires: this.requires }),
    };
  }
}
