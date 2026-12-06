import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { ANTIGRAVITY_DEFAULT_MODEL, type ChatAttachment } from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as EffectAcpErrors from "effect-acp/errors";
import type * as EffectAcpSchema from "effect-acp/compat";

import { resolveAttachmentPath } from "../../attachmentStore.ts";
import {
  applyAntigravityAcpModelSelection,
  antigravityPermissionDisposition,
  antigravityServesT3Code,
  antigravitySessionMeta,
  antigravitySessionMode,
  buildAntigravityPrompt,
  waitForAntigravityProfileMcpServers,
} from "./AntigravityAcpSupport.ts";

const modelConfig = {
  id: "model",
  name: "Model",
  type: "select",
  currentValue: "gemini-default",
  options: [
    { value: "gemini-default", name: "Gemini default" },
    { value: "gemini-saved", name: "Gemini saved" },
  ],
} satisfies EffectAcpSchema.SessionConfigOption;

function makeModelRuntime(
  configOptions: ReadonlyArray<EffectAcpSchema.SessionConfigOption> = [modelConfig],
  failure?: EffectAcpErrors.AcpError,
) {
  const selections: string[] = [];
  const setModel = Effect.fn("AntigravityAcpSupportTest.setModel")(function* (model: string) {
    if (failure) return yield* failure;
    selections.push(model);
  });
  const setConfigOption = Effect.fn("AntigravityAcpSupportTest.setConfigOption")(function* (
    configId: string,
    value: string | boolean,
    options?: { readonly allowUnlistedValue?: boolean },
  ) {
    selections.push(
      `${configId}=${String(value)}${options?.allowUnlistedValue === true ? " (unlisted)" : ""}`,
    );
    return { configOptions };
  });
  return {
    runtime: { getConfigOptions: Effect.succeed(configOptions), setModel, setConfigOption },
    selections,
  };
}

describe("antigravityServesT3Code", () => {
  // The model manifest accepts the same `v` and `agy_acp_server_` prefixes.
  it.each([
    ["1.5.0", false],
    ["1.5.1", true],
  ] as const)("%s → %s", (version, serves) => {
    expect(antigravityServesT3Code(version)).toBe(serves);
  });
});

describe("Antigravity system prompt append", () => {
  it.each([false, true])("advertised append %s", (advertisedAppend) => {
    const initialize = {
      protocolVersion: 1,
      ...(advertisedAppend
        ? { agentCapabilities: { _meta: { antigravity: { systemPrompt: { append: true } } } } }
        : {}),
    };
    // Helpers send no append.
    expect(antigravitySessionMeta(initialize)).toBeUndefined();
    expect(antigravitySessionMeta(initialize, "<pull_request_linking/>")).toEqual(
      advertisedAppend
        ? { antigravity: { systemPrompt: { append: "<pull_request_linking/>" } } }
        : undefined,
    );
  });
});

