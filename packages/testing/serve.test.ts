import { describe, expectTypeOf, it } from "vitest";
import type { RemoteOptions } from "../conformance/index.ts";
import type { TestServerOptions } from "./index.ts";

describe("startTestServer's options", () => {
  it("name a remote as the kit does: its URL and a ticket for each connection", () => {
    expectTypeOf<NonNullable<TestServerOptions["remote"]>>().toEqualTypeOf<
      Pick<RemoteOptions, "url" | "token">
    >();
  });
});
