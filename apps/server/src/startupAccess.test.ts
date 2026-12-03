import { expect, it } from "@effect/vitest";

import { buildPairingUrl, resolveHeadlessConnectionString } from "./startupAccess.ts";

it("resolves wildcard and missing hosts to localhost", () => {
  expect(resolveHeadlessConnectionString("0.0.0.0", 3773)).toBe("http://localhost:3773");
  expect(resolveHeadlessConnectionString("::", 3773)).toBe("http://localhost:3773");
  expect(resolveHeadlessConnectionString(undefined, 3773)).toBe("http://localhost:3773");
});

it("keeps an explicit host", () => {
  expect(resolveHeadlessConnectionString("127.0.0.1", 3773)).toBe("http://127.0.0.1:3773");
  expect(resolveHeadlessConnectionString("[::1]", 3773)).toBe("http://[::1]:3773");
});

it("puts the token in the pairing URL fragment", () => {
  expect(buildPairingUrl("http://localhost:3773", "abc")).toBe(
    "http://localhost:3773/pair#token=abc",
  );
});
