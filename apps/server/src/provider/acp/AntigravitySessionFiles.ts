// @effect-diagnostics nodeBuiltinImport:off -- node:sqlite reads and settles the native session database.
import * as NodeSqlite from "node:sqlite";
import * as NodeURL from "node:url";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { protoFields } from "./AntigravityChildWork.ts";
import { antigravityManagedPath, antigravityProfileRoot } from "./AntigravityProfilePaths.ts";

const isNativeSessionId = Schema.is(Schema.String.check(Schema.isUUID(4)));
const decodeSessionMetadata = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ cwd: Schema.String })),
);

// The agent's own step enums. ERROR is what it records for a command that
// failed to run, so the model reads a killed command as a failed one.
const RUN_COMMAND_STEP = 21;
const STEP_RUNNING = 2;
const STEP_ERROR = 7;
const STEP_STATUS_FIELD = 4;

function readVarint(bytes: Uint8Array, offset: number) {
  let value = 0;
  let scale = 1;
  for (let index = offset; index < bytes.length && index < offset + 10; index++) {
    const byte = bytes[index]!;
    value += (byte & 0x7f) * scale;
    if ((byte & 0x80) === 0) return { value, next: index + 1 };
    scale *= 128;
  }
  return undefined;
}

/**
 * The saved step is a protobuf whose top-level field 4 is its status. Returns a copy with that
 * status replaced, or undefined when the payload does not hold `expected` there.
 */
export function replaceAntigravityStepStatus(
  payload: Uint8Array,
  expected: number,
  status: number,
): Uint8Array | undefined {
  let offset = 0;
  while (offset < payload.length) {
    const key = readVarint(payload, offset);
    if (key === undefined) return undefined;
    const field = Math.floor(key.value / 8);
    offset = key.next;
    switch (key.value % 8) {
      case 0: {
        const value = readVarint(payload, offset);
        if (value === undefined) return undefined;
        if (field === STEP_STATUS_FIELD) {
          // Both statuses fit one byte, so the patch keeps every other byte in place.
          if (value.value !== expected || value.next !== offset + 1 || status > 0x7f) {
            return undefined;
          }
          const patched = Uint8Array.from(payload);
          patched[offset] = status;
          return patched;
        }
        offset = value.next;
        break;
      }
      case 1:
        offset += 8;
        break;
      case 2: {
        const length = readVarint(payload, offset);
        if (length === undefined) return undefined;
        offset = length.next + length.value;
        break;
      }
      case 5:
        offset += 4;
        break;
      default:
        return undefined;
    }
  }
  return undefined;
}

class AntigravitySessionFileError extends Schema.TaggedError<AntigravitySessionFileError>()(
  "AntigravitySessionFileError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "Could not settle Antigravity session commands.";
  }
}

function settleOrphanedCommandSteps(filename: string) {
  const database = new NodeSqlite.DatabaseSync(filename);
  try {
    const hasSteps = database
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'steps'")
      .get();
    if (hasSteps === undefined) return 0;
    const running = database
      .prepare("SELECT idx, step_payload FROM steps WHERE step_type = ? AND status = ?")
      .all(RUN_COMMAND_STEP, STEP_RUNNING);
    const settledSteps = running.flatMap((row) => {
      const payload = row.step_payload;
      if (!(payload instanceof Uint8Array)) return [];
      const patched = replaceAntigravityStepStatus(payload, STEP_RUNNING, STEP_ERROR);
      return patched === undefined ? [] : [{ idx: row.idx ?? null, payload: patched }];
    });
    if (settledSteps.length === 0) return 0;
    const update = database.prepare(
      "UPDATE steps SET status = ?, step_payload = ? WHERE idx = ? AND status = ?",
    );
    let settled = 0;
    database.exec("BEGIN IMMEDIATE");
    try {
      for (const step of settledSteps) {
        settled += Number(update.run(STEP_ERROR, step.payload, step.idx, STEP_RUNNING).changes);
      }
      database.exec("COMMIT");
    } catch (cause) {
      database.exec("ROLLBACK");
      throw cause;
    }
    return settled;
  } finally {
    database.close();
  }
}

