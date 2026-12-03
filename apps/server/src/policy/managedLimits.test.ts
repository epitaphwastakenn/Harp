import type { ManagedPolicyDocument } from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import * as ManagedLimits from "./managedLimits.ts";
import * as ManagedPolicy from "./ManagedPolicy.ts";

const policy = (limits?: ManagedPolicyDocument["limits"]) => ({
  document: {
    schemaVersion: 1 as const,
    organization: "Example Corp",
    ...(limits === undefined ? {} : { limits }),
  },
});

const desktopAndLocal = policy({ clients: ["desktop", "local-browser"] });

it("refuses an auth policy the clients list leaves out", () => {
  assert.isFalse(
    ManagedLimits.allowsAuthPolicy(policy({ clients: ["desktop"] }), "loopback-browser"),
  );
  assert.isFalse(ManagedLimits.allowsAuthPolicy(desktopAndLocal, "remote-reachable"));
  assert.equal(
    ManagedLimits.refuseRemoteClients(desktopAndLocal).message,
    "Example Corp's policy does not allow remote clients.",
  );
});

it("refuses unsafe-no-auth under any policy file, even one without limits", () => {
  assert.isFalse(ManagedLimits.allowsAuthPolicy(policy(), "unsafe-no-auth"));
  assert.isTrue(ManagedLimits.allowsAuthPolicy({ document: undefined }, "unsafe-no-auth"));
});

it("allows the clients the policy lists", () => {
  assert.isTrue(
    ManagedLimits.allowsAuthPolicy(policy({ clients: ["remote"] }), "remote-reachable"),
  );
});

it.effect("tells clients Connect is off when the policy leaves out remote clients", () =>
  Effect.gen(function* () {
    const managed = yield* ManagedPolicy.fromDocument("/test/policy.json", {
      ...desktopAndLocal.document,
    });
    assert.deepEqual(managed.summary?.limits, {
      clients: ["desktop", "local-browser"],
      connect: false,
    });
    assert.isTrue(ManagedLimits.allowsConnect(policy({ clients: ["remote"] })));
    assert.isFalse(ManagedLimits.allowsConnect(policy({ connect: false })));
  }),
);
