import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import type { AntigravityExecutable } from "./AntigravityInstallation.ts";
import { makeAntigravityUsageProbe } from "./antigravityUsageLimits.ts";

const bucket = (
  id: string,
  window: string,
  remaining_fraction: number | undefined,
  reset_time = "1970-01-01T00:00:00Z",
) => ({ id, name: `${window} limit`, window, remaining_fraction, reset_time });

const usageOutput = (groups: ReadonlyArray<{ name: string; buckets: ReadonlyArray<unknown> }>) =>
  JSON.stringify({
    conversation_id: "",
    status: "SUCCESS",
    response: "",
    command: { name: "usage", data: { description: "Quota", groups } },
  });

const agy1522Output = usageOutput([
  {
    name: "Gemini Models",
    buckets: [
      bucket("gemini-weekly", "weekly", 0.989983320236206, "2026-12-10T06:01:20Z"),
      bucket("gemini-5h", "5h", 0.9899333119392395, "2026-12-03T11:01:20Z"),
    ],
  },
  {
    name: "Claude and GPT models",
    buckets: [bucket("3p-weekly", "weekly", 1), bucket("3p-5h", "5h", 1)],
  },
]);

interface Run {
  readonly command: string;
  readonly args: ReadonlyArray<unknown>;
  readonly cwd: string | undefined;
  readonly env: unknown;
}

const fixture = Effect.fn("AntigravityUsageTest.fixture")(function* (
  options: {
    readonly stdout?: string;
    readonly stderr?: string;
    readonly exitCode?: number;
    readonly executable?: Partial<AntigravityExecutable>;
    readonly authMethod?: "oauth-personal" | "oauth-business" | "gemini-api-key";
  } = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const profileDirectory = yield* fs.makeTempDirectoryScoped();
  const runs: Array<Run> = [];
  const encoder = new TextEncoder();
  const spawner = ChildProcessSpawner.make((command) =>
    Effect.gen(function* () {
      if (!ChildProcess.isStandardCommand(command)) return yield* Effect.die("Unexpected pipeline");
      runs.push({
        command: command.command,
        args: command.args,
        cwd: command.options.cwd,
        env: command.options.env,
      });
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(options.exitCode ?? 0)),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: Stream.make(encoder.encode(options.stdout ?? agy1522Output)),
        stderr: Stream.make(encoder.encode(options.stderr ?? "")),
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      });
    }),
  );
  const probe = yield* makeAntigravityUsageProbe({
    profileDirectory,
    authMethod: options.authMethod ?? "oauth-personal",
    executable: Effect.succeed({
      executablePath: "agy",
      harnessPath: null,
      source: "path",
      version: null,
      managedVersionDirectory: null,
      ...options.executable,
    }),
    environment: Effect.succeed({ PATH: "bin", GEMINI_API_KEY: "key", GEMINI_HOME: "home" }),
  }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
  return { probe, runs, profileDirectory, path };
});