/**
 * The agent holds `session/prompt` open while a background command runs, to wake the model with
 * its result. A command killed with its runtime (Stop, steering, a server restart) stays RUNNING
 * in the saved conversation, so after a resume every prompt waits for it forever once the reply
 * ends. Call before resuming or loading the session, when no live runtime owns it.
 */
export const settleOrphanedAntigravityCommands = Effect.fn("settleOrphanedAntigravityCommands")(
  function* (input: { readonly profileDirectory: string; readonly sessionId: string }) {
    if (!isNativeSessionId(input.sessionId)) return;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const filename = path.join(
      input.profileDirectory,
      "antigravity-acp",
      "conversations",
      `${input.sessionId}.db`,
    );
    if (!(yield* fs.exists(filename))) return;
    const settled = yield* Effect.try({
      try: () => settleOrphanedCommandSteps(filename),
      catch: (cause) => new AntigravitySessionFileError({ cause }),
    });
    if (settled > 0) {
      yield* Effect.logInfo("Settled Antigravity commands that died with their runtime.", {
        sessionId: input.sessionId,
        settled,
      });
    }
  },
  Effect.catch((cause) =>
    Effect.logWarning("Could not settle orphaned Antigravity commands.", { cause }),
  ),
);
// Field numbers from the runtime's TrajectoryMetadata proto in trajectory_metadata_blob.
const TRAJECTORY_WORKSPACES = 1;
const WORKSPACE_URI = 1;
const TRAJECTORY_SESSION_ID = 6;
const TRAJECTORY_WORKSPACE_URIS = 7;
const MAX_METADATA_BLOB_BYTES = 1024 * 1024;

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

function decodeTrajectoryOwnership(blob: Uint8Array):
  | {
      readonly sessionId: string | undefined;
      readonly workspaceUris: ReadonlyArray<string>;
    }
  | undefined {
  try {
    let sessionId: string | undefined;
    const workspaceUris: Array<string> = [];
    for (const [field, value] of protoFields(blob)) {
      if (field === TRAJECTORY_SESSION_ID && sessionId === undefined) {
        const decoded = utf8Decoder.decode(value).trim();
        if (decoded.length > 0) sessionId = decoded;
      } else if (field === TRAJECTORY_WORKSPACES) {
        for (const [nestedField, nestedValue] of protoFields(value)) {
          if (nestedField !== WORKSPACE_URI) continue;
          const uri = utf8Decoder.decode(nestedValue).trim();
          if (uri.length > 0) workspaceUris.push(uri);
        }
      } else if (field === TRAJECTORY_WORKSPACE_URIS) {
        const uri = utf8Decoder.decode(value).trim();
        if (uri.length > 0) workspaceUris.push(uri);
      }
    }
    return { sessionId, workspaceUris };
  } catch {
    return undefined;
  }
}

async function readDatabaseWorkspacePaths(
  profileDirectory: string,
  sessionId: string,
): Promise<ReadonlyArray<string> | undefined> {
  const profileRoot = await antigravityProfileRoot(profileDirectory);
  if (profileRoot === undefined) return undefined;
  const databasePath = (
    await antigravityManagedPath(
      profileRoot,
      ["antigravity-acp", "conversations", `${sessionId}.db`],
      "file",
    )
  )?.path;
  if (databasePath === undefined) return undefined;

  let database: NodeSqlite.DatabaseSync | undefined;
  try {
    database = new NodeSqlite.DatabaseSync(databasePath, { readOnly: true });
    database.exec("PRAGMA busy_timeout = 100");
    const rows = database
      .prepare("SELECT data FROM trajectory_metadata_blob WHERE length(data) <= ? LIMIT 2")
      .all(MAX_METADATA_BLOB_BYTES);
    if (rows.length !== 1) return undefined;
    const row = rows[0];
    if (
      row === null ||
      typeof row !== "object" ||
      !("data" in row) ||
      !(row.data instanceof Uint8Array)
    ) {
      return undefined;
    }
    const metadata = decodeTrajectoryOwnership(row.data);
    if (
      metadata === undefined ||
      metadata.workspaceUris.length === 0 ||
      (metadata.sessionId !== undefined && metadata.sessionId !== sessionId)
    ) {
      return undefined;
    }
    return metadata.workspaceUris.map((uri) => NodeURL.fileURLToPath(uri));
  } catch {
    return undefined;
  } finally {
    database?.close();
  }
}

