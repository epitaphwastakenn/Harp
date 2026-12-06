import * as NodeAssert from "node:assert/strict";
import { describe, it } from "vite-plus/test";

import {
  buildCodexAdditionalContext,
  buildCodexHarnessContext,
  CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES,
} from "./CodexDeveloperInstructions.ts";

describe("buildCodexHarnessContext", () => {
  it("splits Harp's instructions into ordered entries under the cap, losing nothing", () => {
    const limit = CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES;
    const lines = Array.from({ length: 300 }, (_, index) => `- rule ${String(index)} ✓ ação`);
    const longLine = "ç".repeat(limit);
    const text = [...lines, longLine, "last rule"].join("\n");
    const context = buildCodexHarnessContext(text);
    const keys = Object.keys(context);
    NodeAssert.ok(keys.length > 2);
    NodeAssert.deepEqual(keys, keys.toSorted());
    for (const entry of Object.values(context)) {
      NodeAssert.equal(entry.kind, "application");
      NodeAssert.ok(Buffer.byteLength(entry.value, "utf8") <= limit);
    }
    NodeAssert.equal(
      Object.values(context)
        .map((entry) => entry.value)
        .join("")
        .replaceAll("\n", ""),
      text.replaceAll("\n", ""),
    );
    NodeAssert.deepEqual(buildCodexHarnessContext("  "), {});
    NodeAssert.deepEqual(buildCodexHarnessContext(undefined), {});
  });
});

describe("buildCodexAdditionalContext", () => {
  describe.each([
    { model: "custom-model", modelName: "Custom 🦊 Model", reasoningEffort: "xhigh" },
  ])("with runtime $model", (runtime) => {
    it.each([undefined, { browser: true }])(
      "keeps every entry within Codex's per-entry cap with tools %j",
      (availability) => {
        const context = buildCodexAdditionalContext(runtime, availability);

        for (const [key, entry] of Object.entries(context)) {
          // Codex counts ceil(UTF-8 bytes / 4) tokens, excluding keys and wrappers.
          const bytes = Buffer.byteLength(entry.value, "utf8");
          const limit = CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES;
          NodeAssert.ok(
            bytes <= limit,
            `${key}: ${bytes} UTF-8 bytes exceeds Codex's ${limit}-byte per-entry cap by ${bytes - limit} bytes; split the instructions into separate entries to avoid silent truncation`,
          );
        }
      },
    );
  });
});
