// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker on stdio, built on the worker library: what `stdioEndpoint()` is for. The
// supervisor's tests start it as a native worker.
import { serve, stdioEndpoint } from "../../worker/index.ts";

serve(
  {
    name: "stdio-fixture",
    hover: (document) => `${document.text.length} characters`,
    completion: () => [],
    // Its pid, for the tests that ask whether the process is there; for "long", more than a connection holds.
    requests: {
      "completionItem/resolve": ({ label }) => ({
        label: label === "long" ? "x".repeat(4_000_000) : String(process.pid),
      }),
    },
  },
  stdioEndpoint(),
);