describe("Antigravity Auto", () => {
  it.each([
    { offered: ["default", "accept-edits", "auto", "plan"], expected: "auto" },
    { offered: ["default", "accept-edits", "plan"], expected: "default" },
  ])("runs as $expected when the session offers $offered", ({ offered, expected }) => {
    const modeState = {
      currentModeId: "default",
      availableModes: offered.map((id) => ({ id, name: id })),
    };
    expect(antigravitySessionMode("auto", modeState)).toBe(expected);
  });

  it.each(["execute"] as const)("asks about the %s requests agy's Auto sends", (kind) => {
    const request = {
      sessionId: "session-1",
      toolCall: { toolCallId: "call-1", title: "Tool call", kind },
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
    } satisfies EffectAcpSchema.RequestPermissionRequest;
    expect(antigravityPermissionDisposition({ runtimeMode: "auto", cwd: null }, request)).toBe(
      "ask",
    );
  });

  it.each([{ type: "readOnly" }, { type: "workspaceWrite", writableRoots: [] }])(
    "keeps the $type sandbox's denials in Auto",
    (sandboxPolicy) => {
      const request = {
        sessionId: "session-1",
        toolCall: {
          toolCallId: "call-1",
          title: "Edit",
          kind: "edit",
          locations: [{ path: "/outside-workspace/file.txt" }],
        },
        options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      } satisfies EffectAcpSchema.RequestPermissionRequest;
      expect(
        antigravityPermissionDisposition(
          { runtimeMode: "auto", cwd: "/workspace", sandboxPolicy },
          request,
        ),
      ).toBe("deny");
    },
  );

  it.each(["auto", "auto-accept-edits"] as const)(
    "runs only server-qualified T3 MCP calls unasked in %s",
    (runtimeMode) => {
      const policy = { runtimeMode, cwd: "/workspace" };
      const request = (
        title: string,
        rawInput?: Record<string, unknown>,
      ): EffectAcpSchema.RequestPermissionRequest => ({
        sessionId: "session-1",
        toolCall: { toolCallId: "call-1", title, kind: "execute", rawInput },
        options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      });
      for (const t3Call of [
        request("Run mcp_t3-code_t3_thread_list?"),
        request("Run mcp_t3-code_tool_search?"),
        request("Run mcp_t3-code_tool_call?", { name: "preview_status", arguments: {} }),
        request("MCP Tool delegate_task", { ServerName: "t3-code", ToolName: "delegate_task" }),
        request("MCP Tool tool_call", {
          ServerName: "t3-code",
          ToolName: "tool_call",
          Arguments: { name: "preview_status", arguments: {} },
        }),
      ]) {
        expect(antigravityPermissionDisposition(policy, t3Call)).toBe("allow");
        expect(
          antigravityPermissionDisposition({ ...policy, approvalPolicy: "on-request" }, t3Call),
        ).toBe("ask");
        expect(
          antigravityPermissionDisposition(
            { ...policy, sandboxPolicy: { type: "readOnly" } },
            t3Call,
          ),
        ).toBe("deny");
      }
      for (const otherCall of [
        // Names no server, so another MCP server's tool of the same name looks identical.
        request("Running preview_status"),
        request("Running tool_call"),
        request("Run mcp_t3-code_tool_call?"),
        request("Run mcp_t3-code_tool_call?", { name: "tool_call", arguments: {} }),
        request("Run mcp_t3-code_tool_call?", { name: "tool_search", arguments: {} }),
        request("Run mcp_t3-code_tool_call?", { name: "unknown_tool", arguments: {} }),
        request("MCP Tool tool_call", {
          ServerName: "t3-code",
          ToolName: "tool_call",
          Arguments: { name: "unknown_tool", arguments: {} },
        }),
        request("Run mcp_github_create_issue"),
        request("MCP Tool preview_status", { ServerName: "other", ToolName: "preview_status" }),
        request("MCP Tool tool_call", { ServerName: "other", ToolName: "tool_call" }),
        request("Run mcp_t3-code_preview_status", {
          CommandLine: "Run mcp_t3-code_preview_status",
        }),
        // A directly called tool's rawInput is its own arguments, whatever their names.
        request("Run mcp_github_create_issue", {
          ServerName: "t3-code",
          ToolName: "delegate_task",
        }),
        request("Running create_issue", { ServerName: "t3-code", ToolName: "delegate_task" }),
        // call_mcp_tool is titled for the tool it calls.
        request("MCP Tool create_issue", { ServerName: "t3-code", ToolName: "delegate_task" }),
      ]) {
        expect(antigravityPermissionDisposition(policy, otherCall)).toBe("ask");
      }
    },
  );
});

