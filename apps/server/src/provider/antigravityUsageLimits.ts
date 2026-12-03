import type { AntigravitySettings, ServerProviderUsageWindow } from "@t3tools/contracts";
import {
  providerProbeEnvironment,
  spawnAndCollect,
} from "@t3tools/provider-core/server/snapshotProbe";
import {
  makeUnavailableUsageLimits,
  makeUsageLimits,
} from "@t3tools/provider-core/server/usageLimits";
import { compareSemverVersions } from "@t3tools/shared/semver";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { antigravityBaseEnvironment } from "./antigravityAuthSupport.ts";
import type {
  AntigravityExecutable,
  AntigravityInstallationError,
} from "./AntigravityInstallation.ts";

const usageCommandVersion = "1.5.22";
const usageAppDataDirectory = "antigravity-usage";
const windowMins = new Map([
  ["5h", 5 * 60],
  ["weekly", 7 * 24 * 60],
]);
const updateMessage = `Update the Antigravity CLI to ${usageCommandVersion} or newer to see limits.`;
const signInMessage = "Sign in with Google to see Antigravity limits.";

const Bucket = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.optional(Schema.String),
  window: Schema.optional(Schema.String),
  remaining_fraction: Schema.optional(Schema.Number),
  reset_time: Schema.optional(Schema.String),
});
const UsageOutput = Schema.Struct({
  command: Schema.Struct({
    name: Schema.Literal("usage"),
    data: Schema.Struct({
      groups: Schema.optional(
        Schema.Array(
          Schema.Struct({
            name: Schema.optional(Schema.String),
            buckets: Schema.optional(Schema.Array(Bucket)),
          }),
        ),
      ),
    }),
  }),
});
const decodeUsageOutput = Schema.decodeEffect(Schema.fromJsonString(UsageOutput));

function resetTime(value: string | undefined): string | undefined {
  const parsed = value ? DateTime.make(value) : Option.none();
  return Option.isSome(parsed) && DateTime.toEpochMillis(parsed.value) > 0
    ? DateTime.formatIso(parsed.value)
    : undefined;
}

function usageWindow(
  bucket: typeof Bucket.Type,
  groupName: string | undefined,
): ServerProviderUsageWindow | undefined {
  const remaining = bucket.remaining_fraction;
  if (remaining === undefined || !Number.isFinite(remaining)) return undefined;
  // Argon and Carbon are metered separately from the default Gemini buckets.
  const family = bucket.id.startsWith("gemini-argon-")
    ? groupName || "Gemini Argon"
    : bucket.id.startsWith("gemini-carbon-")
      ? groupName || "Gemini Carbon"
      : bucket.id.startsWith("gemini-")
        ? "Gemini"
        : bucket.id.startsWith("3p-")
          ? "Claude & GPT (shared)"
          : groupName || bucket.id;
  const weekly = bucket.window === "weekly";
  const session = bucket.window === "5h";
  const windowDurationMins = windowMins.get(bucket.window ?? "");
  const resetsAt = resetTime(bucket.reset_time);
  return {
    id: bucket.id,
    label: `${family} · ${weekly ? "Weekly" : session ? "5-hour" : bucket.name?.trim() || "Quota"}`,
    kind: weekly ? "weekly" : session ? "session" : "other",
    usedPercent: (1 - Math.max(0, Math.min(1, remaining))) * 100,
    ...(resetsAt ? { resetsAt } : {}),
    ...(windowDurationMins === undefined ? {} : { windowDurationMins }),
  };
}

const antigravityUsageWindows = (output: string) =>
  decodeUsageOutput(output).pipe(
    Effect.map(({ command }) => {
      const windows = new Map<string, ServerProviderUsageWindow>();
      for (const group of command.data.groups ?? []) {
        for (const bucket of group.buckets ?? []) {
          const window = usageWindow(bucket, group.name?.trim());
          if (window && !windows.has(window.id)) windows.set(window.id, window);
        }
      }
      return [...windows.values()];
    }),
  );

export const makeAntigravityUsageProbe = Effect.fn("makeAntigravityUsageProbe")(function* (input: {
  readonly profileDirectory: string;
  readonly authMethod: AntigravitySettings["authMethod"];
  readonly executable: Effect.Effect<AntigravityExecutable, AntigravityInstallationError>;
  readonly environment: Effect.Effect<NodeJS.ProcessEnv>;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const cwd = path.join(input.profileDirectory, usageAppDataDirectory);

  const read = Effect.gen(function* () {
    const checkedAt = DateTime.formatIso(yield* DateTime.now);
    if (input.authMethod !== "oauth-personal" && input.authMethod !== "oauth-business") {
      return makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" });
    }
    const executable = yield* input.executable;
    if (
      executable.harnessPath !== null ||
      (executable.version !== null &&
        compareSemverVersions(executable.version, usageCommandVersion) < 0)
    ) {
      return makeUnavailableUsageLimits({
        checkedAt,
        reason: "unsupported",
        message: updateMessage,
      });
    }
    yield* fs.makeDirectory(cwd, { recursive: true });
    const result = yield* spawnAndCollect(
      executable.executablePath,
      ChildProcess.make(
        executable.executablePath,
        [
          "--gemini_dir",
          input.profileDirectory,
          "--app_data_dir",
          usageAppDataDirectory,
          "usage",
          "--json",
        ],
        {
          cwd,
          env: {
            ...providerProbeEnvironment(antigravityBaseEnvironment(yield* input.environment)),
            AGY_CLI_DISABLE_AUTO_UPDATE: "1",
          },
          extendEnv: false,
          stdin: "ignore",
        },
      ),
    );
    if (result.code !== 0) {
      return makeUnavailableUsageLimits(
        /sign in/i.test(result.stderr)
          ? { checkedAt, reason: "unsupported", message: signInMessage }
          : /unexpected argument "usage"/.test(result.stderr)
            ? { checkedAt, reason: "unsupported", message: updateMessage }
            : {
                checkedAt,
                reason: "probeFailed",
                message: "Could not read Antigravity limits. Refresh provider status to retry.",
              },
      );
    }
    const windows = yield* antigravityUsageWindows(result.stdout);
    if (windows.length === 0) {
      return makeUnavailableUsageLimits({
        checkedAt,
        reason: "probeFailed",
        message: "Antigravity did not return usable quota information.",
      });
    }
    return makeUsageLimits({ checkedAt, windows });
  });

  return read.pipe(
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    Effect.timeout("30 seconds"),
    Effect.catch(() =>
      Effect.gen(function* () {
        return makeUnavailableUsageLimits({
          checkedAt: DateTime.formatIso(yield* DateTime.now),
          reason: "probeFailed",
          message: "Could not read Antigravity limits. Refresh provider status to retry.",
        });
      }),
    ),
  );
});
