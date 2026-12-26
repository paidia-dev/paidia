/**
 * A package's started workers on one connection, for each check that drives them itself. Here alone is
 * decided whether a worker ended by itself, and in which words that is told: its own, or how the remote
 * closed it. A worker that ended answers nothing more, so each request that waits for it, and each one to
 * come, fails at once with those words. The other workers go on.
 */
import { answeredIn } from "../frame/messages.ts";
import { type Channel, Listeners, Router } from "../kernel/node.ts";
import {
  ErrorCodes,
  failure,
  type Id,
  isRequest,
  type Manifest,
  METHOD,
  parseMessage,
  type Role,
} from "../protocol/index.ts";
import type { NodeWorker } from "./node-host.ts";

export interface StartedWorker {
  readonly worker: Pick<Manifest["workers"][number], "id" | "serves">;
  readonly node: NodeWorker;
}

/** The worker that answers what is asked of `role`, as the router chooses it. */
export const serving = <W extends StartedWorker>(
  started: readonly W[],
  role: Role,
): W | undefined => started.find(({ worker }) => worker.serves.includes(role)) ?? started[0];

export interface Connected {
  readonly router: Router;
  /** Settles once the worker that serves `role` ended, with why: for what waits for no answer of its. */
  ended(role: Role): Promise<Error>;
  /**
   * The workers that ended by themselves, each with why: by an error or by their remote at any time, or in
   * silence before they were asked to shut down. Read before the kit ends them.
   */
  fallen(): { readonly id: string; readonly why: string }[];
}

/** One worker's channel, which answers for the worker once that ended. */
function answering({ worker, node }: StartedWorker) {
  const listeners = new Listeners();
  /** The requests that it got and has not answered, as far as the beginning of an answer tells. */
  const open = new Set<Id>();
  let leaving = false;
  let why: string | undefined;
  let fell = false;
  const said = () => `worker ${worker.id}: ${why}`;
  const refuse = (id: Id) =>
    listeners.emit(JSON.stringify(failure(id, ErrorCodes.InternalError, said())));
  node.channel.subscribe((text) => {
    const id = answeredIn(text);
    if (id !== undefined) open.delete(id);
    listeners.emit(text);
  });
  const ended = node.exited.then((error) => {
    // That it is an error, the report's reader sees.
    why = error?.message.replace(/^Error: /, "") || "it ended";
    fell = error !== undefined || !leaving;
    for (const id of open) refuse(id);
    return new Error(said());
  });
  const channel: Channel = {
    send: (text) => {
      const message = parseMessage(text);
      if (!(message instanceof Error) && isRequest(message)) {
        const { id, method } = message;
        if (method === METHOD.shutdown.name) leaving = true;
        // As a worker's answer, it comes after the request was sent.
        if (why !== undefined) queueMicrotask(() => refuse(id));
        else open.add(id);
      }
      if (why === undefined) node.channel.send(text);
    },
    subscribe: listeners.add,
    unsubscribe: listeners.delete,
  };
  return { channel, ended, fallen: () => (fell && why ? [{ id: worker.id, why }] : []) };
}

export function connect(started: readonly StartedWorker[]): Connected {
  const all = started.map((one) => ({ ...one, ...answering(one) }));
  return {
    router: new Router(
      all.map(({ worker, channel }) => ({ id: worker.id, serves: worker.serves, channel })),
    ),
    // Without a worker nothing ends.
    ended: (role) => serving(all, role)?.ended ?? new Promise(() => {}),
    fallen: () => all.flatMap(({ fallen }) => fallen()),
  };
}