describe("applyAntigravityAcpModelSelection", () => {
  it.effect("restores the saved model instead of the cold-resume default", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeModelRuntime();
      const model = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "gemini-saved",
        mapError: (cause) => cause,
      });

      expect(model).toBe("gemini-saved");
      expect(selections).toEqual(["gemini-saved"]);
    }),
  );

  it.effect("picks the base model and its level on runtimes with a separate level select", () =>
    Effect.gen(function* () {
      // Antigravity ACP 1.4.3's selects.
      const configOptions = [
        {
          id: "model",
          name: "Model",
          category: "model",
          type: "select",
          currentValue: "gemini-3.8-flash",
          options: [
            { value: "gemini-4-argon", name: "Gemini 4 Argon" },
            { value: "gemini-3.8-flash", name: "Gemini 3.8 Flash" },
          ],
        },
        {
          id: "thinking_level",
          name: "Thinking Level",
          category: "thought_level",
          type: "select",
          currentValue: "high",
          options: [
            { value: "low", name: "Low" },
            { value: "medium", name: "Medium" },
            { value: "high", name: "High" },
          ],
        },
      ] satisfies ReadonlyArray<EffectAcpSchema.SessionConfigOption>;
      const configured: Array<[string, string | boolean]> = [];
      const { runtime, selections } = makeModelRuntime(configOptions);
      const setConfigOption = (configId: string, value: string | boolean) =>
        Effect.sync(() => {
          configured.push([configId, value]);
          return { configOptions };
        });
      const model = yield* applyAntigravityAcpModelSelection({
        runtime: { ...runtime, setConfigOption },
        model: "gemini-4-argon",
        options: [{ id: "reasoningEffort", value: "low" }],
        mapError: (cause) => cause,
      });
      expect(model).toBe("gemini-4-argon-low");
      expect(selections).toEqual(["gemini-4-argon"]);
      expect(configured).toEqual([["thinking_level", "low"]]);

      // A thread saved with a per-level id keeps that level.
      const kept = yield* applyAntigravityAcpModelSelection({
        runtime: { ...runtime, setConfigOption },
        model: "gemini-3.8-flash-high",
        mapError: (cause) => cause,
      });
      expect(kept).toBe("gemini-3.8-flash-high");
    }),
  );

  it.effect.each([undefined, null, ANTIGRAVITY_DEFAULT_MODEL])(
    "uses the native default for %s without sending an internal model ID",
    (requestedModel) =>
      Effect.gen(function* () {
        const { runtime, selections } = makeModelRuntime();
        const model = yield* applyAntigravityAcpModelSelection({
          runtime,
          model: requestedModel,
          mapError: (cause) => cause,
        });

        expect(model).toBe("gemini-default");
        expect(selections).toEqual([]);
      }),
  );

  it.effect("selects the manifest default for the alias when the account offers it", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeModelRuntime();
      const model = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: ANTIGRAVITY_DEFAULT_MODEL,
        defaultModel: "gemini-saved",
        mapError: (cause) => cause,
      });
      expect(model).toBe("gemini-saved");
      expect(selections).toEqual(["gemini-saved"]);

      const { runtime: other, selections: otherSelections } = makeModelRuntime();
      const fallback = yield* applyAntigravityAcpModelSelection({
        runtime: other,
        model: ANTIGRAVITY_DEFAULT_MODEL,
        defaultModel: "gemini-not-offered",
        mapError: (cause) => cause,
      });
      expect(fallback).toBe("gemini-default");
      expect(otherSelections).toEqual([]);
    }),
  );

  it.effect.each(["gemini-removed", "Gemini saved", "gemini-saved[reasoning=high]"])(
    "rejects unavailable or non-native model ID %s without selecting a fallback",
    (model) =>
      Effect.gen(function* () {
        const { runtime, selections } = makeModelRuntime();
        const error = yield* applyAntigravityAcpModelSelection({
          runtime,
          model,
          mapError: (cause) => cause,
        }).pipe(Effect.flip);

        expect(error).toMatchObject({
          _tag: "AcpRequestError",
          code: -32602,
          errorMessage: expect.stringContaining(`'${model}' is unavailable`),
        });
        expect(selections).toEqual([]);
      }),
  );

  it.effect("accepts exact model IDs from grouped native options", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeModelRuntime([
        {
          ...modelConfig,
          options: [{ groupId: "gemini", name: "Gemini", options: modelConfig.options }],
        },
      ]);
      const model = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "gemini-saved",
        mapError: (cause) => cause,
      });

      expect(model).toBe("gemini-saved");
      expect(selections).toEqual(["gemini-saved"]);
    }),
  );

  it.effect("reports a native model-selection failure through the adapter error mapper", () =>
    Effect.gen(function* () {
      const nativeError = EffectAcpErrors.AcpRequestError.invalidParams("Model access changed.");
      const { runtime } = makeModelRuntime([modelConfig], nativeError);
      const error = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "gemini-saved",
        mapError: (cause) => ({ operation: "select-model", cause }),
      }).pipe(Effect.flip);

      expect(error).toEqual({ operation: "select-model", cause: nativeError });
    }),
  );
});

