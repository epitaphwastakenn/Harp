import { type RemoteOpenTarget } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

export class RemoteOpenTargets extends Context.Service<
  RemoteOpenTargets,
  {
    readonly resolveTargets: () => Effect.Effect<ReadonlyArray<RemoteOpenTarget>>;
    /** Waits for an expired value's refresh instead of answering stale. */
    readonly resolveSettledTargets: () => Effect.Effect<ReadonlyArray<RemoteOpenTarget>>;
  }
>()("t3/environment/RemoteOpenTargets") {}

const none: ReadonlyArray<RemoteOpenTarget> = [];

export const layer = Layer.succeed(
  RemoteOpenTargets,
  RemoteOpenTargets.of({
    resolveTargets: Effect.fn("RemoteOpenTargets.resolveTargets")(() => Effect.succeed(none)),
    resolveSettledTargets: Effect.fn("RemoteOpenTargets.resolveSettledTargets")(() =>
      Effect.succeed(none),
    ),
  }),
);
