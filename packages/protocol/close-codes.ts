// SPDX-License-Identifier: MIT OR Apache-2.0
/** How a remote ends a connection: the close codes and their words, which the engine reads on every page. */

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