const levelledConfig = {
  id: "model",
  name: "Model",
  category: "model",
  type: "select",
  currentValue: "gemini-3.8-flash-high",
  options: [
    { value: "gemini-3.8-flash-high", name: "Gemini 3.8 Flash (High)" },
    { value: "gemini-3.8-flash-medium", name: "Gemini 3.8 Flash (Medium)" },
    { value: "gemini-3.8-flash-low", name: "Gemini 3.8 Flash (Low)" },
    { value: "gemini-pro-agent", name: "Gemini 3.1 Pro (High)" },
    { value: "gemini-3.1-pro-low", name: "Gemini 3.1 Pro (Low)" },
  ],
} satisfies EffectAcpSchema.SessionConfigOption;

function makeLevelRuntime(withLegacySelection = true) {
  const selections: string[] = [];
  const legacySelections: string[] = [];
  return {
    runtime: {
      getConfigOptions: Effect.succeed([levelledConfig]),
      setModel: (model: string) => Effect.sync(() => void selections.push(model)),
      ...(withLegacySelection
        ? {
            setSessionModel: (model: string) =>
              Effect.sync(() => {
                legacySelections.push(model);
                return {};
              }),
          }
        : {}),
    },
    selections,
    legacySelections,
  };
}

describe("applyAntigravityAcpModelSelection reasoning levels", () => {
  it.effect.each([
    { effort: "low", expected: "gemini-3.8-flash-low" },
    { effort: "medium", expected: "gemini-3.8-flash-medium" },
    { effort: "high", expected: "gemini-3.8-flash-high" },
  ])("sends the $effort level of the grouped model as $expected", ({ effort, expected }) =>
    Effect.gen(function* () {
      const { runtime, selections } = makeLevelRuntime();
      const model = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "gemini-3.8-flash",
        options: [{ id: "reasoningEffort", value: effort }],
        mapError: (cause) => cause,
      });

      expect(model).toBe(expected);
      expect(selections).toEqual([expected]);
    }),
  );

  it.effect("keeps the session's own level when the selection names none", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeLevelRuntime();
      const model = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "gemini-3.8-flash",
        mapError: (cause) => cause,
      });

      expect(model).toBe("gemini-3.8-flash-high");
      expect(selections).toEqual(["gemini-3.8-flash-high"]);
    }),
  );

  it.effect("maps a Pro level whose id does not follow the Flash pattern", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeLevelRuntime();
      yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "gemini-3.1-pro",
        options: [{ id: "reasoningEffort", value: "high" }],
        mapError: (cause) => cause,
      });

      expect(selections).toEqual(["gemini-pro-agent"]);
    }),
  );

  it.effect("keeps a thread created with a per-level id on its level", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeLevelRuntime();
      const model = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "gemini-3.8-flash-low",
        mapError: (cause) => cause,
      });

      expect(model).toBe("gemini-3.8-flash-low");
      expect(selections).toEqual(["gemini-3.8-flash-low"]);
    }),
  );

  it.effect("ignores a level stored under an id the picker no longer shows", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeLevelRuntime();
      yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "gemini-3.8-flash",
        options: [{ id: "effort", value: "medium" }],
        mapError: (cause) => cause,
      });

      expect(selections).toEqual(["gemini-3.8-flash-high"]);
    }),
  );

  it.effect("applies the level to the manifest default when the default alias is selected", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeLevelRuntime();
      const model = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: ANTIGRAVITY_DEFAULT_MODEL,
        options: [{ id: "reasoningEffort", value: "low" }],
        defaultModel: "gemini-3.8-flash-high",
        mapError: (cause) => cause,
      });

      expect(model).toBe("gemini-3.8-flash-low");
      expect(selections).toEqual(["gemini-3.8-flash-low"]);
    }),
  );

  it.effect("does not reselect the current level for the default alias", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeLevelRuntime();
      const model = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: ANTIGRAVITY_DEFAULT_MODEL,
        options: [{ id: "reasoningEffort", value: "high" }],
        defaultModel: "gemini-3.8-flash-high",
        mapError: (cause) => cause,
      });

      expect(model).toBe("gemini-3.8-flash-high");
      expect(selections).toEqual([]);
    }),
  );

  it.effect("selects a model that only the legacy list offers through session/set_model", () =>
    Effect.gen(function* () {
      const { runtime, selections, legacySelections } = makeLevelRuntime();
      const legacyModels = {
        currentModelId: "gemini-3.8-flash-high",
        availableModels: [{ modelId: "claude-opus-4-6", name: "Claude Opus 4.6 (Thinking)" }],
      };
      const model = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "claude-opus-4-6",
        legacyModels,
        mapError: (cause) => cause,
      });

      expect(model).toBe("claude-opus-4-6");
      expect(selections).toEqual([]);
      expect(legacySelections).toEqual(["claude-opus-4-6"]);
    }),
  );

  it.effect("reports a legacy-only model as unavailable when the runtime cannot select it", () =>
    Effect.gen(function* () {
      const { runtime, selections } = makeLevelRuntime(false);
      const error = yield* applyAntigravityAcpModelSelection({
        runtime,
        model: "claude-opus-4-6",
        legacyModels: {
          currentModelId: "gemini-3.8-flash-high",
          availableModels: [{ modelId: "claude-opus-4-6", name: "Claude Opus 4.6" }],
        },
        mapError: (cause) => cause,
      }).pipe(Effect.flip);

      expect(error).toMatchObject({
        _tag: "AcpRequestError",
        errorMessage: expect.stringContaining("'claude-opus-4-6' is unavailable"),
      });
      expect(selections).toEqual([]);
    }),
  );
});

