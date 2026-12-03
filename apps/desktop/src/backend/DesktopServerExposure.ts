import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";

const desktopLoopbackHost = "127.0.0.1";

export interface DesktopServerExposureBackendConfig {
  readonly port: number;
  readonly bindHost: string;
  readonly httpBaseUrl: URL;
}

export class DesktopServerExposure extends Context.Service<
  DesktopServerExposure,
  {
    readonly backendConfig: Effect.Effect<DesktopServerExposureBackendConfig>;
    readonly configureFromSettings: (input: { readonly port: number }) => Effect.Effect<void>;
  }
>()("@t3tools/desktop/backend/DesktopServerExposure") {}

const toBackendConfig = (port: number): DesktopServerExposureBackendConfig => ({
  port,
  bindHost: desktopLoopbackHost,
  httpBaseUrl: new URL(`http://${desktopLoopbackHost}:${port}`),
});

/** @public */
export const make = Effect.gen(function* () {
  const portRef = yield* Ref.make(0);
  const backendConfig = Ref.get(portRef).pipe(Effect.map(toBackendConfig));
  const configureFromSettings = Effect.fn("desktop.serverExposure.configureFromSettings")(
    function* ({ port }: { readonly port: number }) {
      yield* Effect.annotateCurrentSpan({ port });
      yield* Ref.set(portRef, port);
    },
  );
  return DesktopServerExposure.of({ backendConfig, configureFromSettings });
});

export const layer = Layer.effect(DesktopServerExposure, make);
