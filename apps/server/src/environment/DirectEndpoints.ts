import type { ServerDirectEndpoint } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

export class DirectEndpoints extends Context.Service<
  DirectEndpoints,
  {
    readonly resolveAvailable: () => Effect.Effect<ReadonlyArray<ServerDirectEndpoint>>;
    readonly resolve: () => Effect.Effect<ReadonlyArray<ServerDirectEndpoint>>;
  }
>()("t3/environment/DirectEndpoints") {}

const none: ReadonlyArray<ServerDirectEndpoint> = [];

export const layer = Layer.succeed(
  DirectEndpoints,
  DirectEndpoints.of({
    resolveAvailable: Effect.fn("DirectEndpoints.resolveAvailable")(() => Effect.succeed(none)),
    resolve: Effect.fn("DirectEndpoints.resolve")(() => Effect.succeed(none)),
  }),
);