// The runtime may store the resolved path (macOS `/var` -> `/private/var`) or another drive-letter case.
const pathKey = Effect.fnUntraced(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  target: string,
) {
  const resolved = yield* fs
    .realPath(target)
    .pipe(Effect.orElseSucceed(() => path.resolve(target)));
  return path.sep === "\\" ? resolved.toLowerCase() : resolved;
});

/** Call after the process closes. The unique temporary cwd proves which session we own. */
export const removeAntigravitySessionFiles = Effect.fn("removeAntigravitySessionFiles")(
  function* (input: {
    readonly profileDirectory: string;
    readonly sessionId: string | undefined;
    readonly cwd: string;
  }) {
    const { sessionId } = input;
    if (sessionId === undefined || !isNativeSessionId(sessionId)) {
      return;
    }
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const acpDirectory = path.join(input.profileDirectory, "antigravity-acp");
    const base = path.join(acpDirectory, "conversations", sessionId);

    if (yield* fs.exists(`${base}.meta`)) {
      const metadata = yield* fs
        .readFileString(`${base}.meta`)
        .pipe(Effect.flatMap(decodeSessionMetadata));
      if (metadata.cwd !== input.cwd) {
        return;
      }
    } else {
      // Antigravity CLI 1.5+ writes no `.meta` sidecar; workspace URIs live in the session DB.
      const workspacePaths = yield* Effect.promise(() =>
        readDatabaseWorkspacePaths(input.profileDirectory, sessionId),
      );
      if (workspacePaths === undefined || workspacePaths.length === 0) {
        return;
      }
      const cwdKey = yield* pathKey(fs, path, input.cwd);
      for (const workspacePath of workspacePaths) {
        if ((yield* pathKey(fs, path, workspacePath)) !== cwdKey) {
          return;
        }
      }
    }

    for (const suffix of [".db", ".db-wal", ".db-shm", ".db-journal", ".meta"]) {
      yield* fs.remove(`${base}${suffix}`, { force: true });
    }
    yield* fs.remove(path.join(acpDirectory, "brain", sessionId), {
      recursive: true,
      force: true,
    });
    yield* fs.remove(path.join(acpDirectory, "annotations", `${sessionId}.pbtxt`), {
      force: true,
    });
  },
  Effect.catch(() => Effect.logWarning("Could not remove temporary Antigravity session files.")),
);

const warnRuntimeTempLeftovers = Effect.logWarning(
  "Could not remove leftover Antigravity runtime temp files.",
);

/**
 * Sweep only private runtimes before launch; Windows does not protect live extracted data files from deletion.
 * Moves leftovers aside and returns their slow deletion (seconds on Windows) to run off the startup path.
 */
export const retireAntigravityRuntimeTempDirs = Effect.fn("retireAntigravityRuntimeTempDirs")(
  function* (tempDirectory: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const parent = path.dirname(tempDirectory);
    const prefix = `${path.basename(tempDirectory)}.old-`;
    if (yield* fs.exists(tempDirectory)) {
      yield* fs.makeTempDirectory({ directory: parent, prefix }).pipe(
        Effect.flatMap((retired) => fs.rename(tempDirectory, path.join(retired, "runtime"))),
        Effect.catch(() => fs.remove(tempDirectory, { recursive: true, force: true })),
      );
    }
    const entries = yield* fs.readDirectory(parent).pipe(Effect.orElseSucceed(() => []));
    return Effect.forEach(
      entries.filter((entry) => entry.startsWith(prefix)),
      (entry) =>
        fs
          .remove(path.join(parent, entry), { recursive: true, force: true })
          .pipe(Effect.catch(() => warnRuntimeTempLeftovers)),
      { discard: true },
    );
  },
  Effect.catch(() => warnRuntimeTempLeftovers.pipe(Effect.as(Effect.void))),
);