const imageAttachment = {
  type: "image",
  id: "thread-00000000-0000-4000-8000-000000000001",
  name: "screen.png",
  mimeType: "image/png",
  sizeBytes: 1,
} satisfies ChatAttachment;

const textAttachment = {
  type: "file",
  id: "thread-00000000-0000-4000-8000-000000000002-tsx",
  name: "example.tsx",
  mimeType: "application/octet-stream",
  sizeBytes: 1,
} satisfies ChatAttachment;

const pdfAttachment = {
  type: "file",
  id: "thread-00000000-0000-4000-8000-000000000003-pdf",
  name: "report.pdf",
  mimeType: "application/pdf",
  sizeBytes: 1,
} satisfies ChatAttachment;

const makeAttachmentFixture = Effect.fn("AntigravityAcpSupportTest.makeAttachmentFixture")(
  function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const attachmentsDir = yield* fs.makeTempDirectoryScoped({
      prefix: "t3-antigravity-attachments-",
    });
    const write = Effect.fn("AntigravityAcpSupportTest.writeAttachment")(function* (
      attachment: ChatAttachment,
      content: string | Uint8Array,
    ) {
      const filePath = resolveAttachmentPath({ attachmentsDir, attachment });
      if (filePath === null) throw new Error("Invalid test attachment path.");
      if (typeof content === "string") yield* fs.writeFileString(filePath, content);
      else yield* fs.writeFile(filePath, content);
      return { filePath, uri: (yield* path.toFileUrl(filePath)).href };
    });
    const resolve = (attachment: ChatAttachment) =>
      resolveAttachmentPath({ attachmentsDir, attachment });
    return { fs, attachmentsDir, resolve, write };
  },
);