describe("Antigravity subscription limits", () => {
  it.effect(
    "reads agy usage from the instance profile without credentials in the environment",
    () =>
      Effect.gen(function* () {
        const { probe, runs, profileDirectory, path } = yield* fixture();
        const limits = yield* probe;
        expect(runs).toEqual([
          {
            command: "agy",
            args: [
              "--gemini_dir",
              profileDirectory,
              "--app_data_dir",
              "antigravity-usage",
              "usage",
              "--json",
            ],
            cwd: path.join(profileDirectory, "antigravity-usage"),
            env: { PATH: "bin", MISE_OFFLINE: "1", AGY_CLI_DISABLE_AUTO_UPDATE: "1" },
          },
        ]);
        expect(limits.unavailable).toBeUndefined();
        expect(limits.windows).toEqual([
          {
            id: "3p-5h",
            label: "Claude & GPT (shared) · 5-hour",
            kind: "session",
            usedPercent: 0,
            windowDurationMins: 300,
          },
          {
            id: "gemini-5h",
            label: "Gemini · 5-hour",
            kind: "session",
            usedPercent: expect.closeTo(1.0066688, 5),
            resetsAt: "2026-12-03T11:01:20.000Z",
            windowDurationMins: 300,
          },
          {
            id: "3p-weekly",
            label: "Claude & GPT (shared) · Weekly",
            kind: "weekly",
            usedPercent: 0,
            windowDurationMins: 10080,
          },
          {
            id: "gemini-weekly",
            label: "Gemini · Weekly",
            kind: "weekly",
            usedPercent: expect.closeTo(1.0016679, 5),
            resetsAt: "2026-12-10T06:01:20.000Z",
            windowDurationMins: 10080,
          },
        ]);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("labels Argon and Carbon apart, skips missing fractions, and clamps percentages", () =>
    Effect.gen(function* () {
      const { probe } = yield* fixture({
        stdout: usageOutput([
          {
            name: "Gemini Argon",
            buckets: [bucket("gemini-argon-5h", "5h", -0.5, "2026-11-14T08:41:35Z")],
          },
          { name: "Gemini Carbon", buckets: [bucket("gemini-carbon-weekly", "weekly", 1.5)] },
          { name: "Other", buckets: [bucket("other-daily", "daily", undefined)] },
        ]),
      });
      expect((yield* probe).windows).toEqual([
        {
          id: "gemini-argon-5h",
          label: "Gemini Argon · 5-hour",
          kind: "session",
          usedPercent: 100,
          resetsAt: "2026-11-14T08:41:35.000Z",
          windowDurationMins: 300,
        },
        {
          id: "gemini-carbon-weekly",
          label: "Gemini Carbon · Weekly",
          kind: "weekly",
          usedPercent: 0,
          windowDurationMins: 10080,
        },
      ]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("explains how to see limits when agy cannot report them", () =>
    Effect.gen(function* () {
      const cases = [
        {
          options: {
            exitCode: 1,
            stderr:
              "Error: Please sign in to view account usage. Launch the CLI without arguments to sign in.\n",
          },
          reason: "unsupported",
          message: "Sign in with Google to see Antigravity limits.",
          spawned: true,
        },
        {
          options: { exitCode: 2, stderr: 'Error: unexpected argument "usage".\n' },
          reason: "unsupported",
          message: "Update the Antigravity CLI to 1.5.22 or newer to see limits.",
          spawned: true,
        },
        {
          options: { executable: { version: "1.5.13" } },
          reason: "unsupported",
          message: "Update the Antigravity CLI to 1.5.22 or newer to see limits.",
          spawned: false,
        },
        {
          options: { executable: { harnessPath: "harness" } },
          reason: "unsupported",
          message: "Update the Antigravity CLI to 1.5.22 or newer to see limits.",
          spawned: false,
        },
        {
          options: { authMethod: "gemini-api-key" as const },
          reason: "unsupported",
          message: undefined,
          spawned: false,
        },
        {
          options: { exitCode: 1, stderr: "boom" },
          reason: "probeFailed",
          message: "Could not read Antigravity limits. Refresh provider status to retry.",
          spawned: true,
        },
        {
          options: { stdout: "not json" },
          reason: "probeFailed",
          message: "Could not read Antigravity limits. Refresh provider status to retry.",
          spawned: true,
        },
        {
          options: { stdout: usageOutput([]) },
          reason: "probeFailed",
          message: "Antigravity did not return usable quota information.",
          spawned: true,
        },
      ];
      for (const { options, reason, message, spawned } of cases) {
        const { probe, runs } = yield* fixture(options);
        const limits = yield* probe;
        expect(limits.windows).toEqual([]);
        expect(limits.unavailable).toEqual({ reason, ...(message ? { message } : {}) });
        expect(runs.length > 0).toBe(spawned);
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