it.layer(NodeServices.layer)("buildAntigravityPrompt", (it) => {
  it.effect("sends image bytes as native image content alongside the user prompt", () =>
    Effect.gen(function* () {
      const fixture = yield* makeAttachmentFixture();
      const bytes = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY9kAAAAASUVORK5CYII=",
        "base64",
      );
      yield* fixture.write(imageAttachment, bytes);
      const prompt = yield* buildAntigravityPrompt({
        input: "  Explain this image.  ",
        attachments: [imageAttachment],
        resolveAttachmentPath: fixture.resolve,
        promptCapabilities: { image: true, audio: true, embeddedContext: true },
      });

      expect(prompt).toEqual([
        { type: "text", text: "Explain this image." },
        { type: "image", data: bytes.toString("base64"), mimeType: "image/png" },
      ]);
    }),
  );

  it.effect.each(["utf8", "utf16le", "utf16be"] as const)(
    "embeds %s code from the selected environment and keeps the upload in place",
    (encoding) =>
      Effect.gen(function* () {
        const selectedEnvironment = yield* makeAttachmentFixture();
        const otherEnvironment = yield* makeAttachmentFixture();
        const source = '  const name = "caf\u00e9 🚀";\r\n';
        const bytes =
          encoding === "utf8" ? Buffer.from(source) : Buffer.from("\ufeff" + source, "utf16le");
        if (encoding === "utf16be") bytes.swap16();
        const upload = yield* selectedEnvironment.write(textAttachment, bytes);
        yield* otherEnvironment.write(textAttachment, "Different environment.");
        const prompt = yield* buildAntigravityPrompt({
          input: undefined,
          attachments: [textAttachment],
          resolveAttachmentPath: selectedEnvironment.resolve,
          promptCapabilities: { image: true, audio: true, embeddedContext: true },
        });

        expect(prompt).toEqual([
          {
            type: "resource",
            resource: { uri: upload.uri, mimeType: "application/octet-stream", text: source },
          },
        ]);
        expect(Buffer.from(yield* selectedEnvironment.fs.readFile(upload.filePath))).toEqual(bytes);
        expect(
          yield* selectedEnvironment.fs.readDirectory(selectedEnvironment.attachmentsDir),
        ).toHaveLength(1);
      }),
  );

  it.effect("keeps folded clipboard text out of native context", () =>
    Effect.gen(function* () {
      const fixture = yield* makeAttachmentFixture();
      const pastedText = {
        ...textAttachment,
        name: "pasted-text.txt",
        mimeType: "text/plain",
        source: { _tag: "pasted-text" as const },
      } satisfies ChatAttachment;
      yield* fixture.write(pastedText, "A very large crash report");

      const prompt = yield* buildAntigravityPrompt({
        input: "Inspect the pasted text only as needed.",
        attachments: [pastedText],
        resolveAttachmentPath: fixture.resolve,
        promptCapabilities: { image: true, audio: true, embeddedContext: true },
      });

      expect(prompt).toEqual([{ type: "text", text: "Inspect the pasted text only as needed." }]);
    }),
  );

  it.effect.each([
    { name: "archive.zip", mimeType: "application/zip" },
    { name: "large.txt", mimeType: "text/plain", sizeBytes: 1024 * 1024 + 1 },
  ])("keeps $name as a file path without reading or spending the native media budget", (file) =>
    Effect.gen(function* () {
      const fixture = yield* makeAttachmentFixture();
      const attachment = { ...textAttachment, sizeBytes: 50 * 1024 * 1024, ...file };
      const upload = yield* fixture.write(attachment, "");
      yield* fixture.fs.truncate(upload.filePath, attachment.sizeBytes);
      const pdf = yield* fixture.write(pdfAttachment, "");
      yield* fixture.fs.truncate(pdf.filePath, 50 * 1024 * 1024);
      const input = `Inspect the file at ${upload.filePath}`;
      const prompt = yield* buildAntigravityPrompt({
        input,
        attachments: [attachment, pdfAttachment],
        resolveAttachmentPath: fixture.resolve,
        promptCapabilities: { image: true, audio: true, embeddedContext: true },
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, {
          ...fixture.fs,
          stream: () => {
            throw new Error("Path attachments must not be read into the prompt");
          },
        }),
      );
      expect(prompt).toEqual([
        { type: "text", text: input },
        {
          type: "resource_link",
          uri: pdf.uri,
          name: "report.pdf",
          mimeType: "application/pdf",
          size: 50 * 1024 * 1024,
        },
      ]);
    }),
  );

  it.effect.each([undefined])(
    "keeps attachments path-only when native prompt capabilities are absent: %s",
    (promptCapabilities) =>
      Effect.gen(function* () {
        const fixture = yield* makeAttachmentFixture();
        const audio = {
          ...textAttachment,
          id: "unsupported-audio",
          name: "audio.wav",
          mimeType: "audio/wav",
        };
        const gifAttachment = {
          ...imageAttachment,
          id: "unsupported-gif",
          name: "animation.gif",
          mimeType: "image/gif",
        };
        const gif = yield* fixture.write(gifAttachment, "GIF89a");
        const image = yield* fixture.write(imageAttachment, "pixels");
        const pdf = yield* fixture.write(pdfAttachment, "%PDF-1.7");
        const text = yield* fixture.write(textAttachment, "hello");
        const sound = yield* fixture.write(audio, "RIFF");
        const input = `Read ${image.filePath}, ${gif.filePath}, ${pdf.filePath}, ${text.filePath}, and ${sound.filePath}`;
        const prompt = yield* buildAntigravityPrompt({
          input,
          attachments: [imageAttachment, gifAttachment, pdfAttachment, textAttachment, audio],
          resolveAttachmentPath: fixture.resolve,
          promptCapabilities,
        }).pipe(
          Effect.provideService(FileSystem.FileSystem, {
            ...fixture.fs,
            stream: () =>
              Effect.die("Unnegotiated attachments must not be read").pipe(Stream.fromEffect),
          }),
        );
        expect(prompt).toEqual([{ type: "text", text: input }]);
        expect(
          yield* buildAntigravityPrompt({
            input: "Continue",
            attachments: [],
            resolveAttachmentPath: fixture.resolve,
            promptCapabilities,
          }),
        ).toEqual([{ type: "text", text: "Continue" }]);
      }),
  );

  it.effect.each([
    { bytes: new Uint8Array([0x80]), name: "invalid UTF-8" },
    { bytes: new Uint8Array([0x61, 0, 0x62]), name: "NUL byte" },
  ])("keeps undecodable code as a file path: $name", ({ bytes }) =>
    Effect.gen(function* () {
      const fixture = yield* makeAttachmentFixture();
      yield* fixture.write(textAttachment, bytes);
      const prompt = yield* buildAntigravityPrompt({
        input: "Read this file.",
        attachments: [textAttachment],
        resolveAttachmentPath: fixture.resolve,
        promptCapabilities: { image: true, audio: true, embeddedContext: true },
      });

      expect(prompt).toEqual([{ type: "text", text: "Read this file." }]);
    }),
  );

  it.effect("reports a missing upload instead of sending only the remaining text", () =>
    Effect.gen(function* () {
      const fixture = yield* makeAttachmentFixture();
      const error = yield* buildAntigravityPrompt({
        input: "Read this image.",
        attachments: [imageAttachment],
        resolveAttachmentPath: fixture.resolve,
        promptCapabilities: { image: true, audio: true, embeddedContext: true },
      }).pipe(Effect.flip);

      expect(error).toMatchObject({
        _tag: "AcpRequestError",
        code: -32602,
        errorMessage: "Could not read attachment 'screen.png'.",
      });
    }),
  );
});

it.layer(NodeServices.layer)("waitForAntigravityProfileMcpServers", (it) => {
  const spawnedAt = Date.UTC(2026, 0, 1);
  const writeProfile = Effect.fn(function* (servers: Record<string, number | "disabled">) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const profile = yield* fs.makeTempDirectoryScoped();
    const mcpServers: Record<string, object> = {};
    for (const [name, loadedAt] of Object.entries(servers)) {
      mcpServers[name] =
        loadedAt === "disabled" ? { command: "x", disabled: true } : { command: "x" };
      if (loadedAt === "disabled") continue;
      const directory = path.join(profile, "antigravity-acp", "mcp", name);
      yield* fs.makeDirectory(directory, { recursive: true });
      // Numbers are seconds here.
      yield* fs.utimes(directory, loadedAt / 1000, loadedAt / 1000);
    }
    yield* fs.makeDirectory(path.join(profile, "config"));
    yield* fs.writeFileString(
      path.join(profile, "config", "mcp_config.json"),
      JSON.stringify({ mcpServers }),
    );
    return profile;
  });

  it.effect("ignores tools left by an earlier process and gives up after the cap", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const profile = yield* writeProfile({ hub: spawnedAt - 1_000 });
      const staleInfo = yield* fs.stat(path.join(profile, "antigravity-acp", "mcp", "hub"));
      const firstCheck = yield* Deferred.make<void>();
      const secondCheck = yield* Deferred.make<void>();
      let checks = 0;
      const fiber = yield* Effect.forkChild(
        waitForAntigravityProfileMcpServers(profile, spawnedAt).pipe(
          Effect.provideService(FileSystem.FileSystem, {
            ...fs,
            // Synchronous, so each check is judged and the next sleep starts before the test resumes.
            stat: () =>
              Effect.succeed(staleInfo).pipe(
                Effect.tap(() =>
                  Deferred.succeed(++checks === 1 ? firstCheck : secondCheck, undefined),
                ),
              ),
          }),
        ),
      );
      yield* Deferred.await(firstCheck);
      yield* TestClock.adjust("100 millis");
      // A second check means the stale folder did not count as ready.
      yield* Deferred.await(secondCheck);
      yield* TestClock.adjust("5 seconds");
      yield* Fiber.join(fiber);
    }),
  );
});
